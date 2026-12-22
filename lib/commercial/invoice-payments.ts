import type { PaymentMethod } from "@prisma/client";

import { branchForNewRecord } from "@/lib/branches/scope";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { postTaxWithheld } from "@/lib/accounting/post";
import { createReceiptForPayment } from "@/lib/commercial/document-workflow";
import { settlementBase, syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { normalizeCurrency, roundMoney } from "@/lib/currency";
import { findRecentDuplicate } from "@/lib/dedup";
import type { TxClient } from "@/lib/prisma";

/**
 * Taking money on an invoice (issue #27). Every screen that records an invoice
 * payment comes here: the invoice page, the receipts page, payout follow-ups
 * and the job Billing tab.
 *
 * The invoice row is locked and what is owed is measured after the lock, so
 * two payments sent together cannot both fit under one balance. The payment,
 * its receipt (which posts to the ledger) and the invoice's paid state are
 * written together.
 */

/** The note on a payment that is tax the client withheld; the invoice page names it by this. */
export const TAX_WITHHELD_NOTE = "Tax withheld by the client";

export type RecordInvoicePaymentResult =
  | { status: "RECORDED"; paymentId: string; paidAmount: number; isPaid: boolean; currency: string; clientId: string | null }
  /** The same payment landed seconds ago: a double submission. */
  | { status: "DUPLICATE"; paymentId: string; paidAmount: number; isPaid: boolean }
  /** No such invoice in this organisation, or it is voided. */
  | { status: "NOT_FOUND" }
  /** A payment in another currency needs its rate to base. */
  | { status: "RATE_REQUIRED"; currency: string }
  /** More than is still owed; `owed` is what is, in the invoice's `currency`. */
  | { status: "OVER_BALANCE"; owed: number; currency: string };

export async function recordInvoicePayment(
  tx: TxClient,
  input: {
    orgId: string;
    userId: string;
    baseCurrency: string;
    invoiceId: string;
    amount: number;
    /** Defaults to the invoice's currency. */
    currency?: string | null;
    /** Defaults to the invoice's own rate. */
    exchangeRateToBase?: number | null;
    method: PaymentMethod;
    /** ADJUSTMENT is books-only: it counts toward paid but has no receipt. */
    /** DEPOSIT, PARTIAL and BALANCE are payments too, kept as the staff named them. */
    kind?: "PAYMENT" | "DEPOSIT" | "PARTIAL" | "BALANCE" | "ADJUSTMENT";
    reference?: string | null;
    note?: string | null;
    receivedAt?: Date;
    /** The user confirmed taking more than is owed (job Billing tab). */
    allowOverpayment?: boolean;
    /**
     * Tax the client withheld and paid to URA in our place (6% withholding
     * tax). Counts toward paid like an ADJUSTMENT, with no receipt and no
     * cash, and posts to Other Receivables (postTaxWithheld).
     */
    taxWithheld?: boolean;
    /** Copied to the job's payment reference when the invoice belongs to one. */
    clientPaymentRef?: string | null;
  },
): Promise<RecordInvoicePaymentResult> {
  const { orgId, userId, baseCurrency, invoiceId, amount } = input;
  const taxWithheld = input.taxWithheld === true;
  const kind = taxWithheld ? "ADJUSTMENT" : (input.kind ?? "PAYMENT");
  const method: PaymentMethod = taxWithheld ? "OTHER" : input.method;

  // Every payment on this invoice waits here, then reads what the one before
  // it left owing.
  await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} AND "orgId" = ${orgId} FOR UPDATE`;
  const invoice = await tx.invoice.findFirst({
    where: { id: invoiceId, orgId },
    select: {
      id: true, totalAmount: true, paidAmount: true, status: true, currency: true, exchangeRateToBase: true, clientId: true, branchId: true,
      creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
    },
  });
  if (!invoice || invoice.status === "VOID") return { status: "NOT_FOUND" };
  if (!Number.isFinite(amount) || amount <= 0) return { status: "OVER_BALANCE", owed: 0, currency: baseCurrency };

  const invoiceCurrency = normalizeCurrency(invoice.currency, baseCurrency);
  const currency = normalizeCurrency(input.currency ?? invoiceCurrency, baseCurrency);
  const rate = currency === baseCurrency ? null : Number(input.exchangeRateToBase ?? (currency === invoiceCurrency ? invoice.exchangeRateToBase : null));
  if (rate !== null && (!Number.isFinite(rate) || rate <= 0)) return { status: "RATE_REQUIRED", currency };

  // Invoice.paidAmount is kept in base currency, so the comparison is in base.
  const owed = documentOwed(invoice, baseCurrency, rate);
  // What this money settles: its own currency at the invoice's rate, so a
  // dollar invoice is paid by its dollars at any rate (settlementBase).
  const amountBase = roundMoney(settlementBase({ amount, currency, exchangeRateToBase: rate }, invoice, baseCurrency), baseCurrency);
  if (amountBase > owed.base.owed && !input.allowOverpayment) {
    return { status: "OVER_BALANCE", owed: owed.doc.owed, currency: invoiceCurrency };
  }

  const duplicate = await findRecentDuplicate(tx.payment, { orgId, invoiceId, amount, method, kind, currency });
  if (duplicate) {
    return { status: "DUPLICATE", paymentId: duplicate.id, paidAmount: invoice.paidAmount, isPaid: invoice.status === "PAID" };
  }

  // The payment goes on its invoice's branch (ADR-012).
  const branchId = await branchForNewRecord(tx, orgId, null, invoice.branchId);
  const payment = await tx.payment.create({
    data: {
      orgId,
      branchId,
      invoiceId,
      saleId: null,
      amount,
      currency,
      exchangeRateToBase: rate,
      method,
      kind,
      reference: input.reference?.trim() || null,
      note: input.note?.trim() || (taxWithheld ? TAX_WITHHELD_NOTE : null),
      ...(input.receivedAt ? { receivedAt: input.receivedAt } : {}),
      createdById: userId,
    },
    select: { id: true },
  });
  if (kind !== "ADJUSTMENT") {
    await createReceiptForPayment(tx, {
      orgId,
      paymentId: payment.id,
      invoiceId,
      clientId: invoice.clientId,
      amount,
      currency,
      issuedById: userId,
      method,
      ...(input.receivedAt ? { date: input.receivedAt } : {}),
    });
  }
  if (taxWithheld) {
    await postTaxWithheld(tx, {
      orgId,
      userId,
      amount: amountBase,
      paymentId: payment.id,
      ...(input.receivedAt ? { date: input.receivedAt } : {}),
    });
  }
  const synced = await syncInvoicePaymentState(tx, {
    orgId,
    invoiceId,
    baseCurrency,
    actorUserId: userId,
    clientPaymentRef: input.clientPaymentRef ?? null,
  });
  return { status: "RECORDED", paymentId: payment.id, paidAmount: synced.paidAmount, isPaid: synced.isPaid, currency, clientId: invoice.clientId };
}

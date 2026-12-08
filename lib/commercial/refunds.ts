import type { PaymentMethod } from "@prisma/client";

import { postRefund } from "@/lib/accounting/post";
import { branchForNewRecord } from "@/lib/branches/scope";
import { nextDocumentNumber } from "@/lib/commercial/document-workflow";
import { REFUND_NUMBER_TYPE } from "@/lib/commercial/legacy-references";
import { syncInvoicePaymentState, syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { refundableCeiling } from "@/lib/commercial/refundable";
import { currencyDecimals, formatMoney, normalizeCurrency, toBaseAmount } from "@/lib/currency";
import { findRecentDuplicate } from "@/lib/dedup";
import type { TxClient } from "@/lib/prisma";

/**
 * Paying money back to a customer (issue #21). The only writer of Refund rows:
 * the refunds page, both credit note actions, the till and the job Billing tab
 * all come here, so each gets the same limit, the same duplicate check and the
 * same ledger entry.
 *
 * The limit is applied inside the caller's transaction with the parent
 * document locked, so two refunds at once cannot both fit under it.
 */

export type RefundSource = { type: "invoice" | "sale" | "creditNote"; id: string };

/** Why less than the asked amount may go back. */
export type RefundLimitReason =
  /** The credit note, or what was paid on the document, is used up. */
  | "LIMIT"
  /** Nothing, or less, was ever received on the document. */
  | "CASH"
  /** Part of the credit is settling what the customer still owes. */
  | "BALANCE";

export type IssueRefundResult =
  | {
      status: "ISSUED";
      refundId: string;
      /** What was refunded, in `currency`. */
      amount: number;
      currency: string;
      invoiceId: string | null;
      saleId: string | null;
      creditNoteId: string | null;
      creditNoteNumber: string | null;
    }
  /** The same refund landed seconds ago: a double submission. */
  | { status: "DUPLICATE"; refundId: string }
  /** No such document in this organisation, or it is voided. */
  | { status: "NOT_FOUND" }
  /** A refund in another currency needs its rate to base. */
  | { status: "RATE_REQUIRED"; currency: string }
  /** More than may go back; `refundable` is what may, in `currency` (0 when nothing). */
  | { status: "OVER_LIMIT"; refundable: number; currency: string; reason: RefundLimitReason };

/** Thrown when the books would go negative despite the checks; rolls the transaction back. */
export class RefundOverLimit extends Error {}

/** The sentence a screen shows for an OVER_LIMIT result. */
export function refundLimitMessage(result: { refundable: number; currency: string; reason: RefundLimitReason }): string {
  const left = formatMoney(Math.max(0, result.refundable), result.currency);
  if (result.refundable <= 0) {
    if (result.reason === "BALANCE") return "The credit is settling what is still owed on that document, so there is no money to refund.";
    if (result.reason === "CASH") return "Nothing has been paid on that document yet, so there is no money to refund. A credit note still reduces the balance owed.";
    return "There is nothing left to refund on that document.";
  }
  if (result.reason === "BALANCE") return `Only ${left} can be paid back: the rest of the credit is settling what is still owed on that document.`;
  if (result.reason === "CASH") return `Only ${left} has been received on that document, so that is the most that can be paid back.`;
  return `That is more than the refundable amount (${left}).`;
}

export async function issueRefund(
  tx: TxClient,
  input: {
    orgId: string;
    userId: string;
    baseCurrency: string;
    source: RefundSource;
    /** In the refund's currency. */
    amount: number;
    /** Defaults to the document's currency. */
    currency?: string | null;
    exchangeRateToBase?: number | null;
    method: PaymentMethod;
    reference?: string | null;
    note?: string | null;
    /** Ledger description; a default names the document. */
    description?: string;
    /**
     * Refund as much of `amount` as the limit allows instead of refusing.
     * For "return and refund now", where the credit note stands either way.
     */
    capToRefundable?: boolean;
  },
): Promise<IssueRefundResult> {
  const { orgId, userId, baseCurrency, source } = input;
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { status: "OVER_LIMIT", refundable: 0, currency: baseCurrency, reason: "LIMIT" };
  }

  let invoiceId: string | null = null;
  let saleId: string | null = null;
  let creditNote: { id: string; totalAmount: number; currency: string; creditNoteNumber: string; branchId: string | null } | null = null;
  if (source.type === "creditNote") {
    const found = await tx.creditNote.findFirst({
      where: { id: source.id, orgId },
      select: { id: true, saleId: true, invoiceId: true, totalAmount: true, currency: true, creditNoteNumber: true, branchId: true },
    });
    if (!found) return { status: "NOT_FOUND" };
    creditNote = found;
    // The refund inherits whichever parent the credit note hangs off.
    invoiceId = found.invoiceId;
    saleId = found.saleId;
  } else if (source.type === "invoice") {
    invoiceId = source.id;
  } else {
    saleId = source.id;
  }

  // Lock the parent first, whatever the source: every refund on one document
  // waits here, so the limit below is read after the refund before it.
  if (invoiceId) await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${invoiceId} AND "orgId" = ${orgId} FOR UPDATE`;
  if (saleId) await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${saleId} AND "orgId" = ${orgId} FOR UPDATE`;
  if (creditNote) await tx.$queryRaw`SELECT id FROM "CreditNote" WHERE id = ${creditNote.id} AND "orgId" = ${orgId} FOR UPDATE`;

  const parent = invoiceId
    ? await tx.invoice.findFirst({ where: { id: invoiceId, orgId }, select: { paidAmount: true, currency: true, status: true, branchId: true } })
    : saleId
      ? await tx.sale.findFirst({ where: { id: saleId, orgId }, select: { paidAmount: true, currency: true, status: true, branchId: true } })
      : null;
  if (!creditNote && (!parent || parent.status === "VOID")) return { status: "NOT_FOUND" };

  const currency = normalizeCurrency(input.currency ?? creditNote?.currency ?? parent?.currency, baseCurrency);
  const rate = currency === baseCurrency ? null : Number(input.exchangeRateToBase);
  if (rate !== null && (!Number.isFinite(rate) || rate <= 0)) return { status: "RATE_REQUIRED", currency };
  const toBase = (amount: number) => toBaseAmount({ amount, currency, baseCurrency, exchangeRateToBase: rate });
  const fromBase = (base: number) => (rate ? base / rate : base);

  // The limit, in base currency: Invoice.paidAmount and Sale.paidAmount are
  // kept in base, net of every refund so far.
  let refundableBase: number;
  let reason: RefundLimitReason = "LIMIT";
  if (creditNote) {
    const ceiling = await refundableCeiling({
      db: tx,
      orgId,
      baseCurrency,
      creditNote: {
        id: creditNote.id,
        totalAmount: creditNote.totalAmount,
        currency: normalizeCurrency(creditNote.currency, baseCurrency),
        exchangeRateToBase: rate,
        invoiceId,
        saleId,
      },
    });
    refundableBase = ceiling.refundableBase;
    reason = ceiling.limitedByBalance ? "BALANCE" : ceiling.limitedByCash ? "CASH" : "LIMIT";
  } else {
    // paidAmount counts write-offs (Adjustment payments), which brought no
    // money in; only money that came in can go back out (finding 93).
    const adjustments = await tx.payment.findMany({
      where: { orgId, ...(invoiceId ? { invoiceId } : { saleId }), kind: "ADJUSTMENT" },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    });
    const writtenOff = adjustments.reduce(
      (total, p) => total + toBaseAmount({ amount: p.amount, currency: p.currency, baseCurrency, exchangeRateToBase: p.exchangeRateToBase }),
      0,
    );
    refundableBase = Math.max(0, (parent?.paidAmount ?? 0) - writtenOff);
    if (refundableBase <= 0) reason = "CASH";
  }

  let amount = input.amount;
  if (toBase(amount) > refundableBase + 0.005) {
    if (!input.capToRefundable || refundableBase <= 0.005) {
      return { status: "OVER_LIMIT", refundable: Math.max(0, fromBase(refundableBase)), currency, reason };
    }
    // Rounded down to a real coin, so the cap never tips over the limit.
    const unit = 10 ** currencyDecimals(currency);
    amount = Math.floor(fromBase(refundableBase) * unit + 1e-6) / unit;
    if (amount <= 0) return { status: "OVER_LIMIT", refundable: 0, currency, reason };
  }

  const duplicate = await findRecentDuplicate(tx.refund, {
    orgId,
    invoiceId,
    saleId,
    creditNoteId: creditNote?.id ?? null,
    amount,
    method: input.method,
  });
  if (duplicate) return { status: "DUPLICATE", refundId: duplicate.id };

  // The refund goes on its credit note's branch, else its invoice's or sale's (ADR-012).
  const branchId = await branchForNewRecord(tx, orgId, null, creditNote?.branchId ?? parent?.branchId);
  // The business's next refund number, taken inside this transaction like a
  // credit note's: a refund that fails gives its number back.
  const refundNumber = await nextDocumentNumber(tx, REFUND_NUMBER_TYPE, "refund", orgId);
  const refund = await tx.refund.create({
    data: {
      orgId,
      branchId,
      refundNumber,
      invoiceId,
      saleId,
      creditNoteId: creditNote?.id ?? null,
      currency,
      exchangeRateToBase: rate,
      amount,
      method: input.method,
      reference: input.reference?.trim() || null,
      note: input.note?.trim() || null,
      createdById: userId,
    },
    select: { id: true },
  });

  // The parent's paid amount drops by the refund, and it reopens if that
  // leaves something owed.
  let paidAfter: number | null = null;
  if (invoiceId) {
    paidAfter = (await syncInvoicePaymentState(tx, { orgId, invoiceId, baseCurrency, actorUserId: userId })).paidAmount;
  } else if (saleId) {
    await syncSalePaymentState(tx, { orgId, saleId });
    paidAfter = (await tx.sale.findFirst({ where: { id: saleId, orgId }, select: { paidAmount: true } }))?.paidAmount ?? null;
  }
  // Backstop: the lock and the limit above should make this unreachable.
  if (paidAfter !== null && paidAfter < -0.005) {
    throw new RefundOverLimit("That refund is larger than what is left on the document. Reload and try again.");
  }

  // Cash-basis ledger entry in base currency: revenue reversed, cash out.
  await postRefund(tx, {
    orgId,
    userId,
    amount: toBase(amount),
    method: input.method,
    reference: `refund:${refund.id}`,
    description:
      input.description ??
      (creditNote ? `Refund from credit note ${creditNote.creditNoteNumber}` : `Refund against ${source.type} ${source.id}`),
  });

  return {
    status: "ISSUED",
    refundId: refund.id,
    amount,
    currency,
    invoiceId,
    saleId,
    creditNoteId: creditNote?.id ?? null,
    creditNoteNumber: creditNote?.creditNoteNumber ?? null,
  };
}

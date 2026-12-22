import { postExpensePayment, postRefund, postSalePayment } from "@/lib/accounting/post";
import {
  expenseLedgerAmount,
  expenseLedgerDescription,
  expensePaidOnRecordReference,
  expensePaymentReference,
} from "@/lib/commercial/expense-payments";
import { postSkippedSupplierPayments } from "@/lib/commercial/supplier-payments";
import { bookSupplierBill } from "@/lib/accounting/stock-books";
import { normalizeCurrency, toBaseAmount } from "@/lib/currency";
import type { TxClient } from "@/lib/prisma";

/**
 * Posting the ledger entries that were skipped for want of an exchange rate.
 *
 * A money event in another currency with no rate is worth 0 in the home
 * currency (`toBaseAmount`), so its posting function posts nothing. When the
 * rate is set later (Settings, Currencies), this posts what was skipped: under
 * the event's own reference, dated when the money moved, by whoever recorded
 * it, with the same posting function and the same conditions as when it was
 * recorded. Every post is idempotent on its reference, so an event that
 * already has its entry is left alone and a second call posts nothing.
 *
 * Entries already posted are never rewritten here.
 */

export type RateSetOn =
  | "invoice"
  | "sale"
  | "payment"
  | "refund"
  | "expense"
  | "supplierBill"
  | "supplierPayment";

/** Kinds no ledger entry hangs on: setting their rate posts nothing. */
export function postsAfterRate(kind: string): kind is RateSetOn {
  return ["invoice", "sale", "payment", "refund", "expense", "supplierBill", "supplierPayment"].includes(kind);
}

export async function postEntriesSkippedForRate(
  tx: TxClient,
  input: { orgId: string; baseCurrency: string; kind: RateSetOn; id: string },
): Promise<void> {
  const { orgId, baseCurrency, kind, id } = input;
  switch (kind) {
    case "payment":
      return postCustomerPayments(tx, { orgId, baseCurrency, where: { id } });
    case "invoice":
      return postCustomerPayments(tx, { orgId, baseCurrency, where: { invoiceId: id } });
    case "sale":
      return postCustomerPayments(tx, { orgId, baseCurrency, where: { saleId: id } });
    case "refund":
      return postRefundEntry(tx, { orgId, baseCurrency, id });
    case "expense":
      return postExpenseEntries(tx, { orgId, baseCurrency, id });
    case "supplierPayment":
      return postSkippedSupplierPayments(tx, { orgId, baseCurrency, where: { id } });
    case "supplierBill": {
      // The bill itself, for the stock books (ADR-014), before its payments.
      const bill = await tx.supplierBill.findFirst({ where: { id, orgId }, select: { createdById: true } });
      if (bill) await bookSupplierBill(tx, { orgId, userId: bill.createdById, billId: id });
      // Its payments that had nothing else to convert them by (no rate of
      // their own, nothing recorded as sent) use the bill's rate.
      return postSkippedSupplierPayments(tx, {
        orgId,
        baseCurrency,
        where: { billId: id, currency: { not: baseCurrency }, exchangeRateToBase: null, baseAmountSent: null },
      });
    }
  }
}

/**
 * A customer payment posts through its receipt, and only when the receipt
 * names who issued it (createReceiptForPayment): that person is the entry's
 * author. Refund and adjustment rows never post as money received.
 *
 * The payment's own rate converts it. One with no rate of its own, in its
 * invoice's or sale's currency, uses that document's rate, the rate it
 * settles the document at (lib/commercial/payment-sync settlementBase).
 */
async function postCustomerPayments(
  tx: TxClient,
  input: { orgId: string; baseCurrency: string; where: { id: string } | { invoiceId: string } | { saleId: string } },
): Promise<void> {
  const { orgId, baseCurrency } = input;
  const payments = await tx.payment.findMany({
    // Only money in another currency: a home-currency payment never waited
    // on a rate, and one with no entry has some other reason not to have it.
    where: { orgId, ...input.where, currency: { not: baseCurrency }, kind: { notIn: ["REFUND", "ADJUSTMENT"] } },
    select: {
      id: true, amount: true, currency: true, exchangeRateToBase: true, method: true, receivedAt: true,
      invoice: { select: { currency: true, exchangeRateToBase: true } },
      sale: { select: { currency: true, exchangeRateToBase: true } },
    },
  });
  for (const payment of payments) {
    const receipt = await tx.receipt.findFirst({
      where: { orgId, paymentId: payment.id },
      select: { receiptNumber: true, issuedById: true },
    });
    if (!receipt?.issuedById) continue;

    const currency = normalizeCurrency(payment.currency, baseCurrency);
    const document = payment.invoice ?? payment.sale;
    const documentRate =
      document && normalizeCurrency(document.currency, baseCurrency) === currency ? document.exchangeRateToBase : null;
    await postSalePayment(tx, {
      orgId,
      userId: receipt.issuedById,
      amount: toBaseAmount({ amount: payment.amount, currency, baseCurrency, exchangeRateToBase: payment.exchangeRateToBase ?? documentRate }),
      date: payment.receivedAt,
      method: payment.method,
      reference: `pay:${payment.id}`,
      description: `Payment received (receipt ${receipt.receiptNumber})`,
    });
  }
}

/** A refund posts at its own rate, by whoever issued it (lib/commercial/refunds). */
async function postRefundEntry(tx: TxClient, input: { orgId: string; baseCurrency: string; id: string }): Promise<void> {
  const { orgId, baseCurrency } = input;
  const refund = await tx.refund.findFirst({
    where: { id: input.id, orgId },
    select: {
      id: true, amount: true, currency: true, exchangeRateToBase: true, method: true, refundedAt: true,
      createdById: true, invoiceId: true, saleId: true, creditNote: { select: { creditNoteNumber: true } },
    },
  });
  if (!refund) return;
  await postRefund(tx, {
    orgId,
    userId: refund.createdById,
    amount: toBaseAmount({ amount: refund.amount, currency: refund.currency, baseCurrency, exchangeRateToBase: refund.exchangeRateToBase }),
    date: refund.refundedAt,
    method: refund.method,
    reference: `refund:${refund.id}`,
    description: refund.creditNote
      ? `Refund from credit note ${refund.creditNote.creditNoteNumber}`
      : refund.invoiceId
        ? `Refund against invoice ${refund.invoiceId}`
        : `Refund against sale ${refund.saleId}`,
  });
}

/**
 * An expense posts once per payment, at the expense's rate, by whoever paid
 * it. One recorded as already paid has no payment rows and posts one entry
 * for the whole amount, by whoever recorded it, on the day it was paid.
 */
async function postExpenseEntries(tx: TxClient, input: { orgId: string; baseCurrency: string; id: string }): Promise<void> {
  const { orgId, baseCurrency } = input;
  const expense = await tx.expense.findFirst({
    where: { id: input.id, orgId },
    select: {
      id: true, expenseNumber: true, description: true, amount: true, currency: true, exchangeRateToBase: true,
      paidAt: true, method: true, createdById: true, category: true,
      payments: { select: { id: true, amount: true, method: true, paidAt: true, createdById: true } },
    },
  });
  if (!expense) return;
  const toHome = (amount: number) => expenseLedgerAmount(amount, expense.currency, expense.exchangeRateToBase, baseCurrency);
  const description = expenseLedgerDescription(expense);

  for (const payment of expense.payments) {
    await postExpensePayment(tx, {
      orgId,
      userId: payment.createdById,
      amount: toHome(payment.amount),
      method: payment.method,
      category: expense.category,
      date: payment.paidAt,
      reference: expensePaymentReference(payment.id),
      description,
    });
  }
  if (expense.payments.length === 0 && expense.paidAt) {
    await postExpensePayment(tx, {
      orgId,
      userId: expense.createdById,
      amount: toHome(expense.amount),
      method: expense.method,
      category: expense.category,
      date: expense.paidAt,
      reference: expensePaidOnRecordReference(expense.id),
      description,
    });
  }
}

import type { Prisma } from "@prisma/client";

import { BOOKED_BILL_STATUSES } from "@/lib/procurement/bill-status";
import type { TxClient } from "@/lib/prisma";

import { branchForNewRecord, type BranchActor } from "@/lib/branches/scope";
import { cashAccountFor, postJournalEntry, postSupplierPayment, postSupplierTransferFee, recordCashAccountMovement, reverseJournalEntry } from "@/lib/accounting/post";
import { loadStockBooks, onAccount, supplierPaymentOnAccountLines } from "@/lib/accounting/stock-books";
import { parsePaymentMethod } from "@/lib/constants/payment-methods";
import { effectiveRateFromSettlement, toBaseAmount } from "@/lib/currency";
import { findRecentDuplicate } from "@/lib/dedup";

/**
 * Recording a payment on a supplier bill (issue #20). The only writer of
 * SupplierPayment rows and of a bill's paid amount and status: the bill page,
 * the payables page and the bulk "pay this bucket" action all come here, so
 * each gets the same balance check, duplicate check and ledger entry.
 */

export type SupplierBillPaidStatus = "POSTED" | "PART_PAID" | "PAID";

export function supplierBillStatus(totalAmount: number, paidAmount: number): SupplierBillPaidStatus {
  if (paidAmount <= 0) return "POSTED";
  if (paidAmount >= totalAmount) return "PAID";
  return "PART_PAID";
}

/**
 * Settle part of a bill with supplier credit: no money moves, so nothing is
 * posted to the ledger here. The bill's paidAmount is what is settled (the
 * balance owed is totalAmount - paidAmount everywhere); creditedAmount keeps
 * the part that was credit. The caller holds the bill's row lock and has
 * checked the amount against what is owed.
 */
export async function settleBillByCredit(tx: TxClient, input: { orgId: string; billId: string; amount: number }): Promise<void> {
  const after = await tx.supplierBill.update({
    where: { id: input.billId, orgId: input.orgId },
    data: { paidAmount: { increment: input.amount }, creditedAmount: { increment: input.amount } },
    select: { totalAmount: true, paidAmount: true },
  });
  if (after.paidAmount > after.totalAmount + 0.005) throw new SupplierPaymentOverBalance();
  await tx.supplierBill.update({
    where: { id: input.billId, orgId: input.orgId },
    data: { status: supplierBillStatus(after.totalAmount, after.paidAmount) },
  });
}

export type RecordSupplierPaymentResult =
  | { status: "RECORDED"; paymentId: string; currency: string; amount: number }
  /** No such bill in this organisation, or it is cancelled. */
  | { status: "NOT_FOUND" }
  /** More than is still owed; `balance` is what is, in the bill's `currency`. */
  | { status: "OVER_BALANCE"; balance: number; currency: string }
  /** The same amount on the same bill seconds ago: a double submission. */
  | { status: "DUPLICATE" };

/**
 * What a payment to a supplier is worth in base currency, excluding the
 * transfer charge: at its own (settled) rate, else from what left the bank,
 * else at its bill's rate. 0 when nothing gives a rate: it then posts nothing.
 */
export function supplierPaymentGoodsBase(
  payment: { amount: number; currency: string | null; exchangeRateToBase: number | null; feeAmount: number | null; baseAmountSent: number | null },
  bill: { exchangeRateToBase: number | null },
  baseCurrency: string,
): number {
  const currency = payment.currency || baseCurrency;
  if (currency === baseCurrency) return payment.amount;
  const rate = Number(payment.exchangeRateToBase);
  if (rate > 0) return payment.amount * rate;
  const sent = Number(payment.baseAmountSent);
  if (sent > 0) return Math.max(0, sent - (Number(payment.feeAmount) > 0 ? Number(payment.feeAmount) : 0));
  return toBaseAmount({ amount: payment.amount, currency, baseCurrency, exchangeRateToBase: bill.exchangeRateToBase ?? null });
}

/**
 * A supplier payment's ledger entry, under `supplier-pay:<paymentId>`. Cash
 * basis (Dr cost of sales, Cr cash) until the stock books start; then it
 * clears money owed at the bill's rate (ADR-014). Nothing when it is worth
 * nothing in base currency (no rate yet).
 */
async function postSupplierPaymentEntry(
  tx: TxClient,
  input: {
    orgId: string;
    userId: string;
    paymentId: string;
    /** In the bill's currency. */
    amount: number;
    /** What the goods part cost in base currency (supplierPaymentGoodsBase). */
    goodsBase: number;
    bill: { currency: string | null; exchangeRateToBase: number | null };
    baseCurrency: string;
    method: string | null;
    date: Date;
    description: string;
  },
): Promise<void> {
  const reference = `supplier-pay:${input.paymentId}`;
  const books = await loadStockBooks(tx, input.orgId);
  if (!(input.goodsBase > 0)) return;
  if (!onAccount(books, input.date)) {
    await postSupplierPayment(tx, {
      orgId: input.orgId, userId: input.userId, amount: input.goodsBase, method: input.method,
      date: input.date, reference, description: input.description,
    });
    return;
  }
  // The debt was booked at the bill's rate; with none, at what was paid.
  const owedAtBillRate = toBaseAmount({ amount: input.amount, currency: input.bill.currency || input.baseCurrency, baseCurrency: input.baseCurrency, exchangeRateToBase: input.bill.exchangeRateToBase });
  const owedBase = owedAtBillRate > 0 ? owedAtBillRate : input.goodsBase;
  const cash = cashAccountFor(input.method);
  const posted = await postJournalEntry(tx, {
    orgId: input.orgId, userId: input.userId, date: input.date, description: input.description, reference,
    lines: supplierPaymentOnAccountLines({ owedBase, cashBase: input.goodsBase, cashCode: cash }),
  });
  if (posted) {
    await recordCashAccountMovement(tx, {
      orgId: input.orgId, code: cash, amount: -input.goodsBase, date: input.date, description: input.description, reference,
    });
  }
}

/**
 * Post the ledger entry of each payment matched by `where` that was recorded
 * when nothing gave it a rate, and so posted nothing. Called once a rate is
 * set on the payment or on its bill. Under the payment's own reference, dated
 * when it was paid, by whoever recorded it. A payment that already has its
 * entry is skipped (postJournalEntry is idempotent on the reference).
 */
export async function postSkippedSupplierPayments(
  tx: TxClient,
  input: { orgId: string; baseCurrency: string; where: Prisma.SupplierPaymentWhereInput },
): Promise<void> {
  const payments = await tx.supplierPayment.findMany({
    where: { ...input.where, orgId: input.orgId },
    select: {
      id: true, billId: true, amount: true, currency: true, exchangeRateToBase: true, feeAmount: true,
      baseAmountSent: true, method: true, paidAt: true, createdById: true,
      bill: { select: { exchangeRateToBase: true, currency: true } },
    },
  });
  for (const payment of payments) {
    await postSupplierPaymentEntry(tx, {
      orgId: input.orgId,
      userId: payment.createdById,
      paymentId: payment.id,
      amount: payment.amount,
      goodsBase: supplierPaymentGoodsBase(payment, payment.bill, input.baseCurrency),
      bill: payment.bill,
      baseCurrency: input.baseCurrency,
      method: payment.method,
      date: payment.paidAt,
      description: `Supplier payment on bill ${payment.billId}`,
    });
  }
}

/** Thrown when a concurrent payment took the balance first; rolls the transaction back. */
export class SupplierPaymentOverBalance extends Error {}

/**
 * Record one payment on a bill, inside the caller's transaction.
 *
 * `amount` is in the bill's currency. The ledger is kept in base currency:
 * when the caller knows what left the bank (`baseAmountSent`, `feeAmount`) the
 * rate comes from that settlement; otherwise the bill's own rate is used.
 */
export async function recordSupplierPayment(
  tx: TxClient,
  input: {
    orgId: string;
    userId: string;
    billId: string;
    amount: number;
    baseCurrency: string;
    method?: string | null;
    reference?: string | null;
    paidAt?: Date;
    note?: string | null;
    /** Transfer charge, in base currency. */
    feeAmount?: number | null;
    /** What left the bank in base currency, charge included. */
    baseAmountSent?: number | null;
    /** Added to the ledger description, e.g. "payables" or "bulk". */
    source?: string;
    /** Who is paying; their branch is used only when the bill has none (ADR-012). */
    actor?: BranchActor;
  },
): Promise<RecordSupplierPaymentResult> {
  const { orgId, userId, billId, amount, baseCurrency } = input;
  // Lock the bill before reading its balance or looking for a duplicate. Both
  // reads used to run unlocked, so two identical part payments sent together
  // (a double click, a retry) each saw "no duplicate" and both went through:
  // the supplier paid twice, cost and cash moved twice. The increment below
  // only refused the pair when together they passed the bill total.
  await tx.$queryRaw`SELECT id FROM "SupplierBill" WHERE id = ${billId} AND "orgId" = ${orgId} FOR UPDATE`;
  const bill = await tx.supplierBill.findFirst({
    where: { id: billId, orgId, status: { in: BOOKED_BILL_STATUSES } },
    select: { id: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, branchId: true },
  });
  if (!bill) return { status: "NOT_FOUND" };

  const balance = bill.totalAmount - bill.paidAmount;
  if (amount > balance) return { status: "OVER_BALANCE", balance, currency: bill.currency || baseCurrency };

  // Paying a bill twice overstates what was paid out, so the same amount
  // arriving twice in seconds is one submission.
  const dup = await findRecentDuplicate(tx.supplierPayment, { orgId, billId, amount });
  if (dup) return { status: "DUPLICATE" };

  const currency = bill.currency || baseCurrency;
  const foreign = currency !== baseCurrency;
  const fee = Number.isFinite(input.feeAmount as number) && (input.feeAmount as number) > 0 ? (input.feeAmount as number) : null;
  const sent = Number.isFinite(input.baseAmountSent as number) && (input.baseAmountSent as number) > 0 ? (input.baseAmountSent as number) : null;
  // The rate is derived from the settlement, never typed and never fetched:
  // what a transfer costs is already implied by what left the account.
  const settledRate = foreign ? effectiveRateFromSettlement({ amount, baseAmountSent: sent, feeAmount: fee }) : null;
  // Base value of the goods themselves, excluding the charge.
  const goodsBase = supplierPaymentGoodsBase({ amount, currency, exchangeRateToBase: settledRate, feeAmount: fee, baseAmountSent: sent }, bill, baseCurrency);

  const method = parsePaymentMethod(input.method ?? "CASH", "OTHER");
  const payment = await tx.supplierPayment.create({
    data: {
      orgId,
      branchId: await branchForNewRecord(tx, orgId, input.actor, bill.branchId),
      billId,
      currency,
      exchangeRateToBase: settledRate,
      amount,
      feeAmount: fee,
      baseAmountSent: sent,
      method,
      reference: input.reference ?? null,
      ...(input.paidAt ? { paidAt: input.paidAt } : {}),
      note: input.note ?? null,
      createdById: userId,
    },
    select: { id: true, paidAt: true },
  });
  // Atomic increment, then re-check: a second concurrent payment waits on the
  // row lock, sees the first one's total, and is refused on overpay.
  const updated = await tx.supplierBill.update({
    where: { id: billId },
    data: { paidAmount: { increment: amount } },
    select: { paidAmount: true, totalAmount: true },
  });
  if (updated.paidAmount > updated.totalAmount + 0.005) throw new SupplierPaymentOverBalance();
  await tx.supplierBill.update({
    where: { id: billId },
    data: { status: supplierBillStatus(updated.totalAmount, updated.paidAmount) },
  });

  const suffix = input.source ? ` (${input.source})` : "";
  // In base currency: Dr Cost of Sales (cash basis) or Dr Accounts Payable
  // (stock books), Cr Cash.
  await postSupplierPaymentEntry(tx, {
    orgId,
    userId,
    paymentId: payment.id,
    amount,
    goodsBase,
    bill,
    baseCurrency,
    method,
    date: payment.paidAt,
    description: `Supplier payment on bill ${billId}${suffix}`,
  });
  // The charge is a finance cost, posted apart from the goods so cost of
  // sales stays the cost of what was bought.
  if (fee) {
    await postSupplierTransferFee(tx, {
      orgId,
      userId,
      amount: fee,
      method,
      date: payment.paidAt ?? undefined,
      reference: `supplier-fee:${payment.id}`,
      description: `Transfer charge on bill ${billId}`,
    });
  }
  return { status: "RECORDED", paymentId: payment.id, currency, amount };
}

/**
 * Delete a payment: the bill's paid amount and status go back, and the
 * payment's ledger entries are reversed. False when there was nothing to
 * delete (not in this organisation, or the bill is cancelled).
 */
export async function deleteSupplierPayment(
  tx: TxClient,
  input: { orgId: string; userId: string; billId: string; paymentId: string },
): Promise<boolean> {
  const { orgId, userId, billId, paymentId } = input;
  const payment = await tx.supplierPayment.findFirst({ where: { id: paymentId, orgId, billId }, select: { id: true, amount: true } });
  if (!payment) return false;
  const bill = await tx.supplierBill.findFirst({ where: { id: billId, orgId }, select: { totalAmount: true, paidAmount: true, status: true } });
  if (!bill || bill.status === "CANCELLED") return false;

  // Claimed by the delete itself: of two requests deleting the same payment,
  // only one finds a row, so the paid amount goes back once.
  const deleted = await tx.supplierPayment.deleteMany({ where: { id: payment.id, orgId, billId } });
  if (deleted.count === 0) return false;
  // Atomic decrement, then the status from what the row now holds: a payment
  // recorded or deleted at the same moment is not overwritten by an older read.
  const after = await tx.supplierBill.update({
    where: { id: billId },
    data: { paidAmount: { decrement: payment.amount } },
    select: { totalAmount: true, paidAmount: true },
  });
  const paid = Math.max(0, after.paidAmount);
  await tx.supplierBill.update({
    where: { id: billId },
    data: { status: supplierBillStatus(after.totalAmount, paid), ...(after.paidAmount < 0 ? { paidAmount: 0 } : {}) },
  });
  // Reverse the payment's ledger post and its fee post, or the P&L keeps
  // money that no longer exists.
  await reverseJournalEntry(tx, {
    orgId,
    userId,
    originalReference: `supplier-pay:${payment.id}`,
    description: `Reversal — supplier payment deleted (bill ${billId})`,
  });
  await reverseJournalEntry(tx, {
    orgId,
    userId,
    originalReference: `supplier-fee:${payment.id}`,
    description: `Reversal — transfer charge deleted (bill ${billId})`,
  });
  return true;
}

/**
 * Give a foreign-currency payment the rate it was recorded without. Only a
 * payment whose bill has no rate either: one with a rated bill converts with
 * the bill's rate. Returns how many rows changed (0 or 1).
 */
export async function setSupplierPaymentMissingRate(
  tx: TxClient,
  input: { orgId: string; id: string; baseCurrency: string; rate: number },
): Promise<number> {
  const result = await tx.supplierPayment.updateMany({
    where: {
      id: input.id,
      orgId: input.orgId,
      currency: { not: input.baseCurrency },
      exchangeRateToBase: null,
      bill: { exchangeRateToBase: null },
    },
    data: { exchangeRateToBase: input.rate },
  });
  return result.count;
}

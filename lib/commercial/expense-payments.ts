import type { Db, TxClient } from "@/lib/prisma";

import { BooksClosedError } from "@/lib/accounting/period-lock";
import { branchForNewRecord } from "@/lib/branches/scope";
import { paymentOnAccount, paymentShares, postExpensePaymentRow } from "@/lib/finance/expense-books";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { parsePaymentMethod } from "@/lib/constants/payment-methods";
import { toBaseAmount } from "@/lib/currency";

export type ExpensePaidStatus = "UNPAID" | "PART_PAID" | "PAID";

/** Derived status: no extra column to drift. Full payment stamps paidAt. */
export function expensePaymentStatus(amount: number, paidAmount: number): ExpensePaidStatus {
  if (paidAmount >= amount) return "PAID";
  if (paidAmount > 0) return "PART_PAID";
  return "UNPAID";
}

export type RecordExpensePaymentResult = {
  paymentId: string;
  paidAmount: number;
  isPaid: boolean;
};

/**
 * What an expense payment is worth in the ledger's currency, at the expense's
 * own rate. An expense in another currency with no rate is worth 0 here, so it
 * posts nothing, like every other money event without a rate: 100 dollars
 * posted as 100 shillings was wrong. Setting the rate later posts it
 * (lib/currency/post-after-rate).
 */
export function expenseLedgerAmount(amount: number, currency: string | null, rate: number | null, baseCurrency: string): number {
  return toBaseAmount({ amount, currency, baseCurrency, exchangeRateToBase: rate });
}

export const expensePaymentReference = (paymentId: string) => `expensepay:${paymentId}`;
/** The single entry of an expense recorded as already paid, with no payment rows. */
export const expensePaidOnRecordReference = (expenseId: string) => `expense:${expenseId}`;
export const expenseLedgerDescription = (expense: { expenseNumber: string; description: string }) =>
  `Expense ${expense.expenseNumber} — ${expense.description}`;

const ledgerReference = expensePaymentReference;

/**
 * Record one (possibly partial) payment against an expense (issue #22). The
 * only writer of ExpensePayment rows: the balance cap, the payment row, the
 * expense's paid amount and paid date, and the ledger entry all happen here,
 * in the caller's transaction, so a payment cannot exist without its entry
 * whichever screen recorded it.
 */
export async function recordExpensePayment(
  tx: TxClient,
  params: {
    orgId: string;
    userId: string;
    expenseId: string;
    amount: number;
    method?: string | null;
    paidAt: Date;
    note?: string | null;
  },
): Promise<RecordExpensePaymentResult> {
  const { orgId, userId, expenseId } = params;
  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new Error("Enter a payment amount greater than zero.");
  }
  // Two payments on one expense wait for each other here, so the second
  // measures the balance the first one left.
  await tx.$queryRaw`SELECT id FROM "Expense" WHERE id = ${expenseId} AND "orgId" = ${orgId} FOR UPDATE`;
  const expense = await tx.expense.findFirst({
    where: { id: expenseId, orgId },
    select: {
      id: true, expenseNumber: true, description: true, amount: true, currency: true,
      exchangeRateToBase: true, paidAmount: true, paidAt: true, branchId: true, category: true,
      taxAmount: true, withholdingAmount: true, bookedAt: true, voidedAt: true,
    },
  });
  if (!expense) throw new Error("Expense not found.");
  if (expense.voidedAt) throw new Error(`${expense.expenseNumber} is void.`);
  if (expense.paidAt) throw new Error(`${expense.expenseNumber} is already paid.`);
  const balance = expense.amount - expense.paidAmount;
  if (params.amount > balance) {
    throw new Error(
      `That is more than the ${expense.expenseNumber} balance of ${balance.toLocaleString()}.`,
    );
  }

  // How it was paid is said, never assumed: "none" used to mean the till.
  if (!params.method) throw new Error("Say how it was paid.");
  const method = parsePaymentMethod(params.method, "CASH");
  const shares = paymentShares(expense, expense.paidAmount, params.amount);
  const onAccount = await paymentOnAccount(tx, orgId, expense, params.paidAt);
  // The payment goes on its expense's branch (ADR-012).
  const branchId = await branchForNewRecord(tx, orgId, null, expense.branchId);
  const payment = await tx.expensePayment.create({
    data: {
      orgId,
      branchId,
      expenseId,
      currency: expense.currency,
      amount: params.amount,
      method,
      paidAt: params.paidAt,
      note: params.note ?? null,
      createdById: userId,
      taxShare: shares.tax,
      withheld: shares.withheld,
      onAccount,
    },
    select: { id: true },
  });

  const paidAmount = expense.paidAmount + params.amount;
  const isPaid = paidAmount >= expense.amount;
  await tx.expense.updateMany({
    where: { id: expenseId, orgId },
    data: { paidAmount, ...(isPaid ? { paidAt: params.paidAt } : {}) },
  });

  await postExpensePaymentRow(tx, { orgId, userId, paymentId: payment.id });

  await writeSystemAuditEvent({
    orgId,
    actorUserId: userId,
    entityType: "Expense",
    entityId: expenseId,
    action: "EXPENSE_PAID",
    summary: `${expense.expenseNumber} — ${params.amount.toLocaleString()} paid${shares.withheld > 0 ? `, ${shares.withheld.toLocaleString()} of it withheld for URA` : ""}${isPaid ? " — settled in full" : " — part payment"}`,
  }).catch(() => {});

  return { paymentId: payment.id, paidAmount, isPaid };
}

/**
 * Post the ledger entry for every expense payment that has none. Payments
 * recorded from Payables before #22 were never posted, and the ones recorded
 * on the expenses page were posted after the fact with errors ignored. Each
 * entry is dated on its payment date. Safe to run again: a payment that
 * already has its entry is skipped.
 */
export async function postMissingExpensePaymentEntries(
  db: Db,
  options: { dryRun?: boolean; limit?: number } = {},
): Promise<{ missing: number; posted: number }> {
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT p.id FROM "ExpensePayment" p
    WHERE NOT EXISTS (
      SELECT 1 FROM "JournalEntry" j WHERE j."orgId" = p."orgId" AND j.reference = 'expensepay:' || p.id
    )
    ORDER BY p."paidAt" ASC
    LIMIT ${options.limit ?? 500}`;
  if (options.dryRun || rows.length === 0) return { missing: rows.length, posted: 0 };

  let posted = 0;
  for (const { id } of rows) {
    const payment = await db.expensePayment.findUnique({
      where: { id },
      select: { id: true, orgId: true, createdById: true, expense: { select: { createdById: true, voidedAt: true } } },
    });
    if (!payment?.orgId || payment.expense.voidedAt) continue;
    const orgId = payment.orgId;
    const userId = payment.createdById ?? payment.expense.createdById;
    if (!userId) continue;
    try {
      // In another currency with no rate this posts nothing until it has one.
      await db.$transaction((tx) => postExpensePaymentRow(tx, { orgId, userId, paymentId: payment.id }));
    } catch (error) {
      // Paid in a month the business has closed: leave it, and carry on with
      // the rest rather than stopping the whole repair at one row.
      if (error instanceof BooksClosedError) continue;
      throw error;
    }
    const done = await db.journalEntry.findFirst({ where: { orgId, reference: ledgerReference(payment.id) }, select: { id: true } });
    if (done) posted += 1;
  }
  return { missing: rows.length, posted };
}

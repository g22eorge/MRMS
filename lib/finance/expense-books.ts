import type { PaymentMethod, Prisma } from "@prisma/client";

import {
  cashAccountFor,
  expenseAccountFor,
  postExpensePayment,
  postJournalEntry,
  recordCashAccountMovement,
  reverseJournalEntry,
} from "@/lib/accounting/post";
import { booksLockedThrough } from "@/lib/accounting/period-lock";
import { OWED_TO_SUPPLIERS, loadStockBooks, onAccount, openPostingDate, postOrReplace, type Line } from "@/lib/accounting/stock-books";
import { normalizeCurrency, toBaseAmount } from "@/lib/currency";
import type { TxClient } from "@/lib/prisma";

/**
 * Expenses in the books (owner, 2026-12-23).
 *
 * An expense may carry VAT (claimed back on the VAT return) and tax withheld
 * for URA (6% of the amount before VAT). Before a business starts its stock
 * books (ADR-014) expenses are cash basis: each payment posts
 *
 *   Dr expense (less VAT), Dr 2100 VAT, Cr cash (less withheld), Cr 2210 withheld
 *
 * From then, an expense is booked as owed when it is recorded
 *
 *   Dr expense (less VAT), Dr 2100 VAT, Cr 2000 owed       `expense-owed:<id>`
 *
 * and each payment clears it: Dr 2000, Cr cash, Cr 2210.
 *
 * A wrong expense is voided, not deleted: the record stays, and every entry
 * it made is taken back on its own date, or on the first open day when the
 * books are closed on that date.
 */

export const WITHHOLDING_RATE = 0.06;
export const WITHHOLDING = "2210";
const VAT = "2100";

export const expenseOwedReference = (expenseId: string) => `expense-owed:${expenseId}`;
export const expensePaidOnRecordRef = (expenseId: string) => `expense:${expenseId}`;
export const expensePaymentRef = (paymentId: string) => `expensepay:${paymentId}`;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Tax withheld for URA: 6% of the amount before VAT. */
export function withholdingFor(amount: number, taxAmount: number): number {
  return round2(Math.max(0, amount - taxAmount) * WITHHOLDING_RATE);
}

/**
 * The VAT and tax withheld in the part of an expense one payment settles: the
 * same share of each as the payment is of the amount, rounded so that the
 * payments together come to exactly the totals.
 */
export function paymentShares(
  expense: { amount: number; taxAmount: number; withholdingAmount: number },
  settledBefore: number,
  settling: number,
): { tax: number; withheld: number } {
  if (!(expense.amount > 0)) return { tax: 0, withheld: 0 };
  const upTo = (total: number, settled: number) => round2(total * Math.min(1, Math.max(0, settled) / expense.amount));
  const after = settledBefore + settling;
  return {
    tax: round2(upTo(expense.taxAmount, after) - upTo(expense.taxAmount, settledBefore)),
    withheld: round2(upTo(expense.withholdingAmount, after) - upTo(expense.withholdingAmount, settledBefore)),
  };
}

type Money = { currency: string | null; exchangeRateToBase: number | null };

const toBase = (amount: number, row: Money, baseCurrency: string) =>
  toBaseAmount({ amount, currency: row.currency, baseCurrency, exchangeRateToBase: row.exchangeRateToBase });

const needsRate = (row: Money, baseCurrency: string) =>
  normalizeCurrency(row.currency, baseCurrency) !== baseCurrency && !(Number(row.exchangeRateToBase) > 0);

const description = (e: { expenseNumber: string; description: string }) => `Expense ${e.expenseNumber} — ${e.description}`;

const EXPENSE_SELECT = {
  id: true, expenseNumber: true, description: true, category: true, amount: true, taxAmount: true,
  withholdingAmount: true, currency: true, exchangeRateToBase: true, paidAt: true, createdAt: true,
  bookedAt: true, voidedAt: true, method: true, createdById: true,
} as const;

async function baseCurrencyOf(tx: Pick<TxClient, "organization">, orgId: string): Promise<string> {
  const org = await tx.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
  return normalizeCurrency(org?.baseCurrency, "UGX");
}

/**
 * Book an expense as owed when the stock books cover it, or book it again
 * after its amount, VAT or category changed (`replace`). An expense left on
 * cash basis stays so. Returns whether it is booked.
 */
export async function bookExpense(
  tx: TxClient,
  input: { orgId: string; userId: string; expenseId: string; replace?: boolean },
): Promise<boolean> {
  const { orgId, userId, expenseId } = input;
  const e = await tx.expense.findFirst({ where: { id: expenseId, orgId }, select: EXPENSE_SELECT });
  if (!e || e.voidedAt) return false;
  if (e.bookedAt && !input.replace) return true;
  const books = await loadStockBooks(tx, orgId);
  // Its own date: when it was paid, if it was recorded as paid; else when recorded.
  const at = e.bookedAt ?? e.paidAt ?? e.createdAt;
  if (!e.bookedAt && (input.replace || !onAccount(books, at))) return false;
  // Paid on cash basis already: that payment was the expense in the books.
  if (!e.bookedAt && (await tx.expensePayment.count({ where: { orgId, expenseId: e.id, onAccount: false } })) > 0) return false;
  if (needsRate(e, books.baseCurrency)) return false;
  const total = toBase(e.amount, e, books.baseCurrency);
  const tax = Math.min(total, toBase(e.taxAmount, e, books.baseCurrency));
  const lines: Line[] = [
    { code: await expenseAccountFor(tx, orgId, e.category), debit: total - tax, memo: "Operating expense" },
    ...(tax > 0 ? [{ code: VAT, debit: tax, memo: "VAT on purchases" }] : []),
    { code: OWED_TO_SUPPLIERS, credit: total, memo: "Owed for an expense" },
  ];
  const date = e.bookedAt ?? (await openPostingDate(tx, orgId, at));
  await postOrReplace(tx, { orgId, userId, reference: expenseOwedReference(e.id), date, description: description(e), lines });
  if (!e.bookedAt) await tx.expense.updateMany({ where: { id: e.id, orgId }, data: { bookedAt: date } });
  return true;
}

/**
 * The entry of an expense recorded as already paid, with no payment rows:
 * cash basis, or clearing what it was booked as owing.
 */
export async function postExpensePaidOnRecord(tx: TxClient, input: { orgId: string; userId: string; expenseId: string }): Promise<void> {
  const { orgId, userId, expenseId } = input;
  const e = await tx.expense.findFirst({ where: { id: expenseId, orgId }, select: EXPENSE_SELECT });
  if (!e || e.voidedAt || !e.paidAt) return;
  const baseCurrency = await baseCurrencyOf(tx, orgId);
  await postExpensePayment(tx, {
    orgId,
    userId,
    amount: toBase(e.amount, e, baseCurrency),
    tax: toBase(e.taxAmount, e, baseCurrency),
    withheld: toBase(e.withholdingAmount, e, baseCurrency),
    onAccount: e.bookedAt !== null,
    method: e.method,
    category: e.category,
    date: e.paidAt,
    reference: expensePaidOnRecordRef(e.id),
    description: description(e),
  });
}

/** Whether a payment dated `paidAt` clears money owed rather than being the expense itself. */
export async function paymentOnAccount(tx: TxClient, orgId: string, expense: { bookedAt: Date | null }, paidAt: Date): Promise<boolean> {
  if (expense.bookedAt) return true;
  // Recorded before the start and still owed then: the opening entry put its
  // balance in 2000, so paying it now clears that.
  return onAccount(await loadStockBooks(tx, orgId), paidAt);
}

/** The ledger entry of one payment row. */
export async function postExpensePaymentRow(tx: TxClient, input: { orgId: string; userId: string; paymentId: string }): Promise<void> {
  const { orgId, userId, paymentId } = input;
  const p = await tx.expensePayment.findFirst({
    where: { id: paymentId, orgId },
    select: {
      id: true, amount: true, taxShare: true, withheld: true, onAccount: true, method: true, paidAt: true,
      expense: { select: { expenseNumber: true, description: true, currency: true, exchangeRateToBase: true, category: true, voidedAt: true } },
    },
  });
  if (!p || p.expense.voidedAt) return;
  const baseCurrency = await baseCurrencyOf(tx, orgId);
  await postExpensePayment(tx, {
    orgId,
    userId,
    amount: toBase(p.amount, p.expense, baseCurrency),
    tax: p.onAccount ? 0 : toBase(p.taxShare, p.expense, baseCurrency),
    withheld: toBase(p.withheld, p.expense, baseCurrency),
    onAccount: p.onAccount,
    method: p.method,
    category: p.expense.category,
    date: p.paidAt,
    reference: expensePaymentRef(p.id),
    description: description(p.expense),
  });
}

type Entry = { reference: string; date: Date };

/** Every live entry an expense made, its reversals and the reversed left out. */
async function liveEntries(tx: TxClient, orgId: string, expenseId: string): Promise<Entry[]> {
  const payments = await tx.expensePayment.findMany({ where: { orgId, expenseId }, select: { id: true } });
  const roots = [expenseOwedReference(expenseId), expensePaidOnRecordRef(expenseId), ...payments.map((p) => expensePaymentRef(p.id))];
  const rows = await tx.journalEntry.findMany({
    where: {
      orgId,
      status: "POSTED",
      OR: roots.flatMap((reference) => [{ reference }, { reference: { startsWith: `${reference}:` } }]),
    },
    select: { reference: true, date: true },
    orderBy: { createdAt: "asc" },
  });
  const all = rows.filter((r): r is Entry => Boolean(r.reference));
  const reversed = new Set(all.filter((r) => r.reference.endsWith(":reversal")).map((r) => r.reference.slice(0, -":reversal".length)));
  return all.filter((r) => !r.reference.endsWith(":reversal") && !reversed.has(r.reference));
}

/** Whether any entry of the expense is in closed books. */
export async function expenseInClosedBooks(tx: TxClient, orgId: string, expenseId: string): Promise<boolean> {
  const lock = await booksLockedThrough(tx, orgId);
  if (!lock) return false;
  const entries = await liveEntries(tx, orgId, expenseId);
  return entries.some((e) => e.date.getTime() <= lock.getTime());
}

/**
 * Move what an expense posted from its old category's account to the new
 * one, on the date of each entry, so the ledger and every report agree on
 * where it went. The caller has checked none of it is in closed books.
 */
export async function moveExpenseCategory(
  tx: TxClient,
  input: { orgId: string; userId: string; expenseId: string; from: string; to: string },
): Promise<void> {
  const { orgId, userId, expenseId } = input;
  const fromCode = await expenseAccountFor(tx, orgId, input.from);
  const toCode = await expenseAccountFor(tx, orgId, input.to);
  if (fromCode === toCode) return;
  const accounts = await tx.chartOfAccount.findMany({ where: { orgId, code: fromCode }, select: { id: true } });
  const fromId = accounts[0]?.id;
  if (!fromId) return;
  const entries = await liveEntries(tx, orgId, expenseId);
  const roots = new Map<string, { date: Date; net: number }>();
  for (const entry of entries) {
    const lines = await tx.journalLine.findMany({
      where: { accountId: fromId, journalEntry: { orgId, reference: entry.reference } },
      select: { debit: true, credit: true },
    });
    const net = lines.reduce((s, l) => s + (l.debit ?? 0) - (l.credit ?? 0), 0);
    const root = entry.reference.replace(/:(amend|adj):\d+$/, "");
    const at = roots.get(root) ?? { date: entry.date, net: 0 };
    at.net += net;
    roots.set(root, at);
  }
  const e = await tx.expense.findFirst({ where: { id: expenseId, orgId }, select: { expenseNumber: true, description: true } });
  for (const [root, { date, net }] of roots) {
    if (Math.abs(net) < 0.005) continue;
    // Numbered past every earlier move, reversed or not: a reference posts once.
    const earlier = await tx.journalEntry.count({ where: { orgId, reference: { startsWith: `${root}:adj:` }, NOT: { reference: { endsWith: ":reversal" } } } });
    await postJournalEntry(tx, {
      orgId,
      userId,
      date,
      description: `Category changed: ${e ? description(e) : "expense"}`,
      reference: `${root}:adj:${earlier + 1}`,
      lines: net > 0
        ? [{ code: toCode, debit: net, memo: "Operating expense" }, { code: fromCode, credit: net, memo: "Moved to its new category" }]
        : [{ code: fromCode, debit: -net, memo: "Moved to its new category" }, { code: toCode, credit: -net, memo: "Operating expense" }],
    });
  }
}

/**
 * Salaries keeps its own expenses in step with the payslips, so one is changed
 * only from there (ADR-017). Paying the PAYE or NSSF owed is not a change.
 */
export async function refuseSalariesExpense(tx: TxClient, orgId: string, expenseId: string): Promise<void> {
  const made = await tx.expense.findFirst({
    where: { id: expenseId, orgId, ...MADE_BY_SALARIES },
    select: { expenseNumber: true },
  });
  if (made) throw new Error(`${made.expenseNumber} was made by Salaries. Undo it there.`);
}

/** Expenses that Salaries made: an advance, a person's pay, or the PAYE and NSSF owed. */
export const MADE_BY_SALARIES = {
  OR: [{ staffAdvance: { isNot: null } }, { payslip: { isNot: null } }, { payslipsPaye: { some: {} } }, { payslipsNssf: { some: {} } }],
} satisfies Prisma.ExpenseWhereInput;

/**
 * Void an expense: kept on file, marked void, and every entry it made taken
 * back on its own date, or the first open day when the books are closed then.
 */
export async function voidExpense(
  tx: TxClient,
  input: { orgId: string; userId: string; expenseId: string; reason: string; now?: Date; bySalaries?: boolean },
): Promise<{ expenseNumber: string }> {
  const { orgId, userId, expenseId } = input;
  if (!input.bySalaries) await refuseSalariesExpense(tx, orgId, expenseId);
  await tx.$queryRaw`SELECT id FROM "Expense" WHERE id = ${expenseId} AND "orgId" = ${orgId} FOR UPDATE`;
  const e = await tx.expense.findFirst({ where: { id: expenseId, orgId }, select: { ...EXPENSE_SELECT, payments: { select: { id: true, method: true } } } });
  if (!e) throw new Error("Expense not found.");
  if (e.voidedAt) throw new Error(`${e.expenseNumber} is already void.`);
  const lock = await booksLockedThrough(tx, orgId);
  const methodOf = new Map<string, PaymentMethod | null>([
    [expensePaidOnRecordRef(e.id), e.method],
    ...e.payments.map((p) => [expensePaymentRef(p.id), p.method] as [string, PaymentMethod]),
  ]);
  for (const entry of await liveEntries(tx, orgId, expenseId)) {
    const date = await openPostingDate(tx, orgId, entry.date);
    const reversal = await reverseJournalEntry(tx, {
      orgId, userId, originalReference: entry.reference, date, description: `Void: ${description(e)}`,
    });
    if (!reversal) continue;
    // Money that went out of a till, phone or bank comes back on its register.
    const root = entry.reference.replace(/:(amend|adj):\d+$/, "");
    if (!methodOf.has(root)) continue;
    const code = cashAccountFor(methodOf.get(root));
    const cashLines = await tx.journalLine.findMany({
      where: { journalEntry: { orgId, reference: entry.reference }, account: { code } },
      select: { debit: true, credit: true },
    });
    const out = cashLines.reduce((s, l) => s + (l.credit ?? 0) - (l.debit ?? 0), 0);
    if (out > 0) {
      await recordCashAccountMovement(tx, { orgId, code, amount: out, date, description: `Void: ${description(e)}`, reference: `${entry.reference}:reversal` });
    }
  }
  await tx.expense.updateMany({
    where: { id: e.id, orgId },
    data: { voidedAt: input.now ?? new Date(), voidedById: userId, voidReason: input.reason, voidLockedThrough: lock },
  });
  return { expenseNumber: e.expenseNumber };
}

/**
 * Delete an expense nothing has been paid on. One booked as owed has that
 * entry taken back on its own date; in closed books it must be voided instead.
 */
export async function deleteUnpaidExpense(tx: TxClient, input: { orgId: string; userId: string; expenseId: string }): Promise<{ expenseNumber: string; description: string; storage: string[] }> {
  const { orgId, userId, expenseId } = input;
  await refuseSalariesExpense(tx, orgId, expenseId);
  await tx.$queryRaw`SELECT id FROM "Expense" WHERE id = ${expenseId} AND "orgId" = ${orgId} FOR UPDATE`;
  const e = await tx.expense.findFirst({
    where: { id: expenseId, orgId },
    select: { ...EXPENSE_SELECT, paidAmount: true, _count: { select: { payments: true } }, files: { select: { storageKey: true, url: true } } },
  });
  if (!e) throw new Error("Expense not found.");
  if (e.paidAt || e.paidAmount > 0 || e._count.payments > 0) throw new Error(`${e.expenseNumber} has been paid: void it instead.`);
  if (await expenseInClosedBooks(tx, orgId, expenseId)) throw new Error(`${e.expenseNumber} is in closed books: void it instead.`);
  for (const entry of await liveEntries(tx, orgId, expenseId)) {
    await reverseJournalEntry(tx, { orgId, userId, originalReference: entry.reference, date: entry.date, description: `Deleted: ${description(e)}` });
  }
  await tx.expense.deleteMany({ where: { id: e.id, orgId } });
  return { expenseNumber: e.expenseNumber, description: e.description, storage: e.files.map((f) => f.storageKey || f.url) };
}

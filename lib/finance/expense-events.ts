import type { PaymentMethod } from "@prisma/client";

import { normalizeCurrency, toBaseAmount } from "@/lib/currency";
import { prisma } from "@/lib/prisma";

/**
 * Expenses as the books count them, in base currency, one event per entry an
 * expense makes (lib/finance/expense-books.ts):
 *
 *   booked as owed     cost and VAT on the day it was booked, no cash
 *   paid, cash basis   cost (less VAT) and VAT on the day paid, and the cash
 *   paid, on account   only the cash: the cost was counted when booked
 *
 * `cash` is what left the business: the amount less tax withheld for URA.
 * A voided expense counts nothing, except that what it counted on days that
 * were already closed when it was voided is taken back on the first open day,
 * as the ledger takes it back. Profit, cash flow, the expenses page and the
 * VAT return all read this, so they agree with each other and the ledger.
 */
export type ExpenseEvent = {
  at: Date;
  expenseId: string;
  category: string;
  method: PaymentMethod | null;
  cost: number;
  tax: number;
  cash: number;
};

type Range = { start?: Date; end?: Date };

type VoidInfo = { voidedAt: Date | null; voidLockedThrough: Date | null };
type Money = { currency: string | null; exchangeRateToBase: number | null };

const EXPENSE = {
  id: true, category: true, currency: true, exchangeRateToBase: true, amount: true, taxAmount: true,
  withholdingAmount: true, paidAt: true, bookedAt: true, method: true, voidedAt: true, voidLockedThrough: true,
} as const;

type ExpenseRow = Money & VoidInfo & {
  id: string; category: string; amount: number; taxAmount: number; withholdingAmount: number;
  paidAt: Date | null; bookedAt: Date | null; method: PaymentMethod | null;
};
type PaymentRow = { amount: number; taxShare: number; withheld: number; onAccount: boolean; method: PaymentMethod; paidAt: Date };

/** Every event of one expense, before voiding is applied. */
export function eventsOf(e: ExpenseRow, payments: PaymentRow[] | null, baseCurrency: string): ExpenseEvent[] {
  const base = (amount: number) =>
    toBaseAmount({ amount, currency: normalizeCurrency(e.currency, baseCurrency), baseCurrency, exchangeRateToBase: e.exchangeRateToBase });
  const events: ExpenseEvent[] = [];
  const one = (at: Date, cost: number, tax: number, cash: number, method: PaymentMethod | null) =>
    events.push({ at, expenseId: e.id, category: e.category, method, cost, tax, cash });
  if (e.bookedAt) one(e.bookedAt, base(e.amount - e.taxAmount), base(e.taxAmount), 0, null);
  if (payments === null) return events;
  if (payments.length === 0 && e.paidAt) {
    const booked = e.bookedAt !== null;
    one(e.paidAt, booked ? 0 : base(e.amount - e.taxAmount), booked ? 0 : base(e.taxAmount), base(e.amount - e.withholdingAmount), e.method);
  }
  for (const p of payments) {
    one(p.paidAt, p.onAccount ? 0 : base(p.amount - p.taxShare), p.onAccount ? 0 : base(p.taxShare), base(p.amount - p.withheld), p.method);
  }
  return events;
}

/**
 * What voiding leaves: nothing, but for events on days closed when it was
 * voided, which stay and are taken back the moment after the lock.
 */
export function afterVoid(events: ExpenseEvent[], v: VoidInfo): ExpenseEvent[] {
  if (!v.voidedAt) return events;
  const lock = v.voidLockedThrough;
  if (!lock) return [];
  const kept = events.filter((e) => e.at.getTime() <= lock.getTime());
  const back = new Date(lock.getTime() + 1);
  return [...kept, ...kept.map((e) => ({ ...e, at: back, cost: -e.cost, tax: -e.tax, cash: -e.cash }))];
}

const inRange = (at: Date, range: Range) =>
  (!range.start || at.getTime() >= range.start.getTime()) && (!range.end || at.getTime() <= range.end.getTime());

const dateWhere = (range: Range) => ({ ...(range.start ? { gte: range.start } : {}), ...(range.end ? { lte: range.end } : {}) });

export async function loadExpenseEvents(
  orgId: string,
  baseCurrency: string,
  range: Range,
  branchId?: string | null,
): Promise<ExpenseEvent[]> {
  const branch = branchId ? { branchId } : {};
  const when = dateWhere(range);
  // A void taken back in this range: its lock is the moment before.
  const lockWhen = dateWhere({
    start: range.start ? new Date(range.start.getTime() - 1) : undefined,
    end: range.end ? new Date(range.end.getTime() - 1) : undefined,
  });
  const PAYMENT = { amount: true, taxShare: true, withheld: true, onAccount: true, method: true, paidAt: true } as const;
  const [booked, payments, paidOnRecord, voided] = await Promise.all([
    prisma.expense.findMany({ where: { orgId, ...branch, bookedAt: when }, select: EXPENSE }),
    prisma.expensePayment.findMany({ where: { orgId, ...branch, paidAt: when }, select: { ...PAYMENT, expense: { select: EXPENSE } } }),
    prisma.expense.findMany({ where: { orgId, ...branch, paidAt: when, payments: { none: {} } }, select: EXPENSE }),
    prisma.expense.findMany({
      where: { orgId, ...branch, voidedAt: { not: null }, voidLockedThrough: lockWhen },
      select: { ...EXPENSE, payments: { select: PAYMENT } },
    }),
  ]);

  const events: ExpenseEvent[] = [];
  // Counted where they happened, unless a void took them out.
  const keep = (row: ExpenseRow, list: ExpenseEvent[]) => {
    for (const e of list) {
      if (row.voidedAt && !(row.voidLockedThrough && e.at.getTime() <= row.voidLockedThrough.getTime())) continue;
      if (inRange(e.at, range)) events.push(e);
    }
  };
  for (const row of booked) keep(row, eventsOf({ ...row, paidAt: null }, null, baseCurrency));
  for (const p of payments) {
    keep(p.expense, eventsOf({ ...p.expense, bookedAt: null, paidAt: null }, [p], baseCurrency));
  }
  for (const row of paidOnRecord) keep(row, eventsOf({ ...row, bookedAt: null }, [], baseCurrency).map((e) => (row.bookedAt ? { ...e, cost: 0, tax: 0 } : e)));
  // And taken back on the first open day after a void.
  for (const row of voided) {
    const all = afterVoid(eventsOf(row, row.payments, baseCurrency), row);
    for (const e of all) if (e.cost < 0 || e.tax < 0 || e.cash < 0) if (inRange(e.at, range)) events.push(e);
  }
  return events;
}

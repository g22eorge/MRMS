/**
 * The daily till count (owner 2026-12-08, review finding 39).
 *
 * A branch's till is opened with a float and counted at the end of the day.
 * What should be there is the opening cash, plus the cash taken at the branch
 * since it opened, less the cash paid out (refunds, expenses, technician
 * payouts and supplier payments paid in cash).
 * The count keeps that figure, the cash counted and who counted it, so the
 * difference stays as it was on the day for managers to see.
 *
 * Only the business's own currency is counted: cash in another currency is not
 * in the same drawer total.
 */
import { CASH_IN_PAYMENT } from "@/lib/finance/payment-kinds";
import type { Db } from "@/lib/prisma";
import { roundMoney } from "@/lib/currency";

export type TillFigures = { cashTaken: number; cashPaidOut: number };

const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0);

/**
 * Cash in and out at one branch between two moments, in the base currency.
 * Out is everything the books take from the till account (1010) when paid in
 * cash: refunds, expenses (paid in parts or recorded as paid), technician
 * payouts and supplier payments with their fee (owner 2026-12-08, finding 47).
 */
export async function tillFigures(
  db: Db,
  input: { orgId: string; branchId: string; baseCurrency: string; since: Date; until: Date },
): Promise<TillFigures> {
  const { orgId, branchId, baseCurrency, since, until } = input;
  const when = { gte: since, lte: until };
  const own = { currency: baseCurrency };
  const [taken, paymentRefunds, refunds, expensePayments, expensesPaidOnRecord, payouts, supplierPayments] = await Promise.all([
    db.payment.findMany({ where: { orgId, branchId, method: "CASH", ...own, ...CASH_IN_PAYMENT, receivedAt: when }, select: { amount: true } }),
    db.payment.findMany({ where: { orgId, branchId, method: "CASH", ...own, kind: "REFUND", receivedAt: when }, select: { amount: true } }),
    db.refund.findMany({ where: { orgId, branchId, method: "CASH", ...own, refundedAt: when }, select: { amount: true } }),
    // Less tax withheld for URA: that part never left the till. A voided expense was never paid.
    db.expensePayment.findMany({ where: { orgId, branchId, method: "CASH", ...own, paidAt: when, expense: { voidedAt: null } }, select: { amount: true, withheld: true } })
      .then((rows) => rows.map((r) => ({ amount: r.amount - r.withheld }))),
    // Recorded as paid when entered: no payment rows, the expense itself is the payment.
    db.expense.findMany({ where: { orgId, branchId, method: "CASH", ...own, paidAt: when, payments: { none: {} }, voidedAt: null }, select: { amount: true, withholdingAmount: true } })
      .then((rows) => rows.map((r) => ({ amount: r.amount - r.withholdingAmount }))),
    // A payout has no branch of its own; it is paid at its job's.
    db.technicianPayout.findMany({ where: { orgId, method: "CASH", paidAt: when, job: { branchId } }, select: { amount: true } }),
    db.supplierPayment.findMany({ where: { orgId, branchId, method: "CASH", ...own, paidAt: when }, select: { amount: true, feeAmount: true } }),
  ]);
  const supplierOut = supplierPayments.reduce((total, row) => total + row.amount + (row.feeAmount ?? 0), 0);
  return {
    cashTaken: roundMoney(sum(taken), baseCurrency),
    cashPaidOut: roundMoney(
      sum(paymentRefunds) + sum(refunds) + sum(expensePayments) + sum(expensesPaidOnRecord) + sum(payouts) + supplierOut,
      baseCurrency,
    ),
  };
}

export const expectedCash = (opening: number, figures: TillFigures, baseCurrency: string) =>
  roundMoney(opening + figures.cashTaken - figures.cashPaidOut, baseCurrency);

/** The branch's open till, newest first. */
export function openTill(db: Db, orgId: string, branchId: string) {
  return db.cashierShift.findFirst({
    where: { orgId, branchId, status: "OPEN" },
    orderBy: { openedAt: "desc" },
  });
}

export type TillResult = { ok: true; message: string } | { ok: false; error: string };

export async function startTill(
  db: Db,
  input: { orgId: string; branchId: string; userId: string; openingCash: number },
): Promise<TillResult> {
  if (!Number.isFinite(input.openingCash) || input.openingCash < 0) return { ok: false, error: "Enter the cash in the till, 0 or more." };
  return db.$transaction(async (tx) => {
    // One open till a branch: two people opening at once make one.
    await tx.$queryRaw`SELECT id FROM "Branch" WHERE id = ${input.branchId} AND "orgId" = ${input.orgId} FOR UPDATE`;
    const open = await tx.cashierShift.findFirst({ where: { orgId: input.orgId, branchId: input.branchId, status: "OPEN" }, select: { id: true } });
    if (open) return { ok: false, error: "The till is open already. Count it before opening it again." } as const;
    await tx.cashierShift.create({
      data: { orgId: input.orgId, branchId: input.branchId, cashierId: input.userId, openingCash: input.openingCash },
    });
    return { ok: true, message: "Till opened" } as const;
  });
}

export async function countTill(
  db: Db,
  input: { orgId: string; branchId: string; userId: string; baseCurrency: string; counted: number; notes: string | null; now?: Date },
): Promise<TillResult & { difference?: number; expected?: number; shiftId?: string }> {
  if (!Number.isFinite(input.counted) || input.counted < 0) return { ok: false, error: "Enter the cash you counted, 0 or more." };
  const now = input.now ?? new Date();
  const shift = await openTill(db, input.orgId, input.branchId);
  if (!shift) return { ok: false, error: "The till is not open, so there is nothing to count." };
  const figures = await tillFigures(db, { orgId: input.orgId, branchId: input.branchId, baseCurrency: input.baseCurrency, since: shift.openedAt, until: now });
  const expected = expectedCash(shift.openingCash, figures, input.baseCurrency);
  // Only the open till is counted: a second count at the same moment finds it counted.
  const saved = await db.cashierShift.updateMany({
    where: { id: shift.id, orgId: input.orgId, status: "OPEN" },
    data: { status: "COUNTED", closingCash: input.counted, expectedCash: expected, closedAt: now, closedById: input.userId, notes: input.notes },
  });
  if (saved.count === 0) return { ok: false, error: "Someone else counted the till just now." };
  const difference = roundMoney(input.counted - expected, input.baseCurrency);
  return { ok: true, message: "Till counted", difference, expected, shiftId: shift.id };
}

/** Put aside a till left open from an earlier day without a count. */
export async function setTillAside(
  db: Db,
  input: { orgId: string; branchId: string; userId: string; now?: Date },
): Promise<TillResult & { shiftId?: string }> {
  const shift = await openTill(db, input.orgId, input.branchId);
  if (!shift) return { ok: false, error: "The till is not open." };
  const saved = await db.cashierShift.updateMany({
    where: { id: shift.id, orgId: input.orgId, status: "OPEN" },
    data: { status: "NOT_COUNTED", closedAt: input.now ?? new Date(), closedById: input.userId, notes: "Set aside without a count" },
  });
  return saved.count === 0 ? { ok: false, error: "The till is not open." } : { ok: true, message: "Till set aside", shiftId: shift.id };
}

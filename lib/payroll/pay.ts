import type { PaymentMethod } from "@prisma/client";

import { loadStockBooks } from "@/lib/accounting/stock-books";
import { nextExpenseNumber } from "@/lib/commercial/org-number";
import { bookExpense, expenseInClosedBooks, voidExpense } from "@/lib/finance/expense-books";
import { writeExpense } from "@/lib/finance/record-expense";
import { calculatePay, hasUgandaTaxes } from "@/lib/payroll/calculate";
import { payMonthName, payTaxesDueAt } from "@/lib/payroll/months";
import { prisma, type Db, type TxClient } from "@/lib/prisma";

/**
 * Paying the team (ADR-017). Nothing here sends money: it records what the
 * business paid.
 *
 * Everything is an ordinary SALARIES expense, so profit, cash, payables, the
 * books and salary privacy need no rules of their own:
 *
 *   an advance           paid the day it was given
 *   a person's pay       paid, less whatever was taken off
 *   PAYE, NSSF           owed, one of each per branch paid together
 *
 * Together they come to the whole pay plus the business's own NSSF. Every
 * change takes the business's payroll lock, so two people paying at once
 * cannot pay someone twice or take one advance back twice.
 */

/** A refusal worded for the person paying. */
export class PayrollError extends Error {}

/** Someone with an account is called what the account says; anyone else what was typed. */
export const staffName = (person: { name: string; user: { name: string } | null }) => person.user?.name || person.name;

type Actor = { orgId: string; userId: string };

const lockPayroll = (tx: TxClient, orgId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payroll:${orgId}`}))`;

const cents = (n: number) => Math.round(n * 100) / 100;
const isMoney = (n: number) => Number.isFinite(n) && n >= 0 && cents(n) === n;

/** What each person still has to give back: advances, less what payslips took. */
export async function advancesOwed(db: Db | TxClient, orgId: string, staffPayIds?: string[]): Promise<Map<string, number>> {
  const who = staffPayIds ? { staffPayId: { in: staffPayIds } } : {};
  const [given, taken] = await Promise.all([
    db.staffAdvance.findMany({ where: { orgId, undoneAt: null, ...who }, select: { staffPayId: true, amount: true } }),
    db.payslip.findMany({ where: { orgId, undoneAt: null, advanceTaken: { gt: 0 }, ...who }, select: { staffPayId: true, advanceTaken: true } }),
  ]);
  const owed = new Map<string, number>();
  for (const a of given) owed.set(a.staffPayId, cents((owed.get(a.staffPayId) ?? 0) + a.amount));
  for (const p of taken) owed.set(p.staffPayId, cents((owed.get(p.staffPayId) ?? 0) - p.advanceTaken));
  return owed;
}

export async function giveAdvance(
  input: Actor & { currency: string; staffPayId: string; amount: number; method: PaymentMethod; givenAt: Date; note: string | null },
): Promise<{ id: string; name: string }> {
  const { orgId, userId } = input;
  if (!isMoney(input.amount) || input.amount === 0) throw new PayrollError("Enter an amount greater than zero.");
  const expenseNumber = await nextExpenseNumber(orgId);
  return prisma.$transaction(async (tx) => {
    await lockPayroll(tx, orgId);
    const person = await tx.staffPay.findFirst({
      where: { id: input.staffPayId, orgId, stoppedAt: null },
      select: { id: true, name: true, branchId: true, user: { select: { name: true } } },
    });
    if (!person) throw new PayrollError("That person is not on the pay list.");
    const name = staffName(person);
    const expense = await writeExpense(tx, {
      orgId, userId, expenseNumber, branchId: person.branchId, currency: input.currency, category: "SALARIES",
      description: `Salary advance: ${name}`, payee: name, amount: input.amount,
      method: input.method, paidAt: input.givenAt, dueAt: null, notes: input.note,
    });
    const advance = await tx.staffAdvance.create({
      data: { orgId, staffPayId: person.id, amount: input.amount, givenAt: input.givenAt, note: input.note, expenseId: expense.id, createdById: userId },
      select: { id: true },
    });
    return { id: advance.id, name };
  });
}

/** Take back an advance recorded by mistake. Not once pay has taken it off. */
export async function undoAdvance(input: Actor & { advanceId: string; reason: string }): Promise<{ name: string; amount: number }> {
  const { orgId, userId } = input;
  return prisma.$transaction(async (tx) => {
    await lockPayroll(tx, orgId);
    const advance = await tx.staffAdvance.findFirst({
      where: { id: input.advanceId, orgId, undoneAt: null },
      select: { id: true, amount: true, expenseId: true, staffPayId: true, staffPay: { select: { name: true, user: { select: { name: true } } } } },
    });
    if (!advance) throw new PayrollError("That advance was not found.");
    const owed = (await advancesOwed(tx, orgId, [advance.staffPayId])).get(advance.staffPayId) ?? 0;
    if (owed < advance.amount) throw new PayrollError("Some of this advance has already come off their pay. Undo that pay first.");
    await voidExpense(tx, { orgId, userId, expenseId: advance.expenseId, reason: input.reason, bySalaries: true });
    await tx.staffAdvance.updateMany({ where: { id: advance.id, orgId }, data: { undoneAt: new Date(), undoneById: userId } });
    return { name: staffName(advance.staffPay), amount: advance.amount };
  });
}

export type PayLine = {
  staffPayId: string;
  basicPay: number;
  extraPay: number;
  extraNote: string | null;
  advanceTaken: number;
  method: PaymentMethod;
};

/**
 * Record a month's pay for the people given. `expectedTotal` is what the
 * page showed would be handed over: if the figures have moved since, nothing
 * is recorded.
 */
export async function paySalaries(
  input: Actor & { currency: string; month: string; paidAt: Date; lines: PayLine[]; expectedTotal: number },
): Promise<{ people: number; total: number }> {
  const { orgId, userId, month, paidAt, lines, currency } = input;
  if (lines.length === 0) throw new PayrollError("Tick at least one person to pay.");
  if (new Set(lines.map((l) => l.staffPayId)).size !== lines.length) throw new PayrollError("Someone is on the list twice.");
  const taxes = hasUgandaTaxes(currency);

  // Numbers come from their own counter, outside the transaction like every
  // other expense number, so each is taken before it opens.
  const people = await prisma.staffPay.findMany({
    where: { orgId, id: { in: lines.map((l) => l.staffPayId) } },
    select: { branchId: true },
  });
  const numbers: string[] = [];
  const needed = lines.length + (taxes ? 2 * new Set(people.map((p) => p.branchId)).size : 0);
  for (let i = 0; i < needed; i += 1) numbers.push(await nextExpenseNumber(orgId));
  const takeNumber = () => numbers.shift() ?? nextExpenseNumber(orgId);

  return prisma.$transaction(async (tx) => {
    await lockPayroll(tx, orgId);
    const [staff, already, owed] = await Promise.all([
      tx.staffPay.findMany({ where: { orgId, stoppedAt: null, id: { in: lines.map((l) => l.staffPayId) } }, include: { user: { select: { name: true } } } }),
      tx.payslip.findMany({ where: { orgId, month, undoneAt: null, staffPayId: { in: lines.map((l) => l.staffPayId) } }, select: { name: true } }),
      advancesOwed(tx, orgId, lines.map((l) => l.staffPayId)),
    ]);
    if (already.length > 0) throw new PayrollError(`${already.map((p) => p.name).join(", ")} already paid for ${payMonthName(month)}.`);
    const byId = new Map(staff.map((s) => [s.id, s]));

    const worked = lines.map((line) => {
      const person = byId.get(line.staffPayId);
      if (!person) throw new PayrollError("Someone on the list is no longer being paid. Open the page again.");
      const name = staffName(person);
      if (![line.basicPay, line.extraPay, line.advanceTaken].every(isMoney)) throw new PayrollError(`Check the amounts for ${name}.`);
      const pay = calculatePay({ month, ...line, paye: taxes && person.paye, nssf: taxes && person.nssf });
      if (!(pay.gross > 0)) throw new PayrollError(`Enter the pay for ${name}, or untick them.`);
      if (line.advanceTaken > (owed.get(person.id) ?? 0)) throw new PayrollError(`${name} does not owe that much in advances.`);
      if (pay.net < 0) throw new PayrollError(`The advance taken off ${name} is more than their pay.`);
      return { line, person, name, pay };
    });
    const total = cents(worked.reduce((sum, w) => sum + w.pay.net, 0));
    if (total !== cents(input.expectedTotal)) throw new PayrollError("The figures changed since this page was opened. Check them and pay again.");

    const label = payMonthName(month);
    const common = { orgId, userId, currency, category: "SALARIES" as const };
    for (const branchId of new Set(worked.map((w) => w.person.branchId))) {
      const here = worked.filter((w) => w.person.branchId === branchId);
      const owedTo = async (payee: string, what: string, amount: number) =>
        amount > 0
          ? (await writeExpense(tx, {
              ...common, branchId, expenseNumber: await takeNumber(), description: `${what}, ${label}`, payee, amount,
              method: null, paidAt: null, dueAt: payTaxesDueAt(month), createdAt: paidAt,
            })).id
          : null;
      const payeExpenseId = await owedTo("URA", "PAYE", here.reduce((s, w) => s + w.pay.paye, 0));
      const nssfExpenseId = await owedTo("NSSF", "NSSF", here.reduce((s, w) => s + w.pay.nssfEmployee + w.pay.nssfEmployer, 0));

      for (const { line, person, name, pay } of here) {
        const expense = pay.net > 0
          ? await writeExpense(tx, {
              ...common, branchId, expenseNumber: await takeNumber(), description: `Salary, ${label}: ${name}`, payee: name,
              amount: pay.net, method: line.method, paidAt, dueAt: null,
            })
          : null;
        await tx.payslip.create({
          data: {
            orgId, branchId, staffPayId: person.id, month, name, tin: person.tin, nssfNumber: person.nssfNumber,
            basicPay: line.basicPay, extraPay: line.extraPay, extraNote: line.extraPay > 0 ? line.extraNote : null,
            paye: pay.paye, nssfEmployee: pay.nssfEmployee, nssfEmployer: pay.nssfEmployer,
            advanceTaken: line.advanceTaken, netPay: pay.net, method: line.method, paidAt,
            expenseId: expense?.id ?? null,
            payeExpenseId: pay.paye > 0 ? payeExpenseId : null,
            nssfExpenseId: pay.nssfEmployee + pay.nssfEmployer > 0 ? nssfExpenseId : null,
            createdById: userId, activeKey: `${person.id}:${month}`,
          },
        });
      }
    }
    return { people: worked.length, total };
  }, { timeout: 60_000, maxWait: 10_000 });
}

/** Take one person off the PAYE or NSSF owed for a month, which nothing may have been paid on. */
async function lowerOwed(tx: TxClient, actor: Actor, expenseId: string, by: number, reason: string): Promise<void> {
  const { orgId, userId } = actor;
  const e = await tx.expense.findFirst({
    where: { id: expenseId, orgId },
    select: { description: true, amount: true, paidAmount: true, paidAt: true, bookedAt: true, createdAt: true },
  });
  if (!e) throw new PayrollError("The PAYE or NSSF for this pay was not found.");
  if (e.paidAt || e.paidAmount > 0) {
    throw new PayrollError(`${e.description} has been paid, so this pay can't be undone. Correct it in their next pay.`);
  }
  // Closed, or carried into the opening entry of the stock books, which has no
  // entry of its own to take back.
  const books = await loadStockBooks(tx, orgId);
  const carriedOver = !e.bookedAt && books.openedAt !== null && books.from !== null && e.createdAt < books.from;
  if (carriedOver || (await expenseInClosedBooks(tx, orgId, expenseId))) {
    throw new PayrollError(`${e.description} is in closed books, so this pay can't be undone. Correct it in their next pay.`);
  }
  const left = cents(e.amount - by);
  if (left <= 0) {
    await voidExpense(tx, { orgId, userId, expenseId, reason, bySalaries: true });
    return;
  }
  await tx.expense.updateMany({ where: { id: expenseId, orgId }, data: { amount: left } });
  if (e.bookedAt) await bookExpense(tx, { orgId, userId, expenseId, replace: true });
}

/** Undo one person's pay for a month: it comes out of the books and can be paid again. */
export async function undoPayslip(input: Actor & { payslipId: string; reason: string }): Promise<{ name: string; month: string }> {
  const { orgId, userId, reason } = input;
  return prisma.$transaction(async (tx) => {
    await lockPayroll(tx, orgId);
    const slip = await tx.payslip.findFirst({ where: { id: input.payslipId, orgId, undoneAt: null } });
    if (!slip) throw new PayrollError("That payslip was not found.");
    // All of them before anything posts, so a payment of the NSSF at the same
    // moment waits instead of deadlocking.
    const touched = [slip.expenseId, slip.payeExpenseId, slip.nssfExpenseId].filter((id) => id !== null);
    await tx.$queryRaw`SELECT id FROM "Expense" WHERE id = ANY(${touched}::text[]) AND "orgId" = ${orgId} ORDER BY id FOR UPDATE`;
    if (slip.payeExpenseId) await lowerOwed(tx, input, slip.payeExpenseId, slip.paye, reason);
    if (slip.nssfExpenseId) await lowerOwed(tx, input, slip.nssfExpenseId, slip.nssfEmployee + slip.nssfEmployer, reason);
    if (slip.expenseId) await voidExpense(tx, { orgId, userId, expenseId: slip.expenseId, reason, bySalaries: true });
    await tx.payslip.updateMany({
      where: { id: slip.id, orgId },
      data: { undoneAt: new Date(), undoneById: userId, undoReason: reason, activeKey: null },
    });
    return { name: slip.name, month: slip.month };
  }, { timeout: 30_000, maxWait: 10_000 });
}

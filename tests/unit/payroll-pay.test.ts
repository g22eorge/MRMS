import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { recordExpensePayment } from "@/lib/commercial/expense-payments";
import { openStockBooks } from "@/lib/accounting/stock-books";
import { deleteUnpaidExpense, voidExpense } from "@/lib/finance/expense-books";
import { loadExpenseEvents } from "@/lib/finance/expense-events";
import { advancesOwed, giveAdvance, paySalaries, undoAdvance, undoPayslip, type PayLine } from "@/lib/payroll/pay";
import { prisma } from "@/lib/prisma";
import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

/** Paying the team (ADR-017): what is recorded, what is owed, and undoing it. */

const MONTH = "2026-12";
const paidAt = new Date("2026-12-23T09:00:00.000Z");

async function business(slug: string, org: { stockBooksFrom?: Date } = {}) {
  const { id: orgId } = await createOrg(prisma, slug);
  await prisma.organization.update({ where: { id: orgId }, data: { baseCurrency: "UGX", ...org } });
  const { id: userId } = await createUser(prisma, orgId, { role: "ADMIN" });
  const branchId = await mainBranch(prisma, orgId);
  const person = (name: string, monthlyPay: number, taxes = false, onBranch = branchId) =>
    prisma.staffPay.create({ data: { orgId, branchId: onBranch, name, monthlyPay, paye: taxes, nssf: taxes } });
  const pay = (lines: PayLine[], expectedTotal: number, month = MONTH) =>
    paySalaries({ orgId, userId, currency: "UGX", month, paidAt, lines, expectedTotal });
  const advance = (staffPayId: string, amount: number) =>
    giveAdvance({ orgId, userId, currency: "UGX", staffPayId, amount, method: "CASH", givenAt: paidAt, note: null });
  /** What the reports count: cost and cash. */
  const totals = async () => {
    const events = await loadExpenseEvents(orgId, "UGX", {});
    return { cost: events.reduce((s, e) => s + e.cost, 0), cash: events.reduce((s, e) => s + e.cash, 0) };
  };
  /** What the ledger holds, by account code. */
  const ledger = async () => {
    const lines = await prisma.journalLine.findMany({ where: { journalEntry: { orgId } }, select: { debit: true, credit: true, account: { select: { code: true } } } });
    const by: Record<string, number> = {};
    for (const l of lines) by[l.account.code] = (by[l.account.code] ?? 0) + l.debit - l.credit;
    return by;
  };
  return { orgId, userId, branchId, person, pay, advance, totals, ledger };
}

const line = (staffPayId: string, basicPay: number, more: Partial<PayLine> = {}): PayLine =>
  ({ staffPayId, basicPay, extraPay: 0, extraNote: null, advanceTaken: 0, method: "MOBILE_MONEY", ...more });

beforeAll(async () => { await setupTestDb(); });
afterAll(async () => { await teardownTestDb(); });

describe("paying a month", () => {
  test("the pay, tax, NSSF and an advance add up in the reports and the ledger", async () => {
    const b = await business("pay-sum");
    const a = await b.person("Asha", 900_000, true);
    const c = await b.person("Cleaner", 200_000);
    await b.advance(a.id, 50_000);
    // Asha: 1,000,000 less PAYE 188,250, NSSF 50,000 and the advance.
    await b.pay([line(a.id, 900_000, { extraPay: 100_000, extraNote: "Commission", advanceTaken: 50_000 }), line(c.id, 200_000)], 911_750);

    const slip = await prisma.payslip.findFirstOrThrow({ where: { staffPayId: a.id } });
    expect([slip.paye, slip.nssfEmployee, slip.nssfEmployer, slip.netPay, slip.extraNote]).toEqual([188_250, 50_000, 100_000, 711_750, "Commission"]);

    const owed = await prisma.expense.findMany({ where: { orgId: b.orgId, paidAt: null }, orderBy: { payee: "asc" } });
    expect(owed.map((e) => [e.payee, e.amount, e.category, e.dueAt?.toISOString().slice(0, 10)])).toEqual([
      ["NSSF", 150_000, "SALARIES", "2027-01-15"], ["URA", 188_250, "SALARIES", "2027-01-15"],
    ]);
    // Cash basis: the taxes count when they are paid.
    expect(await b.totals()).toEqual({ cost: 961_750, cash: 961_750 });
    for (const e of owed) {
      await prisma.$transaction((tx) => recordExpensePayment(tx, { orgId: b.orgId, userId: b.userId, expenseId: e.id, amount: e.amount, method: "BANK_TRANSFER", paidAt }));
    }
    // Both people's whole pay, and the business's own NSSF.
    expect(await b.totals()).toEqual({ cost: 1_300_000, cash: 1_300_000 });
    expect(await b.ledger()).toEqual({ "5200": 1_300_000, "1010": -50_000, "1020": -911_750, "1030": -338_250 });
    expect((await advancesOwed(prisma, b.orgId)).get(a.id)).toBe(0);
  });

  test("once the stock books have started, the taxes are booked as owed the day pay is recorded", async () => {
    const b = await business("pay-owed", { stockBooksFrom: new Date("2026-12-01T00:00:00Z") });
    const a = await b.person("Asha", 1_000_000, true);
    await b.pay([line(a.id, 1_000_000)], 761_750);
    expect(await b.totals()).toEqual({ cost: 1_100_000, cash: 761_750 });
    expect(await b.ledger()).toEqual({ "5200": 1_100_000, "2000": -338_250, "1020": -761_750 });
    const slip = await prisma.payslip.findFirstOrThrow({ where: { orgId: b.orgId } });
    await undoPayslip({ orgId: b.orgId, userId: b.userId, payslipId: slip.id, reason: "Wrong amount" });
    const after = await b.ledger();
    expect(Object.values(after).every((v) => v === 0)).toBe(true);
    expect(await b.totals()).toEqual({ cost: 0, cash: 0 });
  });

  test("each branch carries its own people's pay and tax", async () => {
    const b = await business("pay-branch");
    const other = await prisma.branch.create({ data: { orgId: b.orgId, name: "Ntinda" } });
    const a = await b.person("Asha", 1_000_000, true);
    const c = await b.person("Ben", 1_000_000, true, other.id);
    await b.pay([line(a.id, 1_000_000), line(c.id, 1_000_000)], 1_523_500);
    const sums = await prisma.expense.groupBy({ by: ["branchId"], where: { orgId: b.orgId }, _sum: { amount: true } });
    expect(sums.map((s) => s._sum.amount)).toEqual([1_100_000, 1_100_000]);
  });

  test("an advance that takes the whole pay leaves a payslip and no payment", async () => {
    const b = await business("pay-zero");
    const a = await b.person("Asha", 100_000);
    await b.advance(a.id, 150_000);
    await b.pay([line(a.id, 100_000, { advanceTaken: 100_000 })], 0);
    const slip = await prisma.payslip.findFirstOrThrow({ where: { orgId: b.orgId } });
    expect([slip.netPay, slip.expenseId]).toEqual([0, null]);
    expect((await advancesOwed(prisma, b.orgId)).get(a.id)).toBe(50_000);
  });
});

describe("what is refused", () => {
  test("paying someone twice, even at the same moment", async () => {
    const b = await business("pay-twice");
    const a = await b.person("Asha", 300_000);
    const both = await Promise.allSettled([b.pay([line(a.id, 300_000)], 300_000), b.pay([line(a.id, 300_000)], 300_000)]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await prisma.expense.count({ where: { orgId: b.orgId } })).toBe(1);
  });

  test("taking back more than is owed, more than the pay, or a figure the page did not show", async () => {
    const b = await business("pay-over");
    const a = await b.person("Asha", 100_000);
    await b.advance(a.id, 200_000);
    await expect(b.pay([line(a.id, 300_000, { advanceTaken: 250_000 })], 50_000)).rejects.toThrow("does not owe that much");
    await expect(b.pay([line(a.id, 100_000, { advanceTaken: 150_000 })], -50_000)).rejects.toThrow("more than their pay");
    await expect(b.pay([line(a.id, 100_000)], 90_000)).rejects.toThrow("figures changed");
    await expect(b.pay([line(a.id, -5)], -5)).rejects.toThrow("Check the amounts");
    await expect(b.pay([], 0)).rejects.toThrow("at least one person");
    expect(await prisma.payslip.count({ where: { orgId: b.orgId } })).toBe(0);
  });

  test("another business's person", async () => {
    const [b, other] = [await business("pay-a"), await business("pay-b")];
    const theirs = await other.person("Theirs", 100_000);
    await expect(b.pay([line(theirs.id, 100_000)], 100_000)).rejects.toThrow("no longer being paid");
    await expect(b.advance(theirs.id, 10_000)).rejects.toThrow("not on the pay list");
  });

  test("changing one of its expenses from Expenses", async () => {
    const b = await business("pay-guard");
    const a = await b.person("Asha", 1_000_000, true);
    await b.advance(a.id, 10_000);
    await b.pay([line(a.id, 1_000_000)], 761_750);
    const made = await prisma.expense.findMany({ where: { orgId: b.orgId }, select: { id: true } });
    expect(made).toHaveLength(4);
    for (const { id: expenseId } of made) {
      const by = { orgId: b.orgId, userId: b.userId, expenseId };
      await expect(prisma.$transaction((tx) => voidExpense(tx, { ...by, reason: "x" }))).rejects.toThrow("made by Salaries");
      await expect(prisma.$transaction((tx) => deleteUnpaidExpense(tx, by))).rejects.toThrow("made by Salaries");
    }
  });
});

describe("undoing", () => {
  test("one person's pay comes off the shared PAYE and NSSF, and they can be paid again", async () => {
    const b = await business("undo-one");
    const a = await b.person("Asha", 1_000_000, true);
    const c = await b.person("Ben", 500_000, true);
    await b.pay([line(a.id, 1_000_000), line(c.id, 500_000)], 761_750 + 436_750);
    const slip = await prisma.payslip.findFirstOrThrow({ where: { staffPayId: a.id } });
    await undoPayslip({ orgId: b.orgId, userId: b.userId, payslipId: slip.id, reason: "Wrong amount" });
    const owed = await prisma.expense.findMany({ where: { orgId: b.orgId, paidAt: null, voidedAt: null }, orderBy: { payee: "asc" } });
    expect(owed.map((e) => e.amount)).toEqual([75_000, 38_250]);
    await b.pay([line(a.id, 1_000_000)], 761_750);
    expect(await prisma.payslip.count({ where: { orgId: b.orgId, undoneAt: null } })).toBe(2);
    expect(await prisma.payslip.count({ where: { orgId: b.orgId } })).toBe(3);
  });

  test("not once the PAYE has been paid, and then nothing changes", async () => {
    const b = await business("undo-late");
    const a = await b.person("Asha", 1_000_000, true);
    await b.pay([line(a.id, 1_000_000)], 761_750);
    const paye = await prisma.expense.findFirstOrThrow({ where: { orgId: b.orgId, payee: "URA" } });
    await prisma.$transaction((tx) => recordExpensePayment(tx, { orgId: b.orgId, userId: b.userId, expenseId: paye.id, amount: 1_000, method: "CASH", paidAt }));
    const slip = await prisma.payslip.findFirstOrThrow({ where: { orgId: b.orgId } });
    await expect(undoPayslip({ orgId: b.orgId, userId: b.userId, payslipId: slip.id, reason: "x" })).rejects.toThrow("has been paid");
    expect(await prisma.expense.count({ where: { orgId: b.orgId, voidedAt: { not: null } } })).toBe(0);
  });

  test("not once the PAYE was carried into the stock books, or its month is closed", async () => {
    const carried = await business("undo-carried", { stockBooksFrom: new Date("2027-01-01T00:00:00Z") });
    const a = await carried.person("Asha", 1_000_000, true);
    await carried.pay([line(a.id, 1_000_000)], 761_750);
    await prisma.$transaction((tx) => openStockBooks(tx, { orgId: carried.orgId, userId: carried.userId, now: new Date("2027-01-02T09:00:00Z") }));
    expect((await carried.ledger())["2000"]).toBe(-338_250);

    const closed = await business("undo-closed", { stockBooksFrom: new Date("2026-12-01T00:00:00Z") });
    const c = await closed.person("Ben", 1_000_000, true);
    await closed.pay([line(c.id, 1_000_000)], 761_750);
    await prisma.organization.update({ where: { id: closed.orgId }, data: { booksLockedThrough: new Date("2026-12-31T20:59:59Z") } });

    for (const b of [carried, closed]) {
      const before = await b.ledger();
      const slip = await prisma.payslip.findFirstOrThrow({ where: { orgId: b.orgId } });
      await expect(undoPayslip({ orgId: b.orgId, userId: b.userId, payslipId: slip.id, reason: "x" })).rejects.toThrow("closed books");
      expect(await b.ledger()).toEqual(before);
    }
  });

  test("an advance goes only while none of it has come off their pay", async () => {
    const b = await business("undo-advance");
    const a = await b.person("Asha", 300_000);
    const { id: advanceId } = await b.advance(a.id, 80_000);
    const by = { orgId: b.orgId, userId: b.userId, advanceId, reason: "Never given" };
    await b.pay([line(a.id, 300_000, { advanceTaken: 80_000 })], 220_000);
    await expect(undoAdvance(by)).rejects.toThrow("Undo that pay first");
    const slip = await prisma.payslip.findFirstOrThrow({ where: { orgId: b.orgId } });
    await undoPayslip({ orgId: b.orgId, userId: b.userId, payslipId: slip.id, reason: "x" });
    expect((await advancesOwed(prisma, b.orgId)).get(a.id)).toBe(80_000);
    await undoAdvance(by);
    expect(await b.totals()).toEqual({ cost: 0, cash: 0 });
    // The till has its money back.
    const till = await prisma.bankAccount.findFirstOrThrow({ where: { orgId: b.orgId, ledgerCode: "1010" } });
    expect(till.currentBalance).toBe(0);
  });
});

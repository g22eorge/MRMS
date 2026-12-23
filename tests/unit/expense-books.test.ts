/**
 * Expenses in the books (owner, 2026-12-23): VAT claimed back, 6% withheld
 * for URA, booked as owed once the stock books start, a category change that
 * follows into the ledger, and void instead of delete.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { openingTargets } from "@/lib/accounting/stock-books";
import { recordExpensePayment } from "@/lib/commercial/expense-payments";
import {
  deleteUnpaidExpense,
  moveExpenseCategory,
  paymentShares,
  voidExpense,
  withholdingFor,
} from "@/lib/finance/expense-books";
import { loadExpenseEvents } from "@/lib/finance/expense-events";
import { recordExpense, type RecordExpenseInput } from "@/lib/finance/record-expense";
import { loadVatFigures } from "@/lib/finance/vat";
import { createOrg, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;

beforeAll(async () => {
  db = await setupTestDb();
});
afterAll(teardownTestDb);

async function business(slug: string, books: { from: Date | null; opened: boolean }) {
  const org = await createOrg(db, slug);
  await db.organization.update({
    where: { id: org.id },
    data: { stockBooksFrom: books.from, stockBooksOpenedAt: books.opened ? new Date() : null },
  });
  const user = await createUser(db, org.id, { role: "ADMIN" });
  return { orgId: org.id, userId: user.id };
}
type Biz = Awaited<ReturnType<typeof business>>;

let n = 0;
async function expense(b: Biz, input: Partial<RecordExpenseInput> & { amount: number }) {
  const result = await recordExpense({
    orgId: b.orgId,
    baseCurrency: "UGX",
    actor: { id: b.userId, role: "ADMIN", branchId: null },
    description: `Test expense ${n++}`,
    currency: "UGX",
    exchangeRateToBase: null,
    category: "RENT",
    method: null,
    supplierId: null,
    reference: null,
    notes: null,
    paidAt: null,
    dueAt: null,
    manualNumber: null,
    duplicateWindowMs: 0,
    ...input,
  });
  if (!result.ok) throw new Error(result.error);
  return result.id;
}

/** Net debit by account code over the entries whose reference starts with `prefix`. */
async function net(orgId: string, prefix: string): Promise<Record<string, number>> {
  const lines = await db.journalLine.findMany({
    where: { journalEntry: { orgId, reference: { startsWith: prefix } } },
    select: { debit: true, credit: true, account: { select: { code: true } } },
  });
  const out: Record<string, number> = {};
  for (const l of lines) out[l.account.code] = Math.round(((out[l.account.code] ?? 0) + l.debit - l.credit) * 100) / 100;
  for (const k of Object.keys(out)) if (Math.abs(out[k]) < 0.005) delete out[k];
  return out;
}

const pay = (b: Biz, expenseId: string, amount: number, paidAt = new Date()) =>
  db.$transaction((tx) => recordExpensePayment(tx, { orgId: b.orgId, userId: b.userId, expenseId, amount, method: "CASH", paidAt }));

const sum = (rows: { cost: number; tax: number; cash: number }[], key: "cost" | "tax" | "cash") =>
  Math.round(rows.reduce((s, r) => s + r[key], 0) * 100) / 100;

describe("VAT and tax withheld", () => {
  test("6% is withheld on the amount before VAT", () => {
    expect(withholdingFor(1180, 180)).toBe(60);
    expect(withholdingFor(500, 0)).toBe(30);
  });

  test("payments carry shares that add up to exactly the totals", () => {
    const e = { amount: 1000, taxAmount: 152.54, withholdingAmount: 50.85 };
    const parts = [333, 333, 334];
    let settled = 0;
    let tax = 0;
    let withheld = 0;
    for (const p of parts) {
      const s = paymentShares(e, settled, p);
      tax += s.tax;
      withheld += s.withheld;
      settled += p;
    }
    expect(Math.round(tax * 100) / 100).toBe(152.54);
    expect(Math.round(withheld * 100) / 100).toBe(50.85);
  });
});

describe("before the stock books start: cash basis", () => {
  let b: Biz;
  beforeAll(async () => {
    b = await business("exp-cash", { from: null, opened: false });
  });

  test("paid on record: the cost less VAT, VAT to claim, cash less what is withheld", async () => {
    const id = await expense(b, { amount: 1180, taxAmount: 180, withhold: true, method: "CASH", paidAt: new Date() });
    expect(await net(b.orgId, `expense:${id}`)).toEqual({ "5300": 1000, "2100": 180, "1010": -1120, "2210": -60 });
  });

  test("a paid expense says how it was paid", async () => {
    await expect(expense(b, { amount: 100, paidAt: new Date() })).rejects.toThrow("Say how it was paid.");
  });

  test("the VAT must be less than the amount", async () => {
    await expect(expense(b, { amount: 100, taxAmount: 100 })).rejects.toThrow("The VAT must be less than the amount.");
  });

  test("part payments post their shares; profit, cash and the VAT return agree with the ledger", async () => {
    const at = new Date("2026-11-10T09:00:00Z");
    const id = await expense(b, { amount: 1180, taxAmount: 180, withhold: true, category: "UTILITIES" });
    expect(await net(b.orgId, `expense-owed:${id}`)).toEqual({});
    const first = await pay(b, id, 590, at);
    const second = await pay(b, id, 590, new Date(at.getTime() + 3600_000));
    expect(second.isPaid).toBe(true);
    expect(await net(b.orgId, `expensepay:${first.paymentId}`)).toEqual({ "5400": 500, "2100": 90, "1010": -560, "2210": -30 });
    const window = { start: new Date("2026-11-01T00:00:00Z"), end: new Date("2026-11-30T23:59:59Z") };
    const events = (await loadExpenseEvents(b.orgId, "UGX", window)).filter((e) => e.expenseId === id);
    expect(sum(events, "cost")).toBe(1000);
    expect(sum(events, "tax")).toBe(180);
    expect(sum(events, "cash")).toBe(1120);
    const vat = await loadVatFigures({ orgId: b.orgId, baseCurrency: "UGX", from: window.start, to: window.end });
    expect(vat.purchases.vat).toBe(180);
  });

  test("a category change moves what was posted to the new account", async () => {
    const id = await expense(b, { amount: 500, method: "CASH", paidAt: new Date(), category: "RENT" });
    await db.expense.update({ where: { id }, data: { category: "UTILITIES" } });
    await db.$transaction((tx) => moveExpenseCategory(tx, { orgId: b.orgId, userId: b.userId, expenseId: id, from: "RENT", to: "UTILITIES" }));
    await db.expense.update({ where: { id }, data: { category: "TRAVEL" } });
    await db.$transaction((tx) => moveExpenseCategory(tx, { orgId: b.orgId, userId: b.userId, expenseId: id, from: "UTILITIES", to: "TRAVEL" }));
    expect(await net(b.orgId, `expense:${id}`)).toEqual({ "6200": 500, "1010": -500 });
  });
});

describe("once the stock books have started: owed when recorded", () => {
  let b: Biz;
  beforeAll(async () => {
    b = await business("exp-on", { from: new Date("2026-01-01T00:00:00+03:00"), opened: true });
  });

  test("recorded unpaid, it is the expense and money owed; paying clears what is owed", async () => {
    const id = await expense(b, { amount: 1180, taxAmount: 180, withhold: true });
    expect(await net(b.orgId, `expense-owed:${id}`)).toEqual({ "5300": 1000, "2100": 180, "2000": -1180 });
    const booked = await db.expense.findUniqueOrThrow({ where: { id }, select: { bookedAt: true } });
    expect(booked.bookedAt).not.toBeNull();
    const { paymentId } = await pay(b, id, 1180);
    expect(await net(b.orgId, `expensepay:${paymentId}`)).toEqual({ "2000": 1180, "1010": -1120, "2210": -60 });
    const events = (await loadExpenseEvents(b.orgId, "UGX", { start: new Date(Date.now() - 86_400_000) })).filter((e) => e.expenseId === id);
    expect(sum(events, "cost")).toBe(1000);
    expect(sum(events, "cash")).toBe(1120);
  });

  test("recorded as paid, it is booked and cleared at once", async () => {
    const id = await expense(b, { amount: 300, method: "MOBILE_MONEY", paidAt: new Date() });
    expect(await net(b.orgId, `expense-owed:${id}`)).toEqual({ "5300": 300, "2000": -300 });
    expect(await net(b.orgId, `expense:${id}`)).toEqual({ "2000": 300, "1020": -300 });
  });
});

describe("void instead of delete", () => {
  test("a void takes every entry back on its own date and counts nothing", async () => {
    const b = await business("exp-void", { from: null, opened: false });
    const id = await expense(b, { amount: 400, method: "CASH", paidAt: new Date() });
    await db.$transaction((tx) => voidExpense(tx, { orgId: b.orgId, userId: b.userId, expenseId: id, reason: "Entered twice" }));
    expect(await net(b.orgId, `expense:${id}`)).toEqual({});
    const row = await db.expense.findUniqueOrThrow({ where: { id }, select: { voidedAt: true, voidReason: true } });
    expect(row.voidReason).toBe("Entered twice");
    const events = (await loadExpenseEvents(b.orgId, "UGX", {})).filter((e) => e.expenseId === id);
    expect(events).toEqual([]);
    await expect(pay(b, id, 1)).rejects.toThrow("is void");
  });

  test("in closed books it stays there and is taken back on the first open day", async () => {
    const b = await business("exp-void-closed", { from: null, opened: false });
    const paidAt = new Date("2026-10-15T09:00:00Z");
    const id = await expense(b, { amount: 700, method: "CASH", paidAt });
    const lock = new Date("2026-10-31T20:59:59.999Z");
    await db.organization.update({ where: { id: b.orgId }, data: { booksLockedThrough: lock } });
    await db.$transaction((tx) => voidExpense(tx, { orgId: b.orgId, userId: b.userId, expenseId: id, reason: "Wrong" }));
    const reversal = await db.journalEntry.findFirstOrThrow({ where: { orgId: b.orgId, reference: `expense:${id}:reversal` }, select: { date: true } });
    expect(reversal.date.getTime()).toBe(lock.getTime() + 1);
    const october = (await loadExpenseEvents(b.orgId, "UGX", { start: new Date("2026-10-01T00:00:00Z"), end: lock })).filter((e) => e.expenseId === id);
    expect(sum(october, "cost")).toBe(700);
    const november = (await loadExpenseEvents(b.orgId, "UGX", { start: new Date(lock.getTime() + 1), end: new Date("2026-11-30T20:59:59Z") })).filter((e) => e.expenseId === id);
    expect(sum(november, "cost")).toBe(-700);
  });

  test("only an unpaid expense is deleted; a booked one has its entry taken back", async () => {
    const b = await business("exp-delete", { from: new Date("2026-01-01T00:00:00+03:00"), opened: true });
    const id = await expense(b, { amount: 250 });
    await db.$transaction((tx) => deleteUnpaidExpense(tx, { orgId: b.orgId, userId: b.userId, expenseId: id }));
    expect(await net(b.orgId, `expense-owed:${id}`)).toEqual({});
    expect(await db.expense.count({ where: { id } })).toBe(0);
    const paid = await expense(b, { amount: 250, method: "CASH", paidAt: new Date() });
    await expect(db.$transaction((tx) => deleteUnpaidExpense(tx, { orgId: b.orgId, userId: b.userId, expenseId: paid }))).rejects.toThrow("void it instead");
  });
});

describe("the stock books' opening entry", () => {
  test("counts what was still owed on expenses at the start", async () => {
    const from = new Date(Date.now() + 86_400_000);
    const b = await business("exp-opening", { from, opened: false });
    const id = await expense(b, { amount: 1000 });
    await pay(b, id, 400);
    await expense(b, { amount: 90, method: "CASH", paidAt: new Date() });
    const voided = await expense(b, { amount: 5000 });
    await db.$transaction((tx) => voidExpense(tx, { orgId: b.orgId, userId: b.userId, expenseId: voided, reason: "No" }));
    const targets = await db.$transaction((tx) => openingTargets(tx, b.orgId, from, "UGX"));
    expect(targets.owed).toBe(600);
  });
});

describe("closed books", () => {
  test("an expense paid on a closed day is refused with the reason, not an error page", async () => {
    const b = await business("exp-closed", { from: null, opened: false });
    await db.organization.update({ where: { id: b.orgId }, data: { booksLockedThrough: new Date("2026-10-31T20:59:59.999Z") } });
    const result = await recordExpense({
      orgId: b.orgId, baseCurrency: "UGX", actor: { id: b.userId, role: "ADMIN", branchId: null },
      description: "Late receipt", amount: 100, currency: "UGX", exchangeRateToBase: null, category: "OTHER",
      method: "CASH", supplierId: null, reference: null, notes: null, paidAt: new Date("2026-10-10T09:00:00Z"),
      dueAt: null, manualNumber: null,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("The books are closed");
  });
});

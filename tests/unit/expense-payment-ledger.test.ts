/**
 * Paying an expense writes its ledger entry in the same transaction, from
 * whichever screen records it (issue #22).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, expect, test } from "bun:test";

import { postMissingExpensePaymentEntries, recordExpensePayment } from "@/lib/commercial/expense-payments";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let seq = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "exp-ledger")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

const newExpense = async (amount: number, extra: Record<string, unknown> = {}) =>
  db.expense.create({
    data: { orgId, branchId: await mainBranch(db, orgId), expenseNumber: `EXP-T-${Date.now()}-${seq++}`, description: "Rent", amount, currency: "UGX", category: "RENT", createdById: userId, ...extra } as never,
  });
const pay = (expenseId: string, amount: number, method = "CASH") =>
  db.$transaction((tx) => recordExpensePayment(tx, { orgId, userId, expenseId, amount, method, paidAt: new Date("2026-06-05T09:00:00Z") }));
const entryFor = (paymentId: string) =>
  db.journalEntry.findFirst({ where: { orgId, reference: `expensepay:${paymentId}` }, select: { totalAmount: true, date: true, status: true, lines: { select: { debit: true, credit: true } } } });

test("a payment and its ledger entry are written together", async () => {
  const expense = await newExpense(1000);
  const part = await pay(expense.id, 400);
  expect(part.isPaid).toBe(false);
  const entry = await entryFor(part.paymentId);
  expect(entry?.status).toBe("POSTED");
  expect(entry?.totalAmount).toBe(400);
  expect(entry?.date.toISOString()).toBe("2026-06-05T09:00:00.000Z");
  expect(entry?.lines.reduce((s, l) => s + l.debit, 0)).toBe(400);
  expect(entry?.lines.reduce((s, l) => s + l.credit, 0)).toBe(400);

  const rest = await pay(expense.id, 600, "MOBILE_MONEY");
  expect(rest.isPaid).toBe(true);
  expect((await entryFor(rest.paymentId))?.totalAmount).toBe(600);
});

test("an expense in another currency posts in base currency at its rate", async () => {
  const expense = await newExpense(100, { currency: "USD", exchangeRateToBase: 3700 });
  const paid = await pay(expense.id, 100);
  expect((await entryFor(paid.paymentId))?.totalAmount).toBe(370000);
});

test("a refused payment leaves no payment and no entry", async () => {
  const expense = await newExpense(500);
  const before = await db.journalEntry.count({ where: { orgId } });
  await expect(pay(expense.id, 501)).rejects.toThrow(/more than/);
  expect(await db.expensePayment.count({ where: { expenseId: expense.id } })).toBe(0);
  expect(await db.journalEntry.count({ where: { orgId } })).toBe(before);
});

test("of two payments that together overpay, one is refused", async () => {
  const expense = await newExpense(1000);
  const results = await Promise.allSettled([pay(expense.id, 700), pay(expense.id, 700, "MOBILE_MONEY")]);
  expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  const row = await db.expense.findUniqueOrThrow({ where: { id: expense.id }, select: { paidAmount: true } });
  expect(row.paidAmount).toBe(700);
});

test("a payment recorded without an entry gets one from the heal, once", async () => {
  const expense = await newExpense(300);
  const orphan = await db.expensePayment.create({
    data: { orgId, branchId: await mainBranch(db, orgId), expenseId: expense.id, currency: "UGX", amount: 300, method: "CASH", paidAt: new Date("2026-02-11T10:00:00Z"), createdById: userId } as never,
  });
  expect(await entryFor(orphan.id)).toBeNull();

  expect((await postMissingExpensePaymentEntries(db, { dryRun: true })).posted).toBe(0);
  expect(await entryFor(orphan.id)).toBeNull();

  const healed = await postMissingExpensePaymentEntries(db);
  expect(healed.posted).toBeGreaterThanOrEqual(1);
  const entry = await entryFor(orphan.id);
  expect(entry?.totalAmount).toBe(300);
  expect(entry?.date.toISOString()).toBe("2026-02-11T10:00:00.000Z");

  await postMissingExpensePaymentEntries(db);
  expect(await db.journalEntry.count({ where: { orgId, reference: `expensepay:${orphan.id}` } })).toBe(1);
});

test("only the expense-payments module creates ExpensePayment rows", () => {
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name === "node_modules" || name.startsWith(".")) continue;
        walk(path);
      } else if (/\.(ts|tsx)$/.test(name) && !path.endsWith("lib/commercial/expense-payments.ts")) {
        if (/expensePayment\.(create|createMany|upsert)\(/.test(readFileSync(path, "utf8"))) offenders.push(path);
      }
    }
  };
  for (const root of ["app", "lib", "components"]) walk(root);
  expect(offenders).toEqual([]);
});

const debitCode = async (paymentId: string) => {
  const entry = await db.journalEntry.findFirst({
    where: { orgId, reference: `expensepay:${paymentId}` },
    select: { lines: { where: { debit: { gt: 0 } }, select: { account: { select: { code: true, name: true, type: true } } } } },
  });
  return entry?.lines[0]?.account;
};

test("each category posts to its own expense account, created on first use", async () => {
  expect(await db.chartOfAccount.findFirst({ where: { orgId, code: "6200" } })).toBeNull();
  const travel = await newExpense(250, { category: "TRAVEL", description: "Boda to supplier" });
  const paid = await pay(travel.id, 250);
  expect(await debitCode(paid.paymentId)).toEqual({ code: "6200", name: "Travel & Transport", type: "EXPENSE" });

  const again = await newExpense(100, { category: "TRAVEL" });
  await pay(again.id, 100);
  expect(await db.chartOfAccount.count({ where: { orgId, code: "6200" } })).toBe(1);

  const rent = await newExpense(900);
  expect((await debitCode((await pay(rent.id, 900)).paymentId))?.code).toBe("5300");
});

test("OTHER stays on Operating Expenses", async () => {
  const other = await newExpense(120, { category: "OTHER" });
  expect((await debitCode((await pay(other.id, 120)).paymentId))?.code).toBe("6000");
});

test("a category whose code the org uses for something else falls back to 6000", async () => {
  const other = (await createOrg(db, "exp-ledger-clash")).id;
  const otherUser = (await createUser(db, other, { role: "ADMIN" })).id;
  await db.chartOfAccount.create({ data: { orgId: other, code: "6400", name: "Vehicle", type: "ASSET", isActive: true } as never });
  const expense = await db.expense.create({
    data: { orgId: other, branchId: await mainBranch(db, other), expenseNumber: `EXP-C-${Date.now()}`, description: "Fix door", amount: 50, currency: "UGX", category: "MAINTENANCE", createdById: otherUser } as never,
  });
  const paid = await db.$transaction((tx) => recordExpensePayment(tx, { orgId: other, userId: otherUser, expenseId: expense.id, amount: 50, method: "CASH", paidAt: new Date("2026-06-05T09:00:00Z") }));
  const entry = await db.journalEntry.findFirst({
    where: { orgId: other, reference: `expensepay:${paid.paymentId}` },
    select: { lines: { where: { debit: { gt: 0 } }, select: { account: { select: { code: true } } } } },
  });
  expect(entry?.lines[0]?.account.code).toBe("6000");
});

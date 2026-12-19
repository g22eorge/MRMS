/**
 * An expense recorded through Claude is recorded the way Finance > Expenses
 * records one: numbered, and posted to the ledger when it was paid.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { TOOLS } from "@/lib/claude-connector/tools";
import { recordExpense } from "@/lib/finance/record-expense";

import { createOrg, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "record-expense")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

const base = {
  baseCurrency: "UGX",
  currency: "UGX",
  exchangeRateToBase: null,
  supplierId: null,
  reference: null,
  notes: null,
  dueAt: null,
  manualNumber: null,
} as const;

test("a paid expense is numbered and posted against its channel", async () => {
  const result = await recordExpense({
    ...base,
    orgId,
    actor: { id: userId, role: "ADMIN" },
    description: "Fuel for the delivery run",
    amount: 45_000,
    category: "TRAVEL",
    method: "MOBILE_MONEY",
    paidAt: new Date("2026-12-18"),
  });
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.expenseNumber).toBeTruthy();
  const expense = await db.expense.findUniqueOrThrow({ where: { id: result.id } });
  expect(Number(expense.paidAmount)).toBe(45_000);
  expect(expense.method).toBe("MOBILE_MONEY");
  const entry = await db.journalEntry.findFirst({ where: { orgId, reference: `expense:${result.id}` }, select: { totalAmount: true } });
  expect(Number(entry?.totalAmount)).toBe(45_000);
});

test("an owed expense posts nothing yet, and a repeat is refused", async () => {
  const owed = { ...base, orgId, actor: { id: userId, role: "ADMIN" }, description: "Umeme bill", amount: 80_000, category: "UTILITIES" as const, method: null, paidAt: null };
  const first = await recordExpense(owed);
  expect(first.ok).toBe(true);
  if (!first.ok) return;
  expect(await db.journalEntry.count({ where: { orgId, reference: `expense:${first.id}` } })).toBe(0);
  const again = await recordExpense(owed);
  expect(again).toMatchObject({ ok: false, duplicate: true });
});

test("record_expense on the connector writes the same expense, marked as through Claude", async () => {
  const tool = TOOLS.find((t) => t.name === "record_expense")!;
  const out = (await tool.run(
    { description: "Printer paper", amount: 32_000, category: "SUPPLIES", paid_from: "cash", paid_on: "2026-12-17", reference: "RCPT-88" },
    { orgId, db, now: new Date("2026-12-19T09:00:00Z") },
  )) as { expenseNumber: string; paidFrom: string };
  expect(out.paidFrom).toBe("CASH");
  const saved = await db.expense.findFirstOrThrow({ where: { orgId, expenseNumber: out.expenseNumber } });
  expect(saved.notes).toContain("Recorded through Claude.");
  expect(saved.reference).toBe("RCPT-88");
  expect(saved.createdById).toBe(userId);
});

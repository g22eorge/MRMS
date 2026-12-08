/**
 * The daily till count (owner 2026-12-08, review finding 39): opening cash,
 * plus cash taken, less cash paid out, against what was counted.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { countTill, openTill, setTillAside, startTill } from "@/lib/pos/till-count";
import { prisma } from "@/lib/prisma";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let branchId = "";
let otherBranch = "";
const tag = Math.random().toString(36).slice(2, 8);

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `till-${tag}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = await mainBranch(db, orgId);
  otherBranch = (await db.branch.create({ data: { orgId, name: "Gayaza" } as never })).id;
});
afterAll(teardownTestDb);

test("what should be in the till, and the difference kept with the count", async () => {
  const opened = await startTill(prisma, { orgId, branchId, userId, openingCash: 50_000 });
  expect(opened.ok).toBe(true);
  expect((await startTill(prisma, { orgId, branchId, userId, openingCash: 1 })).ok).toBe(false);
  const shift = await openTill(prisma, orgId, branchId);
  if (!shift) throw new Error("not open");
  const at = new Date(shift.openedAt.getTime() + 1_000);

  const pay = (amount: number, extra: Record<string, unknown> = {}) =>
    db.payment.create({ data: { orgId, branchId, amount, currency: "UGX", method: "CASH", receivedAt: at, ...extra } as never });
  await pay(30_000);
  await pay(20_000, { method: "MOBILE_MONEY" }); // not cash
  await pay(15_000, { branchId: otherBranch }); // another branch
  await pay(9_000, { currency: "USD" }); // another currency
  await db.refund.create({ data: { orgId, branchId, refundNumber: `R-${tag}`, amount: 5_000, currency: "UGX", method: "CASH", refundedAt: at, createdById: userId } as never });
  const expense = await db.expense.create({ data: { orgId, branchId, expenseNumber: `E-${tag}`, description: "Tea", amount: 2_000, category: "OTHER", createdById: userId } as never });
  await db.expensePayment.create({ data: { orgId, branchId, expenseId: expense.id, amount: 2_000, currency: "UGX", method: "CASH", paidAt: at, createdById: userId } as never });

  // 50,000 + 30,000 - 5,000 - 2,000 = 73,000; counted 72,500 is 500 short.
  const counted = await countTill(prisma, { orgId, branchId, userId, baseCurrency: "UGX", counted: 72_500, notes: null, now: new Date(at.getTime() + 1_000) });
  expect(counted).toMatchObject({ ok: true, difference: -500 });
  const kept = await db.cashierShift.findUniqueOrThrow({ where: { id: shift.id } });
  expect(kept).toMatchObject({ status: "COUNTED", expectedCash: 73_000, closingCash: 72_500, closedById: userId });

  expect((await countTill(prisma, { orgId, branchId, userId, baseCurrency: "UGX", counted: 1, notes: null })).ok).toBe(false);
});

test("a till left open is set aside without a count", async () => {
  await startTill(prisma, { orgId, branchId: otherBranch, userId, openingCash: 0 });
  expect((await setTillAside(prisma, { orgId, branchId: otherBranch, userId })).ok).toBe(true);
  expect(await openTill(prisma, orgId, otherBranch)).toBeNull();
});

test("cash paid out for technicians and expenses recorded as paid leaves the till too (finding 47)", async () => {
  // A branch of its own, so the first test's records do not count here.
  const store = (await db.branch.create({ data: { orgId, name: `Store-${tag}` } as never })).id;
  await startTill(prisma, { orgId, branchId: store, userId, openingCash: 100_000 });
  const shift = await openTill(prisma, orgId, store);
  if (!shift) throw new Error("not open");
  const at = new Date(shift.openedAt.getTime() + 1_000);

  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("no job");
  await db.job.update({ where: { id: job.id }, data: { branchId: store } });
  await db.technicianPayout.create({ data: { orgId, jobId: job.id, amount: 20_000, method: "CASH", paidAt: at } as never });
  await db.technicianPayout.create({ data: { orgId, jobId: job.id, amount: 7_000, method: "MOBILE_MONEY", paidAt: at } as never }); // not cash
  // Recorded as paid when entered: no payment rows.
  await db.expense.create({ data: { orgId, branchId: store, expenseNumber: `E2-${tag}`, description: "Fuel", amount: 3_000, paidAmount: 3_000, method: "CASH", paidAt: at, category: "OTHER", createdById: userId } as never });

  // 100,000 - 20,000 - 3,000 = 77,000.
  const counted = await countTill(prisma, { orgId, branchId: store, userId, baseCurrency: "UGX", counted: 77_000, notes: null, now: new Date(at.getTime() + 1_000) });
  expect(counted).toMatchObject({ ok: true, difference: 0, expected: 77_000 });
});

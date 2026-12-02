/**
 * ADR-006 decision 3: a technician is paid only by recording a payout. The
 * TechnicianPayout records are the proof, and Job.externalPaid is true only
 * once they cover the technician cost. lib/commercial/technician-payouts.ts
 * is the one writer of that flag.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { payRemainingTechnicianCost, recordTechnicianPayout } from "@/lib/commercial/technician-payouts";
import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `tech-pay-${Math.random().toString(36).slice(2, 8)}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function jobCosting(cost: number) {
  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("could not create a test job");
  await db.job.update({ where: { id: job.id }, data: { externalTechFee: cost } });
  return job.id;
}

async function flag(jobId: string) {
  return db.job.findUniqueOrThrow({ where: { id: jobId }, select: { externalPaid: true, externalPaidAt: true, externalPaidById: true } });
}

test("a payout below the cost is recorded, and the technician is not yet paid", async () => {
  const jobId = await jobCosting(100_000);
  const result = await db.$transaction((tx) =>
    recordTechnicianPayout(tx, { orgId, jobId, amount: 40_000, method: "CASH", actorUserId: userId }),
  );

  expect(result).toMatchObject({ ok: true, paidTotal: 40_000, technicianCost: 100_000, settled: false });
  expect(await db.technicianPayout.count({ where: { jobId } })).toBe(1);
  expect((await flag(jobId)).externalPaid).toBe(false);
});

test("payouts that cover the cost mark the technician paid", async () => {
  const jobId = await jobCosting(100_000);
  await db.$transaction((tx) => recordTechnicianPayout(tx, { orgId, jobId, amount: 60_000, method: "CASH", actorUserId: userId }));
  const result = await db.$transaction((tx) =>
    recordTechnicianPayout(tx, { orgId, jobId, amount: 40_000, method: "MOBILE_MONEY", actorUserId: userId }),
  );

  expect(result).toMatchObject({ ok: true, paidTotal: 100_000, settled: true });
  expect(await flag(jobId)).toMatchObject({ externalPaid: true, externalPaidById: userId });
});

test("recording a payout posts it to the ledger", async () => {
  const jobId = await jobCosting(50_000);
  const result = await db.$transaction((tx) =>
    recordTechnicianPayout(tx, { orgId, jobId, amount: 50_000, method: "CASH", actorUserId: userId }),
  );
  if (!result.ok) throw new Error(result.error);
  const entries = await db.journalEntry.count({ where: { orgId, reference: `techpay:${result.payoutId}` } });
  expect(entries).toBe(1);
});

test("paying the remainder records one payout for what is left and marks the technician paid", async () => {
  const jobId = await jobCosting(80_000);
  await db.$transaction((tx) => recordTechnicianPayout(tx, { orgId, jobId, amount: 30_000, method: "CASH", actorUserId: userId }));
  const result = await db.$transaction((tx) =>
    payRemainingTechnicianCost(tx, { orgId, jobId, method: "CASH", actorUserId: userId }),
  );

  expect(result).toEqual({ ok: true, amount: 50_000 });
  const payouts = await db.technicianPayout.findMany({ where: { jobId }, select: { amount: true }, orderBy: { amount: "asc" } });
  expect(payouts.map((p) => p.amount)).toEqual([30_000, 50_000]);
  expect((await flag(jobId)).externalPaid).toBe(true);
});

test("paying the remainder of a job already covered records nothing new and marks it paid", async () => {
  const jobId = await jobCosting(20_000);
  await db.$transaction((tx) => recordTechnicianPayout(tx, { orgId, jobId, amount: 20_000, method: "CASH", actorUserId: userId }));
  await db.job.update({ where: { id: jobId }, data: { externalPaid: false } });

  const result = await db.$transaction((tx) => payRemainingTechnicianCost(tx, { orgId, jobId, method: "CASH", actorUserId: userId }));
  expect(result).toEqual({ ok: true, amount: 0 });
  expect(await db.technicianPayout.count({ where: { jobId } })).toBe(1);
  expect((await flag(jobId)).externalPaid).toBe(true);
});

test("with no technician cost set, nothing can mark the technician paid", async () => {
  const jobId = await jobCosting(0);
  const remainder = await db.$transaction((tx) => payRemainingTechnicianCost(tx, { orgId, jobId, method: "CASH", actorUserId: userId }));
  expect(remainder.ok).toBe(false);

  const payout = await db.$transaction((tx) =>
    recordTechnicianPayout(tx, { orgId, jobId, amount: 10_000, method: "CASH", actorUserId: userId }),
  );
  expect(payout).toMatchObject({ ok: true, settled: false });
  expect((await flag(jobId)).externalPaid).toBe(false);
});

test("a job in another organisation is not touched", async () => {
  const jobId = await jobCosting(10_000);
  const other = (await createOrg(db, `tech-pay-other-${Math.random().toString(36).slice(2, 8)}`)).id;
  const result = await db.$transaction((tx) =>
    recordTechnicianPayout(tx, { orgId: other, jobId, amount: 10_000, method: "CASH", actorUserId: userId }),
  );
  expect(result).toEqual({ ok: false, error: "Job not found" });
  expect(await db.technicianPayout.count({ where: { jobId } })).toBe(0);
});

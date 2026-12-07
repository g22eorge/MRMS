/**
 * Lock after a payout (owner 2026-12-08): once a technician has been paid on
 * a job, or the job is marked paid, its technician cost cannot change.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { techCostLocked } from "@/lib/commercial/technician-payouts";
import { prisma } from "@/lib/prisma";

import { createOrg, createTestJob, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `tech-cost-lock-${Math.random().toString(36).slice(2, 8)}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function jobWithCost() {
  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("could not create a test job");
  await db.job.update({ where: { id: job.id }, data: { externalTechFee: 40_000 } });
  return job.id;
}

test("the cost is open until the technician is paid", async () => {
  const jobId = await jobWithCost();
  expect(await techCostLocked(prisma, orgId, jobId)).toBe(false);
  await db.technicianPayout.create({ data: { orgId, jobId, amount: 10_000, method: "CASH" } });
  expect(await techCostLocked(prisma, orgId, jobId)).toBe(true);
});

test("a job marked paid before payouts were recorded is locked too", async () => {
  const jobId = await jobWithCost();
  await db.job.update({ where: { id: jobId }, data: { externalPaid: true } });
  expect(await techCostLocked(prisma, orgId, jobId)).toBe(true);
});

test("another organisation's job is not found, so not locked", async () => {
  const jobId = await jobWithCost();
  await db.technicianPayout.create({ data: { orgId, jobId, amount: 10_000, method: "CASH" } });
  expect(await techCostLocked(prisma, "some-other-org", jobId)).toBe(false);
});

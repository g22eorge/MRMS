/**
 * Technician costs due, one rule (owner 2026-12-08, lib/finance/payables.ts):
 * due from Ready for pickup on, cost less payouts; a job marked paid owes
 * nothing, payout records or not.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { loadTechnicianCostsDue, technicianAmountDue } from "@/lib/finance/payables";

import { createOrg, createTestJob, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";

async function job(data: Record<string, unknown>) {
  const admin = (await db.user.findFirst({ where: { orgId }, select: { id: true } }))!.id;
  const created = await createTestJob(db, orgId, admin);
  if (!created) throw new Error("job not created");
  await db.job.update({ where: { id: created.id }, data: { repairPath: "EXTERNAL", ...data } as never });
  return created.id;
}

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `tech-due-${Math.random().toString(36).slice(2, 8)}`)).id;
  await createUser(db, orgId, { role: "ADMIN" });

  await job({ status: "READY_FOR_PICKUP", externalTechBill: 100 }); // due: 100
  const partPaid = await job({ status: "DELIVERED", externalTechFee: 80, externalTechBill: 999 }); // fee wins; 30 paid, 50 due
  await db.technicianPayout.create({ data: { orgId, jobId: partPaid, amount: 30 } as never });
  await job({ status: "COMPLETED", externalTechBill: 60, externalPaid: true }); // old job marked paid: nothing due
  await job({ status: "IN_REPAIR", externalTechBill: 70 }); // not due yet
});
afterAll(teardownTestDb);

test("the amount due on one job", () => {
  expect(technicianAmountDue({ externalPaid: false, externalTechFee: null, externalTechBill: 100 }, 0)).toBe(100);
  expect(technicianAmountDue({ externalPaid: false, externalTechFee: 80, externalTechBill: 999 }, 30)).toBe(50);
  expect(technicianAmountDue({ externalPaid: true, externalTechFee: null, externalTechBill: 60 }, 0)).toBe(0);
  expect(technicianAmountDue({ externalPaid: false, externalTechFee: 40, externalTechBill: null }, 90)).toBe(0);
});

test("costs due count Ready for pickup on, less payouts, and skip jobs marked paid", async () => {
  expect(await loadTechnicianCostsDue(orgId)).toEqual({ total: 150, count: 2 });
});

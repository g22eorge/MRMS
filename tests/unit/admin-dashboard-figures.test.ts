/**
 * The Admin dashboard's money figures, loaded for real (owner 2026-12-08):
 * revenue is money received less refunds, payables and technician payouts
 * due come from the Payables rule.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { loadAdminDashboardData } from "@/app/(app)/dashboard/sections/admin-data";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `admin-figures-${Math.random().toString(36).slice(2, 8)}`)).id;
  const admin = (await createUser(db, orgId, { role: "ADMIN" })).id;
  const branchId = await mainBranch(db, orgId);

  // A till sale paid today, 40 of it refunded today.
  const sale = await db.sale.create({ data: { orgId, branchId, saleNumber: `S-${orgId}`, status: "PAID", totalAmount: 100, createdById: admin } as never });
  await db.payment.create({ data: { orgId, branchId, saleId: sale.id, amount: 100, receivedAt: new Date() } as never });
  await db.refund.create({ data: { orgId, branchId, saleId: sale.id, amount: 40, createdById: admin } as never });

  // An outside technician's cost of 70 due on a job ready for pickup.
  const job = await createTestJob(db, orgId, admin);
  if (!job) throw new Error("job not created");
  await db.job.update({ where: { id: job.id }, data: { repairPath: "EXTERNAL", status: "READY_FOR_PICKUP", externalTechBill: 70 } });
});
afterAll(teardownTestDb);

test("today's money is received less refunds, and payouts due follow the Payables rule", async () => {
  const data = await loadAdminDashboardData(orgId, "Africa/Kampala", "UGX");
  expect(data.salesTodayValue).toBe(60);
  expect(data.revenueTodayValue).toBe(60);
  expect(data.technicianPayoutsDue).toBe(70);
  expect(data.payablesValue).toBe(0);
});

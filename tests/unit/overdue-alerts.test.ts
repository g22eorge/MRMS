/**
 * The daily overdue check (lib/jobs/overdue-alerts.ts): who hears about which
 * overdue repairs and late purchase orders, once a day, within their branch,
 * and with no client details in the note.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { runOverdueChecksForOrg } from "@/lib/jobs/overdue-alerts";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let admin = "";
let branchManager = "";
let tech = "";
let sales = "";
const now = new Date();
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

async function job(data: Record<string, unknown>) {
  const created = await createTestJob(db, orgId, admin);
  if (!created) throw new Error("job not created");
  return db.job.update({ where: { id: created.id }, data: data as never, select: { jobNumber: true } });
}

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "overdue-alerts")).id;
  const main = await mainBranch(db, orgId);
  const other = (await db.branch.create({ data: { orgId, name: "Gayaza" } as never })).id;
  admin = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchManager = (await createUser(db, orgId, { role: "MANAGER" })).id;
  await db.user.update({ where: { id: branchManager }, data: { branchId: other } });
  tech = (await createUser(db, orgId, { role: "TECHNICIAN_EXTERNAL" })).id;
  sales = (await createUser(db, orgId, { role: "SALES" })).id;

  // Overdue: in the shop 10 days with no promise, assigned to the technician.
  await job({ status: "IN_REPAIR", receivedAt: daysAgo(10), assignedToId: tech, branchId: main, brand: "HP", model: "840" });
  // Overdue: promised 1 hour, received yesterday, at the other branch.
  await job({ status: "DIAGNOSING", receivedAt: daysAgo(1), timelineMaxMinutes: 60, branchId: other });
  // Not overdue: new, waiting for pickup, finished.
  await job({ status: "RECEIVED", receivedAt: now });
  await job({ status: "READY_FOR_PICKUP", receivedAt: daysAgo(30) });
  await job({ status: "COMPLETED", receivedAt: daysAgo(30), completedAt: daysAgo(20) });

  const supplier = await db.supplier.create({ data: { orgId, name: "Kampala Parts" } as never });
  const po = (data: Record<string, unknown>) => db.purchaseOrder.create({ data: { orgId, branchId: main, supplierId: supplier.id, ...data } as never });
  await po({ status: "ORDERED", reference: "PO-LATE", expectedAt: daysAgo(3) });
  await po({ status: "RECEIVED", reference: "PO-DONE", expectedAt: daysAgo(3) });
  await po({ status: "ORDERED", reference: "PO-SOON", expectedAt: new Date(now.getTime() + 3 * 86_400_000) });

  // Stock: one low after a sale, one out, one fine, one with no reorder level.
  const part = (name: string, qtyOnHand: number, reorderLevel: number) =>
    db.part.create({ data: { orgId, name, sku: `${name}-${Date.now()}`, qtyOnHand, reorderLevel } as never });
  await part("Charger", 2, 5);
  await part("Screen", 0, 1);
  await part("Cable", 20, 5);
  await part("Sticker", 0, 0);
  // The branch manager has stock alerts off.
  await db.notificationPreferences.create({ data: { userId: branchManager, notifyStockAlert: false } });
});
afterAll(teardownTestDb);

const notes = (userId: string) =>
  db.notification.findMany({ where: { orgId, userId }, select: { type: true, message: true }, orderBy: { type: "asc" } });

test("managers, the branch manager and the technician each get their own notes", async () => {
  const outcome = await runOverdueChecksForOrg(orgId, now);
  expect(outcome.overdueJobs).toBe(2);
  expect(outcome.latePurchaseOrders).toBe(1);
  expect(outcome.lowStock).toBe(2);

  const forAdmin = await notes(admin);
  expect(forAdmin.map((n) => n.type).sort()).toEqual(["JOB_OVERDUE", "PO_OVERDUE", "STOCK_LOW"]);
  expect(forAdmin.find((n) => n.type === "STOCK_LOW")?.message).toBe(
    "2 items at or below their reorder level: Screen (out of stock); Charger (2 left, reorder at 5).",
  );
  expect(forAdmin.find((n) => n.type === "JOB_OVERDUE")?.message).toStartWith("2 repairs past their promised time:");
  expect(forAdmin.find((n) => n.type === "PO_OVERDUE")?.message).toBe("1 order past its expected date: PO-LATE from Kampala Parts.");

  // Limited to the other branch: its one repair, and no order (the order is the main branch's).
  const forBranch = await notes(branchManager);
  expect(forBranch.map((n) => n.type)).toEqual(["JOB_OVERDUE"]);
  expect(forBranch[0].message).toStartWith("1 repair past its promised time:");

  const forTech = await notes(tech);
  expect(forTech.map((n) => n.type)).toEqual(["JOB_OVERDUE"]);
  expect(forTech[0].message).toContain("(HP 840)");
  // No client name reaches an outside technician.
  expect(forTech[0].message).not.toContain("Client-");

  expect(await notes(sales)).toEqual([]);
});

test("running again the same day sends nothing more", async () => {
  const again = await runOverdueChecksForOrg(orgId, now);
  expect(again.alerted).toBe(0);
  expect((await notes(admin)).length).toBe(3);
});

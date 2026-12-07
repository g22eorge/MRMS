/**
 * The salesperson on an invoice is who its payments count for on targets and
 * Reports (lib/targets/person-revenue.ts, lib/sales/sales-person.ts).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { resolveSalesPersonId } from "@/lib/sales/sales-person";
import { loadRevenueByPerson, targetPeriodRange } from "@/lib/targets/person-revenue";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let branchId = "";
let creatorId = "";
let sellerId = "";
let seq = 0;

const MAY = targetPeriodRange("2026-05", "Africa/Kampala")!;
const inMay = new Date("2026-05-15T09:00:00Z");

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "sales-person")).id;
  branchId = await mainBranch(db, orgId);
  creatorId = (await createUser(db, orgId, { role: "FRONT_DESK" })).id;
  sellerId = (await createUser(db, orgId, { role: "SALES" })).id;
});
afterAll(teardownTestDb);

const invoice = (extra: Record<string, unknown> = {}) =>
  db.invoice.create({
    data: { orgId, branchId, invoiceNumber: `SP-${Date.now()}-${seq++}`, totalAmount: 1000, createdById: creatorId, invoiceType: "SERVICE", ...extra } as never,
  });
const payment = (invoiceId: string, amount: number, extra: Record<string, unknown> = {}) =>
  db.payment.create({ data: { orgId, branchId, invoiceId, amount, receivedAt: inMay, ...extra } as never });

test("a period label covers its whole month, quarter or year in the business's zone", () => {
  expect(MAY.start.toISOString()).toBe("2026-04-30T21:00:00.000Z");
  expect(MAY.end.toISOString()).toBe("2026-05-31T20:59:59.999Z");
  const q4 = targetPeriodRange("2026-Q4", "Africa/Kampala")!;
  expect(q4.start.toISOString()).toBe("2026-09-30T21:00:00.000Z");
  expect(q4.end.toISOString()).toBe("2026-12-31T20:59:59.999Z");
  expect(targetPeriodRange("2026", "Africa/Kampala")!.end.toISOString()).toBe("2026-12-31T20:59:59.999Z");
  expect(targetPeriodRange("May 2026")).toBeNull();
});

test("invoice payments count for the salesperson, in the month received, refunds taken off", async () => {
  const sold = await invoice({ salesPersonId: sellerId });
  await payment(sold.id, 600);
  await payment(sold.id, 400, { receivedAt: new Date("2026-06-02T09:00:00Z") }); // June: not May
  await payment(sold.id, 100, { kind: "REFUND" });

  const may = await loadRevenueByPerson({ orgId, baseCurrency: "UGX", range: MAY });
  expect(may.people.get(sellerId)?.invoice).toBe(500);
  expect(may.people.get(creatorId)).toBeUndefined();
});

test("an invoice with no salesperson counts for whoever raised it", async () => {
  const old = await invoice();
  await payment(old.id, 250);
  const may = await loadRevenueByPerson({ orgId, baseCurrency: "UGX", range: MAY });
  expect(may.people.get(creatorId)?.invoice).toBe(250);
});

test("a payment in another currency counts at its rate", async () => {
  const usd = await invoice({ salesPersonId: sellerId, currency: "USD", exchangeRateToBase: 3700 });
  const before = (await loadRevenueByPerson({ orgId, baseCurrency: "UGX", range: MAY })).people.get(sellerId)?.invoice ?? 0;
  await payment(usd.id, 10, { currency: "USD", exchangeRateToBase: 3700 });
  const after = (await loadRevenueByPerson({ orgId, baseCurrency: "UGX", range: MAY })).people.get(sellerId)?.invoice ?? 0;
  expect(after - before).toBe(37000);
});

test("a repair counts for whoever booked the job when the client pays, once", async () => {
  const job = await createTestJob(db as never, orgId, creatorId);
  await db.job.update({ where: { id: job!.id }, data: { status: "COMPLETED", completedAt: inMay, clientBill: 800 } as never });
  const jobInvoice = await invoice({ jobId: job!.id, salesPersonId: sellerId, invoiceType: "REPAIR" });
  const before = await loadRevenueByPerson({ orgId, baseCurrency: "UGX", range: MAY });
  // Finished but unpaid: nothing yet (money received, owner 2026-12-07).
  expect(before.people.get(creatorId)?.repair ?? 0).toBe(0);
  await payment(jobInvoice.id, 800);
  const may = await loadRevenueByPerson({ orgId, baseCurrency: "UGX", range: MAY });
  expect(may.people.get(sellerId)?.invoice).toBe(before.people.get(sellerId)?.invoice);
  expect(may.people.get(creatorId)?.repair).toBe(800);
});

test("an adjustment is not money, and a refund record comes off the seller", async () => {
  const sold = await invoice({ salesPersonId: sellerId });
  const before = (await loadRevenueByPerson({ orgId, baseCurrency: "UGX", range: MAY })).people.get(sellerId)?.invoice ?? 0;
  await payment(sold.id, 300);
  await payment(sold.id, 200, { kind: "ADJUSTMENT" });
  await db.refund.create({ data: { orgId, branchId, invoiceId: sold.id, amount: 50, refundedAt: inMay, createdById: creatorId } as never });
  const after = (await loadRevenueByPerson({ orgId, baseCurrency: "UGX", range: MAY })).people.get(sellerId)?.invoice ?? 0;
  expect(after - before).toBe(250);
});

test("a branch's figure counts only that branch's invoices", async () => {
  const other = await db.branch.create({ data: { orgId, name: "Other" } as never });
  const there = await invoice({ salesPersonId: sellerId, branchId: other.id });
  await payment(there.id, 70, { branchId: other.id });
  expect((await loadRevenueByPerson({ orgId, baseCurrency: "UGX", range: MAY, branchId: other.id })).total).toBe(70);
});

test("only an active member of the business can be picked as salesperson", async () => {
  expect(await resolveSalesPersonId(db, orgId, "", creatorId)).toBe(creatorId);
  expect(await resolveSalesPersonId(db, orgId, sellerId, creatorId)).toBe(sellerId);

  const outsider = (await createUser(db, (await createOrg(db, "sales-person-other")).id)).id;
  await expect(resolveSalesPersonId(db, orgId, outsider, creatorId)).rejects.toThrow(/not an active member/);
  const gone = (await createUser(db, orgId, { isActive: false })).id;
  await expect(resolveSalesPersonId(db, orgId, gone, creatorId)).rejects.toThrow(/not an active member/);
  const external = (await createUser(db, orgId, { role: "TECHNICIAN_EXTERNAL" })).id;
  await expect(resolveSalesPersonId(db, orgId, external, creatorId)).rejects.toThrow(/not an active member/);
});

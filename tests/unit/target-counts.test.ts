/**
 * The counted target measures (lib/targets/counts.ts): jobs finished,
 * quotations sent, POS sales and number of sales, each for the right person,
 * in the right period, and through a target (lib/targets/actuals.ts).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { loadTargetActuals } from "@/lib/targets/actuals";
import { loadCountByPerson } from "@/lib/targets/counts";
import { targetPeriodRange } from "@/lib/targets/person-revenue";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let branchId = "";
let ann = "";
let ben = "";
let tech = "";
let n = 0;
const tag = Math.random().toString(36).slice(2, 8);
const num = (prefix: string) => `${prefix}-${tag}-${n++}`;

const MAY = targetPeriodRange("2026-05", "Africa/Kampala")!;
const inMay = new Date("2026-05-10T09:00:00Z");
const inJune = new Date("2026-06-10T09:00:00Z");

async function job(data: Record<string, unknown>) {
  const created = await createTestJob(db, orgId, ann);
  if (!created) throw new Error("job not created");
  await db.job.update({ where: { id: created.id }, data: data as never });
}

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `target-counts-${tag}`)).id;
  branchId = await mainBranch(db, orgId);
  ann = (await createUser(db, orgId, { role: "SALES" })).id;
  ben = (await createUser(db, orgId, { role: "SALES" })).id;
  tech = (await createUser(db, orgId, { role: "TECHNICIAN_INTERNAL" })).id;

  // Jobs: two finished in May by the technician (one delivered), one in June,
  // one finished in May with nobody assigned, one still open.
  await job({ status: "COMPLETED", completedAt: inMay, assignedToId: tech });
  await job({ status: "DELIVERED", completedAt: inMay, assignedToId: tech });
  await job({ status: "COMPLETED", completedAt: inJune, assignedToId: tech });
  await job({ status: "COMPLETED", completedAt: inMay });
  await job({ status: "IN_REPAIR", assignedToId: tech });

  // Quotations: Ann sends one as salesperson for a quote Ben made; Ben sends
  // one with no salesperson; a draft and a June send do not count for May.
  const quote = (data: Record<string, unknown>) =>
    db.quotation.create({ data: { orgId, branchId, quoteNumber: num("Q"), ...data } as never });
  await quote({ status: "SENT", sentAt: inMay, createdById: ben, salesPersonId: ann });
  await quote({ status: "SENT", sentAt: inMay, createdById: ben });
  await quote({ status: "DRAFT", createdById: ann });
  await quote({ status: "SENT", sentAt: inJune, createdById: ann });

  // Till sales: Ann rings up a paid one and a part-returned one; a fully
  // returned, a void and an open cart are not sales.
  const sale = (data: Record<string, unknown>) =>
    db.sale.create({ data: { orgId, branchId, saleNumber: num("S"), ...data } as never });
  await sale({ status: "PAID", paidAt: inMay, createdById: ann });
  await sale({ status: "PARTIALLY_RETURNED", paidAt: inMay, createdById: ann });
  await sale({ status: "RETURNED", paidAt: inMay, createdById: ann });
  await sale({ status: "VOID", paidAt: inMay, createdById: ann });
  await sale({ status: "OPEN", createdById: ann });

  // Invoices: Ben's service invoice counts as a sale; a repair invoice, a
  // draft and a voided one do not.
  const invoice = (data: Record<string, unknown>) =>
    db.invoice.create({ data: { orgId, branchId, invoiceNumber: num("I"), totalAmount: 100, issuedAt: inMay, ...data } as never });
  await invoice({ status: "ISSUED", invoiceType: "SERVICE", createdById: ann, salesPersonId: ben });
  await invoice({ status: "PAID", invoiceType: "REPAIR", createdById: ben });
  await invoice({ status: "DRAFT", invoiceType: "SERVICE", createdById: ben });
  await invoice({ status: "VOID", invoiceType: "MERCHANDISE", createdById: ben });
});
afterAll(teardownTestDb);

test("jobs finished count Completed and Delivered jobs for whoever they are assigned to", async () => {
  const may = await loadCountByPerson({ orgId, metric: "JOBS_COMPLETED", range: MAY });
  expect(may.people.get(tech)).toBe(2);
  expect(may.total).toBe(3);
});

test("quotations sent count for the salesperson, or the maker when there is none", async () => {
  const may = await loadCountByPerson({ orgId, metric: "QUOTATIONS_SENT", range: MAY });
  expect(may.people.get(ann)).toBe(1);
  expect(may.people.get(ben)).toBe(1);
  expect(may.total).toBe(2);
});

test("POS sales count paid till sales, part-returned included, for the cashier", async () => {
  const may = await loadCountByPerson({ orgId, metric: "POS_SALES", range: MAY });
  expect(may.people.get(ann)).toBe(2);
  expect(may.total).toBe(2);
});

test("number of sales adds issued invoices that are not for a repair, for the salesperson", async () => {
  const may = await loadCountByPerson({ orgId, metric: "SALES_COUNT", range: MAY });
  expect(may.people.get(ann)).toBe(2);
  expect(may.people.get(ben)).toBe(1);
  expect(may.total).toBe(3);
});

test("targets on the counted measures read the records, for a person and the business", async () => {
  const mine = (metric: string, userId: string | null) => ({
    metric, entityType: userId ? "USER" : "COMPANY", userId, branchId: null, departmentId: null, actualValue: 0,
  });
  const targets = [mine("JOBS_COMPLETED", tech), mine("QUOTATIONS_SENT", ann), mine("POS_SALES", ann), mine("SALES_COUNT", null)];
  const actualOf = await loadTargetActuals({ orgId, baseCurrency: "UGX", zone: "Africa/Kampala", label: "2026-05", targets });
  expect(targets.map(actualOf)).toEqual([2, 1, 2, 3]);

  const branch = { ...mine("JOBS_COMPLETED", null), entityType: "BRANCH", branchId };
  const year = await loadTargetActuals({ orgId, baseCurrency: "UGX", zone: "Africa/Kampala", label: "2026", targets: [branch] });
  expect(year(branch)).toBe(4);
});

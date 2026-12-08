/**
 * Sales revenue is money received. A repair that has both a bill on the job
 * and a paid invoice is counted once, and the figure agrees with cash
 * collections for the same period.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { loadCashCollectionsByChannel } from "@/lib/finance/reconciliation";
import { loadMoneyReceived, loadMoneyReceivedByStaff, loadMoneyReceivedSeries } from "@/lib/finance/staff-revenue";
import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let ann: string;
let ben: string;
const start = new Date("2031-03-01T00:00:00Z");
const end = new Date("2031-03-31T23:59:59Z");
const inMarch = new Date("2031-03-10T09:00:00Z");
const inFebruary = new Date("2031-02-10T09:00:00Z");
let n = 0;
const uniq = () => `${Date.now()}-${n++}`;

async function job(createdById: string, data: Record<string, unknown> = {}) {
  const created = await createTestJob(db, orgId, createdById);
  if (!created) throw new Error("could not create a test job");
  await db.job.update({ where: { id: created.id }, data: data as never });
  return created.id;
}
async function invoice(jobId: string | null, totalAmount: number, invoiceType: "REPAIR" | "SERVICE" = "REPAIR") {
  return (await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), jobId, invoiceNumber: `INV-${uniq()}`, totalAmount, invoiceType } as never })).id;
}
const pay = async (data: Record<string, unknown>) => db.payment.create({ data: { orgId, branchId: await mainBranch(db, orgId), receivedAt: inMarch, ...data } as never });

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "staff-revenue")).id;
  ann = (await createUser(db, orgId, { role: "OPS" })).id;
  ben = (await createUser(db, orgId, { role: "OPS" })).id;

  // Ann's repair: billed 100 on the job, invoiced 100, paid in two parts.
  const repair = await job(ann, { status: "COMPLETED", completedAt: inMarch, clientBill: 100, clientPaid: true, clientPaidAt: inMarch });
  const repairInvoice = await invoice(repair, 100);
  await pay({ invoiceId: repairInvoice, amount: 40, kind: "DEPOSIT" });
  await pay({ invoiceId: repairInvoice, amount: 60, kind: "BALANCE" });
  // A refund comes off; a payment in another month is not March's.
  await pay({ invoiceId: repairInvoice, amount: 10, kind: "REFUND" });
  await pay({ invoiceId: repairInvoice, amount: 500, receivedAt: inFebruary });

  // Ben's repair, completed and billed 300 in March, not paid: no revenue yet.
  await job(ben, { status: "COMPLETED", completedAt: inMarch, clientBill: 300 });
  // Ben's older repair, marked paid with no invoice.
  await job(ben, { clientBill: 70, clientPaid: true, clientPaidAt: inMarch });

  // Ben's till sale, and a service invoice opened by nobody in particular.
  const sale = await db.sale.create({ data: { orgId, branchId: await mainBranch(db, orgId), saleNumber: `S-${uniq()}`, status: "PAID", totalAmount: 25, createdById: ben } as never });
  await pay({ saleId: sale.id, amount: 25 });
  await pay({ invoiceId: await invoice(null, 80, "SERVICE"), amount: 80 });
});
afterAll(teardownTestDb);

test("revenue is what was received in the period, each repair once", async () => {
  const received = await loadMoneyReceivedByStaff({ orgId, baseCurrency: "UGX", range: { start, end } });

  expect([received.repairs, received.pos, received.otherInvoices, received.total]).toEqual([160, 25, 80, 265]);
  expect([received.salesPaidOn, received.invoicesPaidOn]).toEqual([1, 2]);
});

test("money is credited to whoever opened the job or the sale", async () => {
  const { staff } = await loadMoneyReceivedByStaff({ orgId, baseCurrency: "UGX", range: { start, end } });

  expect(staff.map((row) => [row.userId, row.repairs, row.pos, row.otherInvoices, row.total, row.jobs, row.sales])).toEqual([
    [ben, 70, 25, 0, 95, 1, 1],
    [ann, 90, 0, 0, 90, 1, 0],
  ]);
});

test("the total is cash collections less refunds", async () => {
  const range = { start, end };
  const [received, cash] = await Promise.all([
    loadMoneyReceivedByStaff({ orgId, baseCurrency: "UGX", range }),
    loadCashCollectionsByChannel({ orgId, baseCurrency: "UGX", range }),
  ]);
  // Cash collections is money in; revenue also takes off the 10 paid back.
  expect(received.total).toBe(cash.total - 10);
  expect(received.repairs).toBe(cash.repairs - 10);
  expect(received.pos).toBe(cash.products);
});

test("another organisation's money is not counted", async () => {
  const other = (await createOrg(db, "staff-revenue-other")).id;
  const received = await loadMoneyReceivedByStaff({ orgId: other, baseCurrency: "UGX", range: { start, end } });
  expect([received.total, received.staff.length]).toEqual([0, 0]);
});

test("the series buckets money by when it came in, and a refund record comes off its month", async () => {
  const sale = await db.sale.create({ data: { orgId, branchId: await mainBranch(db, orgId), saleNumber: `S-${uniq()}`, status: "PAID", totalAmount: 40, createdById: ann } as never });
  await pay({ saleId: sale.id, amount: 40, receivedAt: inFebruary });
  await db.refund.create({ data: { orgId, branchId: await mainBranch(db, orgId), saleId: sale.id, amount: 15, refundedAt: inMarch, createdById: ann } as never });

  const range = { start: new Date("2031-02-01T00:00:00Z"), end };
  const series = await loadMoneyReceivedSeries({
    orgId, baseCurrency: "UGX", range,
    bucketOf: (at) => (at < start ? "feb" : "mar"),
  });
  const march = await loadMoneyReceived({ orgId, baseCurrency: "UGX", range: { start, end } });

  expect(series.get("mar")).toEqual(march);
  expect(march.pos).toBe(25 - 15);
  expect(series.get("feb")?.pos).toBe(40);
  expect(series.get("feb")?.repairs).toBe(500);
});

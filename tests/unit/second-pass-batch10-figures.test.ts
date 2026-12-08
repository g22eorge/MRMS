/**
 * Second review, finding 100 (2026-12-08): the lesser figure faults.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { loadMoneyReceived, loadMoneyReceivedByStaff, moneyRowBase } from "@/lib/finance/staff-revenue";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

const src = (f: string) => readFileSync(f, "utf8");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let branchId = "";
let n = 0;
const since = new Date("2031-03-01T00:00:00Z");
const at = new Date("2031-03-10T10:00:00Z");

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "b10-figures")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = await mainBranch(db, orgId);
});
afterAll(teardownTestDb);

test("a foreign payment without a rate takes its document's rate, and stays 0 with none", () => {
  const usd = { amount: 10, currency: "USD", exchangeRateToBase: null };
  expect(moneyRowBase(usd, { currency: "USD", exchangeRateToBase: 3_700 }, "UGX")).toBe(37_000);
  expect(moneyRowBase({ ...usd, exchangeRateToBase: 3_600 }, { currency: "USD", exchangeRateToBase: 3_700 }, "UGX")).toBe(36_000);
  expect(moneyRowBase(usd, { currency: "EUR", exchangeRateToBase: 4_000 }, "UGX")).toBe(0);
  expect(moneyRowBase(usd, null, "UGX")).toBe(0);
  expect(moneyRowBase({ amount: 500, currency: "UGX", exchangeRateToBase: null }, null, "UGX")).toBe(500);
});

test("taken today is payments less refunds, write-offs left out, rate-less foreign money counted", async () => {
  const invoice = await db.invoice.create({
    data: { orgId, branchId, invoiceNumber: `B10-${Date.now()}-${n++}`, totalAmount: 100, currency: "USD", exchangeRateToBase: 3_700, status: "ISSUED", createdById: userId } as never,
  });
  const pay = (amount: number, kind: string, currency = "UGX") =>
    db.payment.create({ data: { orgId, branchId, invoiceId: invoice.id, amount, currency, kind, method: "CASH", receivedAt: at } as never });
  await pay(10, "PAYMENT", "USD"); // no rate: 37,000 at the invoice's rate
  await pay(5_000, "ADJUSTMENT");
  await db.refund.create({ data: { orgId, branchId, invoiceId: invoice.id, refundNumber: `B10-R-${Date.now()}-${n++}`, amount: 7_000, currency: "UGX", refundedAt: at, createdById: userId } as never });
  const money = await loadMoneyReceived({ orgId, baseCurrency: "UGX", range: { start: since } });
  expect(money.total).toBe(30_000);
});

test("a cashier's taken today is their own till sales, net of refunds", async () => {
  const cashier = (await createUser(db, orgId, { role: "SALES" })).id;
  const sale = await db.sale.create({
    data: { orgId, branchId, saleNumber: `B10-S-${Date.now()}-${n++}`, status: "PAID", totalAmount: 20_000, paidAmount: 20_000, currency: "UGX", createdById: cashier } as never,
  });
  await db.payment.create({ data: { orgId, branchId, saleId: sale.id, amount: 20_000, currency: "UGX", method: "CASH", receivedAt: at } as never });
  await db.refund.create({ data: { orgId, branchId, saleId: sale.id, refundNumber: `B10-R-${Date.now()}-${n++}`, amount: 4_000, currency: "UGX", refundedAt: at, createdById: userId } as never });
  const byStaff = await loadMoneyReceivedByStaff({ orgId, baseCurrency: "UGX", range: { start: since } });
  expect(byStaff.staff.find((row) => row.userId === cashier)?.pos).toBe(16_000);
});

test("every taken today reads the one money rule", () => {
  expect(src("app/(app)/dashboard/sections/FrontDeskDashboard.tsx")).toContain("loadMoneyReceived({ orgId, baseCurrency, range: { start: todayStart }");
  const pos = src("app/(app)/dashboard/sections/SalesPosDashboard.tsx");
  expect(pos).toContain("loadMoneyReceivedByStaff(");
  expect(pos).not.toContain("prisma.payment.findMany");
  expect(src("app/(app)/pos/page.tsx")).toContain("loadMoneyReceived(");
});

test("the portal lists only purchases with money taken, and shows paid in the invoice's currency", () => {
  const docs = src("app/(portal)/portal/documents/page.tsx");
  expect(docs).toContain("payments: { some: CASH_IN_PAYMENT }");
  expect(docs).toContain('sale.status === "RETURNED" ? 0');
  const repair = src("app/(portal)/portal/repairs/[id]/page.tsx");
  expect(repair).not.toContain("formatMoney(invoice.paidAmount, invoice.currency)");
  expect(repair).toContain("formatMoney(paidInInvoiceCurrency, invoice.currency)");
});

test("Reports count delivered jobs as finished", () => {
  const s = src("app/(app)/reports/page.tsx");
  expect(s).not.toContain('job.status === "COMPLETED"');
  expect(s).not.toContain(`"status" = 'COMPLETED'`);
  expect(s.match(/isCompletedJobStatus\(job\.status\)/g)?.length).toBe(2);
});

test("the assistant converts each supplier payment to base currency", () => {
  const s = src("lib/ai/business-metrics.ts");
  expect(s).not.toContain("_sum: { baseAmountSent: true, amount: true }");
  expect(s).toContain("supplierPaymentGoodsBase(p,");
});

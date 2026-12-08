/**
 * Batch 5 of the finance review (owner 2026-12-08): every cost in the profit
 * figure counts in the month it was paid, and stays there.
 *
 * - Cost of goods counts when a sale or invoice was first fully paid, and a
 *   later refund does not move it (finding 21).
 * - Returned goods come off at the cost they were sold at (finding 22).
 * - Transfer charges on supplier payments are their own cost line (finding 20).
 * - Each expense payment counts when it was paid (finding 29).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { loadCostOfGoodsEvents, loadPeriodFigures } from "@/lib/finance/period-figures";

import { moveStock } from "@/lib/inventory/stock";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let branchId = "";
let n = 0;
const tag = Math.random().toString(36).slice(2, 8);
const num = (prefix: string) => `${prefix}-${tag}-${n++}`;

const MAY = { start: new Date("2031-05-01T00:00:00Z"), end: new Date("2031-05-31T23:59:59Z") };
const JUNE = { start: new Date("2031-06-01T00:00:00Z"), end: new Date("2031-06-30T23:59:59Z") };
const inMay = new Date("2031-05-10T10:00:00Z");
const inJune = new Date("2031-06-10T10:00:00Z");

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `profit-dated-${tag}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = await mainBranch(db, orgId);
});
afterAll(teardownTestDb);

async function part(unitCost: number) {
  return db.part.create({ data: { orgId, name: "Charger", sku: num("SKU"), unitCost, qtyOnHand: 10 } as never, select: { id: true } });
}

/** A sale of `qty` units at 2,000 each, costing `costAtSale` a unit, paid in full on `at`. */
async function paidSale(partId: string, qty: number, costAtSale: number, at: Date) {
  const total = qty * 2_000;
  const sale = await db.sale.create({
    data: {
      orgId, branchId, saleNumber: num("S"), currency: "UGX", subtotal: total, totalAmount: total, createdById: userId,
      items: { create: [{ partId, description: "Charger", quantity: qty, unitPrice: 2_000, lineTotal: total, costAtSale, saleUomFactor: 1 }] },
    } as never,
    select: { id: true },
  });
  await db.payment.create({ data: { orgId, branchId, saleId: sale.id, amount: total, currency: "UGX", method: "CASH", receivedAt: at } as never });
  await db.$transaction((tx) => syncSalePaymentState(tx, { orgId, saleId: sale.id }));
  return sale.id;
}

test("cost of goods counts in the month first paid, and a refund in a later month leaves it there", async () => {
  const { id: partId } = await part(1_000);
  const saleId = await paidSale(partId, 2, 900, inMay);
  const paid = await db.sale.findUniqueOrThrow({ where: { id: saleId }, select: { paidAt: true, costOfGoodsAt: true } });
  expect(paid.costOfGoodsAt?.toISOString()).toBe(inMay.toISOString());

  // Half refunded in June: the sale is no longer fully paid, so its paid date clears.
  await db.refund.create({ data: { orgId, branchId, saleId, refundNumber: num("R"), amount: 2_000, currency: "UGX", refundedAt: inJune, createdById: userId } as never });
  await db.$transaction((tx) => syncSalePaymentState(tx, { orgId, saleId }));
  const refunded = await db.sale.findUniqueOrThrow({ where: { id: saleId }, select: { paidAt: true, costOfGoodsAt: true } });
  expect(refunded.paidAt).toBeNull();
  expect(refunded.costOfGoodsAt?.toISOString()).toBe(inMay.toISOString());

  const may = await loadCostOfGoodsEvents(orgId, MAY);
  expect(may.filter((e) => e.cost === 1_800)).toHaveLength(1);
  expect((await loadCostOfGoodsEvents(orgId, JUNE)).some((e) => e.cost === 1_800)).toBe(false);
});

test("returned goods come off at the cost they were sold at, not today's cost", async () => {
  const { id: partId } = await part(1_000);
  const saleId = await paidSale(partId, 2, 700, inMay);
  // The product's cost has gone up since.
  await db.part.update({ where: { id: partId }, data: { unitCost: 1_500 } });
  await db.creditNote.create({
    data: {
      orgId, branchId, saleId, creditNoteNumber: num("CN"), totalAmount: 2_000, issuedAt: inJune, itemsReceivedBackAt: inJune, createdById: userId,
      items: { create: [{ partId, description: "Charger", quantity: 1, unitPrice: 2_000, lineTotal: 2_000 }] },
    } as never,
  });
  const june = await loadCostOfGoodsEvents(orgId, JUNE);
  expect(june.map((e) => e.cost)).toContain(-700);
  expect(june.map((e) => e.cost)).not.toContain(-1_500);
});

test("a return comes off cost only once the goods are back, in that month (finding 95)", async () => {
  const { id: partId } = await part(1_000);
  const saleId = await paidSale(partId, 2, 600, inMay);
  const cn = await db.creditNote.create({
    data: {
      orgId, branchId, saleId, creditNoteNumber: num("CN"), totalAmount: 2_000, issuedAt: inMay, createdById: userId,
      items: { create: [{ partId, description: "Charger", quantity: 1, unitPrice: 2_000, lineTotal: 2_000 }] },
    } as never,
  });
  expect((await loadCostOfGoodsEvents(orgId, MAY)).map((e) => e.cost)).not.toContain(-600);
  await db.creditNote.update({ where: { id: cn.id }, data: { itemsReceivedBackAt: inJune } });
  expect((await loadCostOfGoodsEvents(orgId, MAY)).map((e) => e.cost)).not.toContain(-600);
  expect((await loadCostOfGoodsEvents(orgId, JUNE)).map((e) => e.cost)).toContain(-600);
});

test("expense payments count when paid, and transfer charges come off profit as their own line", async () => {
  const expense = await db.expense.create({
    data: { orgId, branchId, expenseNumber: num("E"), description: "Shop fit-out", amount: 90_000, category: "RENT", createdById: userId } as never,
    select: { id: true },
  });
  const pay = (amount: number, paidAt: Date) =>
    db.expensePayment.create({ data: { orgId, branchId, expenseId: expense.id, amount, currency: "UGX", paidAt, createdById: userId } as never });
  await pay(30_000, inMay);
  await pay(60_000, inJune);
  // The last payment settled it in June; the record's own paid date must not count it twice.
  await db.expense.update({ where: { id: expense.id }, data: { paidAt: inJune, paidAmount: 90_000 } });

  const supplier = await db.supplier.create({ data: { orgId, name: "Overseas parts" } as never, select: { id: true } });
  const bill = await db.supplierBill.create({
    data: { orgId, branchId, supplierId: supplier.id, billNumber: num("B"), subtotal: 100_000, totalAmount: 100_000, createdById: userId } as never,
    select: { id: true },
  });
  await db.supplierPayment.create({ data: { orgId, branchId, billId: bill.id, amount: 100_000, feeAmount: 4_500, paidAt: inMay, createdById: userId } as never });

  const may = await loadPeriodFigures({ orgId, baseCurrency: "UGX", range: MAY });
  expect(may.expenses).toBe(30_000);
  expect(may.bankCharges).toBe(4_500);
  expect(may.netProfit).toBe(may.grossProfit - 30_000 - 4_500);

  const june = await loadPeriodFigures({ orgId, baseCurrency: "UGX", range: JUNE });
  expect(june.expenses).toBe(60_000);
  expect(june.bankCharges).toBe(0);
});

test("a part-paid expense can be lowered to what is paid, which settles it, and no lower", () => {
  const src = readFileSync("app/(app)/finance/expenses/page.tsx", "utf8");
  expect(src).toContain("amountRaw < existing.paidAmount");
  expect(src).toContain("so the amount can't be lower than that.");
  expect(src).toContain("amountRaw <= existing.paidAmount");
});

test("every place that shows profit shows the bank charges it takes off", () => {
  for (const file of [
    "app/(app)/finance/reports/pl/page.tsx",
    "app/(app)/reports/page.tsx",
    "app/(app)/finance/page.tsx",
    "app/api/finance/statements/export/route.ts",
  ]) {
    expect(readFileSync(file, "utf8")).toContain("bankCharges");
  }
});

test("a repair counts every part fitted, at its cost on the day fitted, when paid (finding 52)", async () => {
  const { id: partId } = await part(1_000);
  await db.$transaction((tx) => moveStock(tx, { orgId, partId, change: 10, receiptCost: 1_000, userId }));
  const job = (await createTestJob(db as never, orgId, userId))!;
  // Fitted at 1,000 a unit; the part's cost then rises.
  await db.$transaction((tx) => moveStock(tx, { orgId, partId, change: -2, jobId: job.id, reason: "Fitted", userId }));
  await db.part.update({ where: { id: partId }, data: { unitCost: 4_000 } });
  // The invoice lists no part line at all.
  await db.invoice.create({
    data: { orgId, branchId, jobId: job.id, invoiceNumber: num("RINV"), invoiceType: "REPAIR", status: "PAID", paidAt: inMay, costOfGoodsAt: inMay, totalAmount: 50_000, paidAmount: 50_000 } as never,
  });
  const may = await loadCostOfGoodsEvents(orgId, MAY);
  expect(may.map((e) => e.cost)).toContain(2_000);
  expect(may.map((e) => e.cost)).not.toContain(8_000);
});

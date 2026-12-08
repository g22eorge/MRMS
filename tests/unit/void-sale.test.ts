/**
 * Voiding a till sale (owner 2026-12-08, review finding 39): every item back
 * into stock, the money paid back on the method it came in on, the sale Void
 * and out of sales and profit.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { voidSale } from "@/lib/commercial/void-sale";
import { loadPeriodFigures } from "@/lib/finance/period-figures";

import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let branchId = "";
let n = 0;
const tag = Math.random().toString(36).slice(2, 8);
const num = (p: string) => `${p}-${tag}-${n++}`;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `void-sale-${tag}`)).id;
  await db.organization.update({ where: { id: orgId }, data: { baseCurrency: "UGX" } });
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = await mainBranch(db, orgId);
});
afterAll(teardownTestDb);

async function sale(qty: number, payments: { amount: number; method: string }[]) {
  const part = await db.part.create({ data: { orgId, name: "Charger", sku: num("SKU"), unitCost: 1_000, qtyOnHand: 10 - qty } as never, select: { id: true } });
  const total = qty * 5_000;
  const created = await db.sale.create({
    data: {
      orgId, branchId, saleNumber: num("S"), currency: "UGX", subtotal: total, totalAmount: total, createdById: userId,
      items: { create: [{ partId: part.id, description: "Charger", quantity: qty, unitPrice: 5_000, lineTotal: total, costAtSale: 1_000, saleUomFactor: 1 }] },
    } as never,
    select: { id: true },
  });
  for (const p of payments) {
    await db.payment.create({ data: { orgId, branchId, saleId: created.id, amount: p.amount, currency: "UGX", method: p.method, receivedAt: new Date() } as never });
  }
  await db.$transaction((tx) => syncSalePaymentState(tx, { orgId, saleId: created.id }));
  return { saleId: created.id, partId: part.id };
}

const run = (saleId: string) =>
  db.$transaction((tx) => voidSale(tx, { orgId, userId, baseCurrency: "UGX", saleId, reason: null }), { timeout: 30_000 });

test("a paid sale: stock back, each method paid back, Void, and profit unchanged", async () => {
  const thisMonth = { start: new Date(Date.now() - 86_400_000), end: new Date(Date.now() + 86_400_000) };
  const before = await loadPeriodFigures({ orgId, baseCurrency: "UGX", range: thisMonth });
  const { saleId, partId } = await sale(2, [{ amount: 6_000, method: "CASH" }, { amount: 4_000, method: "MOBILE_MONEY" }]);

  const result = await run(saleId);
  if (result.status !== "VOIDED") throw new Error(result.message);
  expect(result.refunds.sort((a, b) => a.method.localeCompare(b.method))).toEqual([
    { method: "CASH", amount: 6_000 },
    { method: "MOBILE_MONEY", amount: 4_000 },
  ]);
  expect((await db.part.findUniqueOrThrow({ where: { id: partId } })).qtyOnHand).toBe(10);
  expect((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status).toBe("VOID");

  const after = await loadPeriodFigures({ orgId, baseCurrency: "UGX", range: thisMonth });
  expect(after.moneyReceived).toBe(before.moneyReceived);
  expect(after.netProfit).toBe(before.netProfit);
  expect(after.costOfGoods).toBe(before.costOfGoods);

  expect(await run(saleId)).toMatchObject({ status: "REFUSED" });
});

test("an unpaid sale: stock back, nothing paid back, and no cost of goods", async () => {
  const thisMonth = { start: new Date(Date.now() - 86_400_000), end: new Date(Date.now() + 86_400_000) };
  const before = await loadPeriodFigures({ orgId, baseCurrency: "UGX", range: thisMonth });
  const { saleId, partId } = await sale(3, []);
  const result = await run(saleId);
  if (result.status !== "VOIDED") throw new Error(result.message);
  expect(result.refunds).toEqual([]);
  expect((await db.part.findUniqueOrThrow({ where: { id: partId } })).qtyOnHand).toBe(10);
  const after = await loadPeriodFigures({ orgId, baseCurrency: "UGX", range: thisMonth });
  expect(after.costOfGoods).toBe(before.costOfGoods);
});

test("a part-paid sale: the part paid comes back", async () => {
  const { saleId } = await sale(2, [{ amount: 3_000, method: "CASH" }]);
  const result = await run(saleId);
  if (result.status !== "VOIDED") throw new Error(result.message);
  expect(result.refunds).toEqual([{ method: "CASH", amount: 3_000 }]);
});

/**
 * Issue #17 / ADR-008: a stock count is measured against the same figure it
 * corrects. Stock on a part's total and on no location row is at the
 * organisation's default location, so counting what is on the shelf never
 * changes the total by more than the real difference.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { approveStockCount, StockCountRefused, systemQuantitiesAt } from "@/lib/inventory/stock-count";
import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let main: string;
let second: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "stock-count")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  main = (await db.stockLocation.create({ data: { orgId, name: "Main", createdAt: new Date("2026-01-01") } })).id;
  second = (await db.stockLocation.create({ data: { orgId, name: "Second", createdAt: new Date("2026-02-01") } })).id;
});
afterAll(teardownTestDb);

async function part(total: number, at: Record<string, number> = {}) {
  const p = await db.part.create({ data: { orgId, sku: `SC-${Date.now()}-${n++}`, name: "Counted part", qtyOnHand: total } });
  for (const [locationId, qtyOnHand] of Object.entries(at)) {
    await db.partLocationStock.create({ data: { orgId, partId: p.id, locationId, qtyOnHand } });
  }
  return p.id;
}

async function count(locationId: string, partId: string, counted: number) {
  const system = (await systemQuantitiesAt(db, orgId, locationId, [partId])).get(partId) ?? 0;
  const row = await db.stockCount.create({
    data: {
      orgId,
      countNumber: `STC-T-${Date.now()}-${n++}`,
      status: "SUBMITTED",
      locationId,
      createdById: userId,
      items: { create: [{ partId, systemQty: system, countedQty: counted, varianceQty: counted - system }] },
    },
    select: { id: true },
  });
  return { id: row.id, system };
}

async function stock(partId: string) {
  const p = await db.part.findUniqueOrThrow({ where: { id: partId }, select: { qtyOnHand: true } });
  const rows = await db.partLocationStock.findMany({ where: { partId }, select: { locationId: true, qtyOnHand: true } });
  return { total: p.qtyOnHand, at: Object.fromEntries(rows.map((r) => [r.locationId, r.qtyOnHand])) };
}

test("stock sold since receipt is not subtracted a second time", async () => {
  // 10 received at Main, 4 sold: the sale lowered the total only.
  const id = await part(6, { [main]: 10 });
  const c = await count(main, id, 6);
  expect(c.system).toBe(6);

  await approveStockCount({ orgId, countId: c.id, userId });
  expect(await stock(id)).toEqual({ total: 6, at: { [main]: 6 } });
});

test("counting a part that has no location stock does not add the count to the total", async () => {
  const id = await part(6);
  const c = await count(main, id, 6);
  expect(c.system).toBe(6);

  await approveStockCount({ orgId, countId: c.id, userId });
  expect(await stock(id)).toEqual({ total: 6, at: { [main]: 6 } });
});

test("a real difference changes the total and the location by that difference", async () => {
  const id = await part(6, { [main]: 10 });
  const c = await count(main, id, 5);

  await approveStockCount({ orgId, countId: c.id, userId });
  expect(await stock(id)).toEqual({ total: 5, at: { [main]: 5 } });
  const ledger = await db.partStockTransaction.findMany({ where: { partId: id }, select: { type: true, quantity: true, locationId: true, sourceType: true } });
  expect(ledger.map((row) => ({ type: row.type, quantity: row.quantity, locationId: row.locationId, sourceType: row.sourceType }))).toEqual([{ type: "ADJUST", quantity: -1, locationId: main, sourceType: "STOCK_COUNT" }]);
});

test("a count at another location is measured against that location only", async () => {
  // 10 in all: 3 at Second, the rest (unlocated) at the default location.
  const id = await part(10, { [second]: 3 });
  expect((await systemQuantitiesAt(db, orgId, main, [id])).get(id)).toBe(7);
  const c = await count(second, id, 2);
  expect(c.system).toBe(3);

  await approveStockCount({ orgId, countId: c.id, userId });
  expect(await stock(id)).toEqual({ total: 9, at: { [second]: 2 } });
});

test("a count is applied once, and only within its organisation", async () => {
  const id = await part(4, { [main]: 4 });
  const c = await count(main, id, 3);
  const other = (await createOrg(db, "stock-count-other")).id;

  expect(await approveStockCount({ orgId: other, countId: c.id, userId })).toBeNull();
  expect((await approveStockCount({ orgId, countId: c.id, userId }))?.variances).toBe(1);
  expect(await approveStockCount({ orgId, countId: c.id, userId })).toBeNull();
  expect((await stock(id)).total).toBe(3);
});

test("a count that would leave negative stock is refused and changes nothing", async () => {
  const id = await part(5, { [main]: 5 });
  const c = await count(main, id, 1);
  // 4 more sold before approval: applying -4 now would go below zero.
  await db.part.update({ where: { id }, data: { qtyOnHand: 1 } });

  await expect(approveStockCount({ orgId, countId: c.id, userId })).rejects.toBeInstanceOf(StockCountRefused);
  expect(await stock(id)).toEqual({ total: 1, at: { [main]: 5 } });
  expect((await db.stockCount.findUniqueOrThrow({ where: { id: c.id }, select: { status: true } })).status).toBe("SUBMITTED");
});

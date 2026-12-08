/**
 * Issue #18 / ADR-008: every change to stock on hand is one moveStock call. It
 * is scoped to the organisation, happens at a location (the default when none
 * is named), keeps a part's locations adding up to its total, never goes below
 * zero and writes one ledger row.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { moveStock, StockRefused } from "@/lib/inventory/stock";
import { defaultStockLocationId, setDefaultStockLocation } from "@/lib/inventory/locations";
import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "stock-moves")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

const newPart = async (unitCost: number | null = null, org = orgId) =>
  (await db.part.create({ data: { orgId: org, sku: `SM-${Date.now()}-${n++}`, name: "Moved part", unitCost } })).id;
const move = (partId: string, change: number, extra: Record<string, unknown> = {}) =>
  db.$transaction((tx) => moveStock(tx, { orgId, partId, change, userId, ...extra }));
async function stock(partId: string) {
  const p = await db.part.findUniqueOrThrow({ where: { id: partId }, select: { qtyOnHand: true, unitCost: true } });
  const rows = await db.partLocationStock.findMany({ where: { partId }, select: { locationId: true, qtyOnHand: true } });
  return { total: p.qtyOnHand, cost: p.unitCost, at: Object.fromEntries(rows.map((r) => [r.locationId, r.qtyOnHand])) };
}
const ledger = async (partId: string) =>
  (await db.partStockTransaction.findMany({ where: { partId }, orderBy: { createdAt: "asc" }, select: { type: true, quantity: true, locationId: true } }))
    .map((row) => ({ type: row.type, quantity: row.quantity, locationId: row.locationId }));
const refusal = async (run: Promise<unknown>) => {
  try {
    await run;
    return null;
  } catch (error) {
    if (error instanceof StockRefused) return error.code;
    throw error;
  }
};

test("an organisation with no location gets a default one on its first movement", async () => {
  expect(await defaultStockLocationId(db, orgId)).toBeNull();
  const id = await newPart();
  const moved = await move(id, 5);

  const main = await defaultStockLocationId(db, orgId);
  expect(main).not.toBeNull();
  expect(moved).toMatchObject({ before: 0, after: 5, locationId: main! });
  expect(await stock(id)).toEqual({ total: 5, cost: null, at: { [main!]: 5 } });
  expect(await ledger(id)).toEqual([{ type: "IN", quantity: 5, locationId: main }]);
});

test("stock out lowers the location and the total, and is refused below zero", async () => {
  const main = (await defaultStockLocationId(db, orgId))!;
  const id = await newPart();
  await move(id, 5);
  await move(id, -2, { reason: "Sold" });
  expect(await stock(id)).toMatchObject({ total: 3, at: { [main]: 3 } });

  expect(await refusal(move(id, -4))).toBe("INSUFFICIENT_STOCK");
  expect(await stock(id)).toMatchObject({ total: 3, at: { [main]: 3 } });
  expect(await ledger(id)).toEqual([
    { type: "IN", quantity: 5, locationId: main },
    { type: "OUT", quantity: 2, locationId: main },
  ]);
});

test("stock at another location cannot be taken from the default one", async () => {
  const main = (await defaultStockLocationId(db, orgId))!;
  const branch = (await db.stockLocation.create({ data: { orgId, name: "Branch" } })).id;
  const id = await newPart();
  await move(id, 4, { locationId: branch });

  expect(await refusal(move(id, -1))).toBe("INSUFFICIENT_STOCK");
  await move(id, -1, { locationId: branch });
  expect(await stock(id)).toMatchObject({ total: 3, at: { [branch]: 3 } });
  expect(main).not.toBe(branch);
});

test("a correction is recorded with its direction", async () => {
  const id = await newPart();
  await move(id, 10);
  await move(id, -3, { kind: "ADJUST" });
  await move(id, 1, { kind: "ADJUST" });
  expect((await ledger(id)).slice(1).map((row) => [row.type, row.quantity])).toEqual([["ADJUST", -3], ["ADJUST", 1]]);
  expect((await stock(id)).total).toBe(8);
});

test("a priced receipt blends into the weighted-average cost; an unpriced one leaves it", async () => {
  const id = await newPart(100);
  await move(id, 10);
  expect((await stock(id)).cost).toBe(100);
  await move(id, 10, { receiptCost: 200 });
  expect((await stock(id)).cost).toBe(150);
});

test("reversing a priced receipt takes its cost back out of the average (finding 50)", async () => {
  const id = await newPart(100);
  await move(id, 10);
  await move(id, 10, { receiptCost: 200 });
  expect((await stock(id)).cost).toBe(150);
  await move(id, -10, { reversedReceiptCost: 200 });
  expect((await stock(id)).cost).toBe(100);
  expect((await stock(id)).total).toBe(10);
});

test("another organisation's part or location is refused", async () => {
  const other = (await createOrg(db, "stock-moves-other")).id;
  const theirs = await newPart(null, other);
  const theirLocation = (await db.stockLocation.create({ data: { orgId: other, name: "Theirs" } })).id;
  const mine = await newPart();

  expect(await refusal(move(theirs, 1))).toBe("PART_NOT_FOUND");
  expect(await refusal(move(mine, 1, { locationId: theirLocation }))).toBe("LOCATION_NOT_FOUND");
  expect(await refusal(move(mine, 0))).toBe("INVALID_QUANTITY");
});

test("changing the default location leaves exactly one default", async () => {
  const branch = (await db.stockLocation.create({ data: { orgId, name: "New default" } })).id;
  expect(await db.$transaction((tx) => setDefaultStockLocation(tx, orgId, branch))).toBe(true);
  expect(await defaultStockLocationId(db, orgId)).toBe(branch);
  expect(await db.stockLocation.count({ where: { orgId, isDefault: true } })).toBe(1);
});

/**
 * ADR-015: serial numbers move with the stock. At each location the serials in
 * stock never exceed the stock on hand, so a unit with a serial cannot leave
 * without being named. Codes find an item by barcode, pack, SKU or serial.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { codeTaken, findItemByCode } from "@/lib/inventory/item-code";
import { ensureDefaultStockLocation } from "@/lib/inventory/locations";
import { loadSerials } from "@/lib/inventory/serial-list";
import { forgetSerial, parseSerials, recordSerials, SerialRefused, serialsComingBack } from "@/lib/inventory/serials";
import { moveStock, StockRefused } from "@/lib/inventory/stock";
import { createOrg, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let main: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "serials")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  main = await db.$transaction((tx) => ensureDefaultStockLocation(tx, orgId));
});
afterAll(teardownTestDb);

const phone = async (extra: Record<string, unknown> = {}, org = orgId) =>
  (await db.part.create({ data: { orgId: org, sku: `SN-${Date.now()}-${n++}`, name: "Phone", trackSerials: true, ...extra } })).id;
const move = (partId: string, change: number, extra: Record<string, unknown> = {}) =>
  db.$transaction((tx) => moveStock(tx, { orgId, partId, change, userId, ...extra }));
const inStock = async (partId: string) =>
  (await db.itemSerial.findMany({ where: { partId, status: "IN_STOCK" }, orderBy: { serial: "asc" }, select: { serial: true } })).map((r) => r.serial);
const refusal = async (run: Promise<unknown>) => {
  try {
    await run;
    return null;
  } catch (error) {
    if (error instanceof StockRefused || error instanceof SerialRefused) return error.code;
    throw error;
  }
};

test("serials typed in one box are split, tidied and not repeated", () => {
  expect(parseSerials(" ab1 \nAB1, cd 2;\n\n")).toEqual(["AB1", "CD 2"]);
});

test("a unit with a serial cannot leave unnamed, and leaves with the one named", async () => {
  const id = await phone();
  await move(id, 2, { serials: ["a1", "a2"] });
  expect(await inStock(id)).toEqual(["A1", "A2"]);

  expect(await refusal(move(id, -1))).toBe("SERIALS_NEEDED");
  expect(await refusal(move(id, -1, { serials: ["A9"] }))).toBe("SERIAL_NOT_HERE");
  expect(await refusal(move(id, -1, { serials: ["A1", "A2"] }))).toBe("TOO_MANY_SERIALS");
  // Nothing half done by the refusals.
  expect((await db.part.findUniqueOrThrow({ where: { id } })).qtyOnHand).toBe(2);

  await move(id, -1, { serials: ["a1"] });
  expect(await inStock(id)).toEqual(["A2"]);
  const out = await db.partStockTransaction.findFirstOrThrow({ where: { partId: id, type: "OUT" } });
  expect(out.serials).toEqual(["A1"]);
});

test("units without a serial may leave until every unit left has one", async () => {
  const id = await phone();
  await move(id, 3, { serials: ["B1"] });
  await move(id, -2);
  expect(await refusal(move(id, -1))).toBe("SERIALS_NEEDED");
});

test("a serial in stock cannot come in twice; one sold can come back", async () => {
  const id = await phone();
  await move(id, 1, { serials: ["C1"] });
  expect(await refusal(move(id, 1, { serials: ["C1"] }))).toBe("SERIAL_IN_STOCK");
  await move(id, -1, { serials: ["C1"] });
  await move(id, 1, { serials: ["C1"] });
  expect(await inStock(id)).toEqual(["C1"]);
});

test("serials are typed in later only for units that have none", async () => {
  const id = await phone();
  await move(id, 2);
  const record = (serials: string[]) => db.$transaction((tx) => recordSerials(tx, { orgId, partId: id, locationId: main, serials, userId }));
  expect(await record(["D1"])).toBe(1);
  expect(await refusal(record(["D2", "D3"]))).toBe("TOO_MANY_SERIALS");
  const row = await db.itemSerial.findFirstOrThrow({ where: { partId: id, serial: "D1" } });
  expect(await db.$transaction((tx) => forgetSerial(tx, { orgId, partId: id, serialId: row.id }))).toBe("D1");
  // The stock itself did not change.
  expect((await db.part.findUniqueOrThrow({ where: { id } })).qtyOnHand).toBe(2);
});

test("another business cannot use or see the serial", async () => {
  const other = (await createOrg(db, "serials-other")).id;
  const id = await phone();
  await move(id, 1, { serials: ["E1"] });
  expect(await findItemByCode(db, other, "E1")).toBeNull();
  const theirs = await phone({}, other);
  await db.$transaction((tx) => moveStock(tx, { orgId: other, partId: theirs, change: 1, serials: ["E1"] }));
  expect((await findItemByCode(db, orgId, "e1"))?.partId).toBe(id);
});

test("all the units of a transfer come back named; part of them does not", async () => {
  const id = await phone();
  await move(id, 2, { serials: ["F1", "F2"] });
  await move(id, -2, { serials: ["F1", "F2"], source: { type: "TRANSFER", id: "t1" }, serialLink: { transferId: "t1" } });
  expect(await db.itemSerial.count({ where: { partId: id, status: "IN_TRANSIT", transferId: "t1" } })).toBe(2);
  const back = (units: number) => serialsComingBack(db, { orgId, partId: id, units, from: { transferId: "t1" } });
  expect((await back(2)).sort()).toEqual(["F1", "F2"]);
  expect(await back(1)).toEqual([]);
});

test("a code finds the item, then its pack, then its SKU", async () => {
  const id = await phone({ trackSerials: false, barcode: "600123", packBarcode: "600999", packSize: 24, sku: "Soda-1" });
  expect(await findItemByCode(db, orgId, " 600123\n")).toEqual({ partId: id, pack: false, serial: null });
  expect(await findItemByCode(db, orgId, "600999")).toEqual({ partId: id, pack: true, serial: null });
  expect(await findItemByCode(db, orgId, "soda-1")).toEqual({ partId: id, pack: false, serial: null });
  expect(await findItemByCode(db, orgId, "nothing")).toBeNull();
  expect(await codeTaken(db, orgId, { barcode: "600999" })).toContain("already on Phone");
  expect(await codeTaken(db, orgId, { barcode: "600123" }, id)).toBeNull();
  expect(await codeTaken(db, orgId, { barcode: "1", packBarcode: "1" })).not.toBeNull();
});

test("someone limited to a branch sees nothing of another branch's sale", async () => {
  const branch = async (name: string) => (await db.branch.create({ data: { orgId, name } })).id;
  const [one, two] = [await branch("One"), await branch("Two")];
  const partId = await phone();
  await move(partId, 1, { serials: ["BR-1"] });
  const client = await db.client.create({ data: { orgId, fullName: "Private Buyer", phone: "+256700123987" } });
  const sale = await db.sale.create({ data: { orgId, branchId: one, clientId: client.id, saleNumber: `BR-${Date.now()}`, currency: "UGX", subtotal: 1, totalAmount: 1, createdById: userId } });
  const line = await db.saleItem.create({ data: { saleId: sale.id, partId, description: "Phone", quantity: 1, unitPrice: 1, lineTotal: 1 } });
  await db.itemSerial.updateMany({ where: { partId }, data: { status: "SOLD", locationId: null, saleItemId: line.id, outAt: new Date() } });
  const seen = async (viewer: { role: string; branchId: string | null }) => (await loadSerials(db as never, { orgId, partId, viewer, seeClients: true })).rows[0];
  expect((await seen({ role: "OPS", branchId: one })).where).toContain("Private Buyer");
  expect(await seen({ role: "OPS", branchId: two })).toMatchObject({ where: "Sold at another branch", href: null });
  expect((await seen({ role: "ADMIN", branchId: two })).where).toContain("Private Buyer");
});

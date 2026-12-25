/**
 * ADR-015: the lines of an open till sale. Packs, wholesale prices, the branch
 * a sale draws from, serial numbers, and everything going back where it came
 * from when a line or a sale is removed or returned.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { creditLimitMessage, overCreditLimit } from "@/lib/commercial/credit-limit";
import { voidSale } from "@/lib/commercial/void-sale";
import { moveStock } from "@/lib/inventory/stock";
import { addToSale, changeSaleLine, deleteOpenSale, removeSaleLine, SaleRefused, setPaidSaleClient, setSaleClient, type AddToSale } from "@/lib/pos/sale-lines";
import { createOrg, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let branchId: string;
let main: string;
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "sale-lines")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = await mainBranch(db, orgId);
  main = (await db.stockLocation.create({ data: { orgId, name: "Main", branchId, isDefault: true } })).id;
});
afterAll(teardownTestDb);

const uid = () => `${Date.now()}-${n++}`;
const item = async (qty: number, data: Record<string, unknown> = {}, move: Record<string, unknown> = {}) => {
  const id = (await db.part.create({ data: { orgId, sku: `SL-${uid()}`, name: "Soda", sellingPrice: 1000, wholesalePrice: 800, wholesaleMinQty: 12, packName: "Carton", packSize: 24, taxable: false, ...data } })).id;
  await db.$transaction((tx) => moveStock(tx, { orgId, partId: id, change: qty, userId, ...move }));
  return id;
};
const client = (data: Record<string, unknown> = {}) => db.client.create({ data: { orgId, fullName: "Kato", phone: `07${uid()}`, ...data } });
const newSale = async (branch = branchId) => {
  const saleId = (await db.sale.create({ data: { orgId, branchId: branch, saleNumber: `S-${uid()}`, status: "OPEN" } })).id;
  const who = { orgId, userId, saleId, baseCurrency: "UGX" };
  return {
    saleId,
    add: (add: AddToSale) => db.$transaction((tx) => addToSale(tx, who, add)),
    change: (lineId: string, quantity: number, unitPrice: number) => db.$transaction((tx) => changeSaleLine(tx, who, { lineId, description: "Soda", quantity, unitPrice })),
    remove: (lineId: string) => db.$transaction((tx) => removeSaleLine(tx, who, lineId)),
    drop: () => db.$transaction((tx) => deleteOpenSale(tx, who)),
    forClient: (clientId: string | null) => db.$transaction((tx) => setSaleClient(tx, who, clientId)),
    afterPaying: (clientId: string | null, mayReplace = false) => db.$transaction((tx) => setPaidSaleClient(tx, who, clientId, mayReplace)),
    lines: () => db.saleItem.findMany({ where: { saleId }, orderBy: { createdAt: "asc" }, select: { id: true, quantity: true, unitPrice: true, lineTotal: true, saleUomFactor: true, locationId: true, description: true } }),
    total: async () => (await db.sale.findUniqueOrThrow({ where: { id: saleId } })).totalAmount,
  };
};
const onHand = async (id: string) => (await db.part.findUniqueOrThrow({ where: { id } })).qtyOnHand;
const at = async (partId: string, locationId: string) => (await db.partLocationStock.findUnique({ where: { partId_locationId: { partId, locationId } } }))?.qtyOnHand ?? 0;
const said = async (run: Promise<unknown>) => {
  try {
    await run;
    return null;
  } catch (error) {
    if (error instanceof SaleRefused) return error.message;
    throw error;
  }
};

test("scanning the same item again adds to its line, and 12 of them get the wholesale price", async () => {
  const id = await item(50);
  const sale = await newSale();
  for (let i = 0; i < 11; i += 1) await sale.add({ partId: id, quantity: 1 });
  expect(await sale.lines()).toMatchObject([{ quantity: 11, unitPrice: 1000 }]);
  await sale.add({ partId: id, quantity: 1 });
  expect(await sale.lines()).toMatchObject([{ quantity: 12, unitPrice: 800, lineTotal: 9600 }]);
  expect(await sale.total()).toBe(9600);

  const [line] = await sale.lines();
  await sale.change(line.id, 5, line.unitPrice);
  expect(await sale.lines()).toMatchObject([{ quantity: 5, unitPrice: 1000 }]);
  expect(await onHand(id)).toBe(45);
});

test("a carton takes its units from stock and counts towards the wholesale quantity", async () => {
  const id = await item(50);
  const sale = await newSale();
  await sale.add({ partId: id, quantity: 1 });
  await sale.add({ partId: id, quantity: 1, pack: true });
  expect(await sale.lines()).toMatchObject([
    { quantity: 1, unitPrice: 800 },
    { quantity: 1, unitPrice: 19_200, saleUomFactor: 24, description: "Soda, carton of 24" },
  ]);
  expect(await onHand(id)).toBe(25);
  expect(await said(sale.add({ partId: id, quantity: 2, pack: true }))).toContain("Not enough stock");
  expect(await onHand(id)).toBe(25);
});

test("a price may go up but not below the one that applies", async () => {
  const id = await item(50);
  const sale = await newSale();
  expect(await said(sale.add({ partId: id, quantity: 1, unitPrice: 900 }))).toContain("below its minimum");
  await sale.add({ partId: id, quantity: 1, unitPrice: 1500 });
  const [line] = await sale.lines();
  expect(line.unitPrice).toBe(1500);
  expect(await said(sale.change(line.id, 1, 700))).toContain("below its minimum");
});

test("naming a wholesale client reprices the sale, and taking them off puts it back", async () => {
  const id = await item(50);
  const sale = await newSale();
  await sale.add({ partId: id, quantity: 2 });
  await sale.forClient((await client({ wholesale: true })).id);
  expect(await sale.total()).toBe(1600);
  await sale.forClient(null);
  expect(await sale.total()).toBe(2000);
});

test("a branch sells from its own shelf, and a branch without one from the main store", async () => {
  const kampala = (await db.branch.create({ data: { orgId, name: `Kampala ${uid()}` } })).id;
  const jinja = (await db.branch.create({ data: { orgId, name: `Jinja ${uid()}` } })).id;
  const shelf = (await db.stockLocation.create({ data: { orgId, name: "Kampala shelf", branchId: kampala } })).id;
  const id = await item(10);
  await db.$transaction((tx) => moveStock(tx, { orgId, partId: id, change: 3, locationId: shelf }));

  const there = await newSale(kampala);
  await there.add({ partId: id, quantity: 2 });
  expect([await at(id, shelf), await at(id, main)]).toEqual([1, 10]);
  expect(await said(there.add({ partId: id, quantity: 2 }))).toContain("Kampala shelf");
  // Taken off, it goes back to the shelf it left.
  await there.remove((await there.lines())[0].id);
  expect(await at(id, shelf)).toBe(3);

  const elsewhere = await newSale(jinja);
  await elsewhere.add({ partId: id, quantity: 1 });
  expect(await at(id, main)).toBe(9);
  await elsewhere.drop();
  expect(await at(id, main)).toBe(10);
});

test("a serial is sold on its line and comes back when the line, the sale or the goods do", async () => {
  const id = await item(2, { trackSerials: true }, { serials: ["X1", "X2"] });
  const status = async (serial: string) => (await db.itemSerial.findFirstOrThrow({ where: { partId: id, serial } })).status;
  const sale = await newSale();
  expect(await said(sale.add({ partId: id, quantity: 1 }))).toContain("serial numbers");
  await sale.add({ partId: id, quantity: 1, serials: ["X1"] });
  await sale.add({ partId: id, quantity: 1, serials: ["X2"] });
  const [line] = await sale.lines();
  expect(line.quantity).toBe(2);
  expect(await said(sale.change(line.id, 1, line.unitPrice))).toContain("by serial number");
  await sale.remove(line.id);
  expect([await status("X1"), await status("X2")]).toEqual(["IN_STOCK", "IN_STOCK"]);

  await sale.add({ partId: id, quantity: 1, serials: ["X1"] });
  expect(await status("X1")).toBe("SOLD");
  const voided = await db.$transaction((tx) => voidSale(tx, { orgId, userId, baseCurrency: "UGX", saleId: sale.saleId, reason: null }));
  expect(voided.status).toBe("VOIDED");
  expect(await status("X1")).toBe("IN_STOCK");
  expect(await onHand(id)).toBe(2);
});

test("a carton and singles of one product are returned apart when the sale is voided", async () => {
  const id = await item(60);
  const sale = await newSale();
  await sale.add({ partId: id, quantity: 3 });
  await sale.add({ partId: id, quantity: 1, pack: true });
  expect(await onHand(id)).toBe(33);
  await db.$transaction((tx) => voidSale(tx, { orgId, userId, baseCurrency: "UGX", saleId: sale.saleId, reason: null }));
  expect(await onHand(id)).toBe(60);
});

test("a client may owe up to their limit, counting what they owe already", async () => {
  const id = await item(50);
  const kato = await client({ creditLimit: 5000 });
  const first = await newSale();
  await first.add({ partId: id, quantity: 4 });
  await first.forClient(kato.id);
  const check = (adding: number, clientId: string, except?: { saleId: string }) => overCreditLimit({ orgId, baseCurrency: "UGX", clientId, adding, except });
  // A basket nobody has let go on credit is not a debt yet.
  expect(await check(1500, kato.id)).toBeNull();
  await db.sale.update({ where: { id: first.saleId }, data: { creditAt: new Date() } });
  expect(await check(1000, kato.id)).toBeNull();
  const over = await check(1500, kato.id);
  expect(over).toMatchObject({ owed: 4000, over: 500, limit: 5000 });
  expect(creditLimitMessage(over!, "UGX")).toContain("An administrator can allow it.");
  // The sale being checked is not counted twice, and no limit means no refusal.
  expect(await check(4000, kato.id, { saleId: first.saleId })).toBeNull();
  expect(await check(9_000_000, (await client()).id)).toBeNull();
});

test("a sale let go on credit is a debt: it cannot be deleted", async () => {
  const id = await item(5);
  const sale = await newSale();
  await sale.add({ partId: id, quantity: 2 });
  await db.sale.update({ where: { id: sale.saleId }, data: { creditAt: new Date() } });
  expect(await said(sale.drop())).toBeTruthy();
  expect(await db.sale.count({ where: { id: sale.saleId } })).toBe(1);
  expect(await onHand(id)).toBe(3);
  // The sales list offers no delete for one either.
  const list = await Bun.file("app/(app)/pos/page.tsx").text();
  expect(list).toContain("!s.creditAt &&");
  expect(list).toContain("|| sale.creditAt ||");
});

test("someone who may not change prices, or see costs, is held to both", async () => {
  const id = await item(5);
  const unpriced = await item(5, { sellingPrice: null, wholesalePrice: null, wholesaleMinQty: null, unitCost: 700 });
  const { saleId } = await newSale();
  const who = { orgId, userId, saleId, baseCurrency: "UGX", ownPricesOnly: true, hidesCosts: true };
  const add = (line: AddToSale) => db.$transaction((tx) => addToSale(tx, who, line));
  const change = (lineId: string, unitPrice: number) => db.$transaction((tx) => changeSaleLine(tx, who, { lineId, description: "Fitting", quantity: 1, unitPrice }));
  expect(await said(add({ partId: id, quantity: 1, unitPrice: 1200 }))).toContain("not allowed to change prices");
  // The cost is never put on the line for want of a price.
  expect(await said(add({ partId: unpriced, quantity: 1 }))).toBe("Soda has no price. Type one.");
  const { lineId } = await add({ partId: null, description: "Fitting", quantity: 1, unitPrice: 5000 });
  expect(await said(change(lineId, 4000))).toBe("You are not allowed to lower a price.");
  expect(await said(change(lineId, 6000))).toBeNull();
});

test("a client can be named after the sale is paid, at the price already paid", async () => {
  const id = await item(5);
  const sale = await newSale();
  await sale.add({ partId: id, quantity: 1 });
  const buyer = await client({ wholesale: true });
  const other = await client();
  expect(await said(sale.afterPaying(buyer.id))).toBe("The client on this sale can no longer be changed.");

  await db.sale.update({ where: { id: sale.saleId }, data: { status: "PAID", paidAmount: 1000 } });
  await db.receipt.create({ data: { orgId, branchId, receiptNumber: `R-${uid()}`, saleId: sale.saleId, amount: 1000, currency: "UGX" } });
  const elsewhere = await createOrg(db, "sale-lines-other");
  const stranger = await db.client.create({ data: { orgId: elsewhere.id, fullName: "Other", phone: `07${uid()}` } });
  expect(await said(sale.afterPaying(stranger.id))).toBe("That client could not be found.");

  await db.sale.update({ where: { id: sale.saleId }, data: { status: "PARTIALLY_RETURNED", paidAmount: 0 } });
  expect(await said(sale.afterPaying(buyer.id))).toBe("The client on this sale can no longer be changed.");
  await db.sale.update({ where: { id: sale.saleId }, data: { status: "PAID", paidAmount: 1000 } });

  expect(await sale.afterPaying(buyer.id)).toContain("from none to Kato");
  expect(await sale.afterPaying(buyer.id)).toBeNull();
  expect(await sale.lines()).toMatchObject([{ unitPrice: 1000 }]);
  expect(await db.receipt.findFirst({ where: { orgId, saleId: sale.saleId } })).toMatchObject({ clientId: buyer.id });

  expect(await said(sale.afterPaying(other.id))).toBe("This sale already has a client.");
  await sale.afterPaying(null, true);
  expect(await db.sale.findUniqueOrThrow({ where: { id: sale.saleId } })).toMatchObject({ clientId: null });
  expect(await db.receipt.findFirst({ where: { orgId, saleId: sale.saleId } })).toMatchObject({ clientId: null });

  await db.sale.update({ where: { id: sale.saleId }, data: { invoicedAt: new Date() } });
  expect(await said(sale.afterPaying(buyer.id, true))).toBe("The client on this sale can no longer be changed.");
});

/**
 * "Add to inventory" on an invoice: goods sold but never recorded as bought
 * get their purchase, with the supplier and cost added then or later.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { addInvoiceLineToInventory } from "@/lib/commercial/invoice-purchase";
import { linesHoldingDelivery, matchInvoiceLineToStock, MatchRefused, replaceInvoiceLines, unmatchInvoiceLine, voidInvoice } from "@/lib/commercial/invoice-stock";
import { addPurchaseDetails, isUnknownSupplier, needsDetailsWhere, PurchaseRefused, realSuppliers } from "@/lib/inventory/purchase-details";
import { parsePastDate } from "@/lib/inventory/purchase-date";
import { moveStock } from "@/lib/inventory/stock";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let supplierId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "inv-buy")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  supplierId = (await db.supplier.create({ data: { orgId, name: "Sample Computers" } })).id;
});
afterAll(teardownTestDb);

async function sale(description: string, quantity = 1, status = "PAID") {
  const invoice = await db.invoice.create({ data: {
    orgId, branchId: await mainBranch(db, orgId), invoiceNumber: `IB-${Date.now()}-${n++}`, totalAmount: 100 * quantity, invoiceType: "SERVICE", status,
    issuedAt: new Date("2026-09-10"), lines: { create: [{ orgId, sourceType: "Custom", description, quantity, unitPrice: 100, lineTotal: 100 * quantity }] },
  } as never, include: { lines: true } });
  return { invoiceId: invoice.id, lineId: invoice.lines[0].id };
}
const add = (s: { invoiceId: string; lineId: string | null }, name: string, more: Partial<Parameters<typeof addInvoiceLineToInventory>[1]> = {}) =>
  db.$transaction((tx) => addInvoiceLineToInventory(tx, {
    orgId, userId, actor: null, ...s, partId: null, name, supplierId: null, unitCost: null, boughtOn: null, currency: "UGX", poReference: `PO-${n}`, grnNumber: `IB-GRN-${Date.now()}-${n++}`, ...more,
  }));
const cost = (poId: string, unitCost: number | null, supplier: string | null = supplierId) => db.$transaction(async (tx) => {
  const item = await tx.purchaseOrderItem.findFirstOrThrow({ where: { poId } });
  return addPurchaseDetails(tx, { orgId, poId, supplierId: supplier, boughtOn: null, costs: new Map(unitCost === null ? [] : [[item.id, unitCost]]) });
});
const lineOf = (id: string) => db.invoiceLine.findUniqueOrThrow({ where: { id } });
const partNamed = (name: string) => db.part.findFirstOrThrow({ where: { orgId, name } });
const waiting = (poId: string) => db.purchaseOrder.count({ where: { id: poId, orgId, ...needsDetailsWhere } });
async function stocked(name: string, qty: number, unitCost: number) {
  const part = await db.part.create({ data: { orgId, name, sku: `IB-${Date.now()}-${n++}`, unitCost } });
  await db.$transaction((tx) => moveStock(tx, { orgId, partId: part.id, change: qty, reason: "Opening", userId }));
  return part.id;
}

test("with nothing known yet, the purchase is written and waits for its cost", async () => {
  const s = await sale("Dell Tower", 10);
  const done = await add(s, "Dell Tower");
  expect(done).toMatchObject({ taken: 10, complete: false });
  const part = await partNamed("Dell Tower");
  expect([part.qtyOnHand, part.unitCost]).toEqual([0, null]);
  const line = await lineOf(s.lineId);
  expect([line.sourceId, line.stockTakenQty, line.costAtSale]).toEqual([part.id, 10, null]);
  const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id: done.poId }, include: { supplier: true, items: true, goodsReceivedNotes: { include: { items: true } } } });
  expect([po.status, isUnknownSupplier(po.supplier), po.items[0].qtyReceived, po.goodsReceivedNotes[0].items[0].quantity]).toEqual(["RECEIVED", true, 10, 10]);
  // No date is invented: the goods were here by the sale.
  expect([po.orderedAt, po.goodsReceivedNotes[0].receivedAt.toISOString().slice(0, 10)]).toEqual([null, "2026-09-10"]);
  expect(await waiting(done.poId)).toBe(1);
  // The invoice itself is untouched.
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: s.invoiceId } });
  expect([invoice.totalAmount, invoice.status]).toEqual([1000, "PAID"]);

  // Cost first, supplier later: the sale is costed at once, the bill waits.
  expect((await cost(done.poId, 60, null)).complete).toBe(false);
  expect((await lineOf(s.lineId)).costAtSale).toBe(60);
  expect((await partNamed("Dell Tower")).unitCost).toBe(60);
  expect(await cost(done.poId, null)).toMatchObject({ complete: true, supplierName: "Sample Computers", total: 600 });
  const after = await db.purchaseOrder.findUniqueOrThrow({ where: { id: done.poId }, include: { goodsReceivedNotes: { include: { items: true } } } });
  expect([after.supplierId, after.goodsReceivedNotes[0].supplierId, after.goodsReceivedNotes[0].items[0].unitCost]).toEqual([supplierId, supplierId, 60]);
  expect(await waiting(done.poId)).toBe(0);
  await expect(cost(done.poId, 70)).rejects.toBeInstanceOf(PurchaseRefused);
});

test("the one 'not known' supplier is shared, and never offered to pick", async () => {
  await add(await sale("A"), "A");
  await add(await sale("B"), "B");
  const unknown = await db.supplier.findMany({ where: { orgId, name: "Supplier not known" } });
  expect(unknown.map((s) => s.isActive)).toEqual([false]);
});

test("a known cost goes on this sale only: other stock of the item keeps its average", async () => {
  const partId = await stocked("HP 250", 5, 10);
  const s = await sale("HP laptop", 2);
  const done = await add(s, "hp  250", { supplierId, unitCost: 30 });
  expect(done.complete).toBe(true);
  expect((await lineOf(s.lineId)).costAtSale).toBe(30);
  const part = await db.part.findUniqueOrThrow({ where: { id: partId } });
  expect([part.qtyOnHand, part.unitCost]).toEqual([5, 10]);
});

test("a cost added late leaves the average alone when the goods are sold, and joins it when the match was undone", async () => {
  const partId = await stocked("Lenovo X390", 5, 10);
  const average = async () => (await db.part.findUniqueOrThrow({ where: { id: partId } })).unitCost;
  const sold = await sale("Lenovo", 2);
  await cost((await add(sold, "Lenovo X390")).poId, 30);
  expect([await average(), (await lineOf(sold.lineId)).costAtSale]).toEqual([10, 30]);

  const undone = await sale("Lenovo", 2);
  const { poId } = await add(undone, "Lenovo X390");
  await db.$transaction((tx) => unmatchInvoiceLine(tx, { orgId, userId, ...undone }));
  await cost(poId, 24);
  expect(await average()).toBeCloseTo((5 * 10 + 2 * 24) / 7, 1);
  expect((await lineOf(undone.lineId)).costAtSale).toBeNull();
});

test("a line matched again to other stock is not given the purchase's cost", async () => {
  const other = await stocked("JBL Flip", 3, 15);
  const s = await sale("JBL");
  const { poId } = await add(s, "JBL Flip");
  await db.$transaction((tx) => unmatchInvoiceLine(tx, { orgId, userId, ...s }));
  await db.$transaction((tx) => matchInvoiceLineToStock(tx, { orgId, userId, ...s, partId: other }));
  await cost(poId, 99);
  expect((await lineOf(s.lineId)).costAtSale).toBe(15);
});

test("it is refused twice, on void invoices, and for another business's supplier; nothing is left behind", async () => {
  const s = await sale("Once");
  await add(s, "Once");
  await expect(add(s, "Once")).rejects.toBeInstanceOf(MatchRefused);
  await expect(add(await sale("Void one", 1, "VOID"), "Void one")).rejects.toBeInstanceOf(MatchRefused);
  const elsewhere = (await createOrg(db, "inv-buy-other")).id;
  const theirs = (await db.supplier.create({ data: { orgId: elsewhere, name: "Theirs" } })).id;
  await expect(add(await sale("Foreign"), "Foreign thing", { supplierId: theirs, unitCost: 5 })).rejects.toBeInstanceOf(MatchRefused);
  expect(await db.part.count({ where: { orgId, name: "Foreign thing" } })).toBe(0);
  expect(await db.purchaseOrder.count({ where: { orgId: elsewhere } })).toBe(0);
});

test("a billed purchase no longer waits", async () => {
  const { poId } = await add(await sale("Billed"), "Billed");
  await db.supplierBill.create({ data: { orgId, branchId: await mainBranch(db, orgId), billNumber: `IB-B-${Date.now()}`, supplierId, poId, subtotal: 1, totalAmount: 1, createdById: userId } });
  expect(await waiting(poId)).toBe(0);
});

test("the purchase date may be empty, not in the future", () => {
  const now = new Date("2026-12-15T10:00:00Z");
  expect(parsePastDate("", now)).toEqual({ date: null });
  expect(parsePastDate("2026-12-15", now).error).toBeUndefined();
  expect(parsePastDate("2027-01-15", now).error).toContain("future");
  expect(parsePastDate("soon", now).error).toContain("not a date");
});

const undo = (s: { invoiceId: string; lineId: string }) => db.$transaction((tx) => unmatchInvoiceLine(tx, { orgId, userId, ...s }));
const averageOf = async (partId: string) => (await db.part.findUniqueOrThrow({ where: { id: partId } })).unitCost;
const deliveryOf = (poId: string) => db.goodsReceived.findFirstOrThrow({ where: { poId } });

test("undoing a costed purchase puts the goods back at their own cost, so reversing the delivery restores the average", async () => {
  const partId = await stocked("Undo me", 5, 10);
  const s = await sale("Undo me", 2);
  const { poId } = await add(s, "Undo me", { supplierId, unitCost: 30 });
  expect(await averageOf(partId)).toBe(10);
  const grn = await deliveryOf(poId);
  expect((await db.$transaction((tx) => linesHoldingDelivery(tx, orgId, grn.grnNumber))).length).toBe(1);
  await undo(s);
  expect(await averageOf(partId)).toBeCloseTo(110 / 7, 1);
  expect((await db.$transaction((tx) => linesHoldingDelivery(tx, orgId, grn.grnNumber))).length).toBe(0);
  await db.$transaction((tx) => moveStock(tx, { orgId, partId, change: -2, locationId: grn.locationId, reversedReceiptCost: 30, userId }));
  expect(await averageOf(partId)).toBeCloseTo(10, 1);
});

test("a cost corrected after the match was undone moves the average to the right place", async () => {
  const partId = await stocked("Correct me", 5, 10);
  const s = await sale("Correct me", 2);
  const { poId } = await add(s, "Correct me", { unitCost: 30 });
  await undo(s);
  await cost(poId, 24);
  expect(await averageOf(partId)).toBeCloseTo(98 / 7, 1);
});

test("voiding returns the goods to the place and at the cost they came in", async () => {
  const partId = await stocked("Void me", 5, 10);
  const s = await sale("Void me", 2, "ISSUED");
  const { poId } = await add(s, "Void me", { supplierId, unitCost: 30 });
  const grn = await deliveryOf(poId);
  const there = async () => (await db.partLocationStock.findFirst({ where: { partId, locationId: grn.locationId } }))?.qtyOnHand ?? 0;
  const before = await there();
  await db.$transaction((tx) => voidInvoice(tx, { orgId, userId, invoiceId: s.invoiceId }));
  expect([await there(), Math.round(((await averageOf(partId)) ?? 0) * 10)]).toEqual([before + 2, 157]);
});

test("editing the price keeps the purchase tied to the line; changing the quantity is refused", async () => {
  const s = await sale("Edit me", 2, "ISSUED");
  const { poId } = await add(s, "Edit me");
  const partId = (await partNamed("Edit me")).id;
  const { invoiceNumber } = await db.invoice.findUniqueOrThrow({ where: { id: s.invoiceId } });
  const edit = (quantity: number) => db.$transaction((tx) => replaceInvoiceLines(tx, { orgId, userId, invoiceId: s.invoiceId, invoiceNumber, lines: [
    { partId, description: "Edit me", quantity, unitPrice: 150, discountAmount: 0, taxAmount: 0, lineTotal: 150 * quantity },
    { partId: null, description: "Delivery", quantity: 1, unitPrice: 5, discountAmount: 0, taxAmount: 0, lineTotal: 5 },
  ] }));
  await edit(2);
  await cost(poId, 30);
  const line = await lineOf(s.lineId);
  expect([line.unitPrice, line.costAtSale, line.stockTakenQty]).toEqual([150, 30, 2]);
  expect(await db.invoiceLine.count({ where: { invoiceId: s.invoiceId } })).toBe(2);
  await expect(edit(3)).rejects.toBeInstanceOf(MatchRefused);
});

test("the stand-in supplier is left out of supplier lists, and known again whatever its capitals", async () => {
  await add(await sale("Case"), "Case");
  await db.supplier.updateMany({ where: { orgId, name: "Supplier not known" }, data: { name: "Supplier Not Known" } });
  const { poId } = await add(await sale("Case 2"), "Case 2", { unitCost: 5 });
  expect(await waiting(poId)).toBe(1);
  expect((await db.supplier.findMany({ where: { orgId, ...realSuppliers } })).map((s) => s.name)).toEqual(["Sample Computers"]);
});

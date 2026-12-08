/**
 * Voiding or editing an invoice puts back the stock it took, and nothing
 * else (issue #24).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { ensureInvoiceFromQuotation } from "@/lib/commercial/document-workflow";
import { replaceInvoiceLines, voidInvoice, writeInvoiceLinesTakingStock } from "@/lib/commercial/invoice-stock";
import { moveStock, StockRefused } from "@/lib/inventory/stock";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "inv-stock")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function partWith(stock: number, saleUomFactor = 1) {
  const part = await db.part.create({ data: { orgId, name: `Part ${n}`, sku: `IS-${Date.now()}-${n++}`, unitCost: 10, sellingPrice: 25, saleUomFactor } as never });
  if (stock > 0) await db.$transaction((tx) => moveStock(tx, { orgId, partId: part.id, change: stock, reason: "Opening", userId }));
  return part.id;
}
const onHand = async (partId: string) => (await db.part.findUniqueOrThrow({ where: { id: partId } })).qtyOnHand;
const line = (partId: string | null, quantity: number) => ({ partId, description: "Item", quantity, unitPrice: 25, discountAmount: 0, taxAmount: 0, lineTotal: 25 * quantity });

async function goodsInvoice(lines: ReturnType<typeof line>[]) {
  const invoiceNumber = `IS-${Date.now()}-${n++}`;
  const invoice = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceNumber, totalAmount: 100, invoiceType: "MERCHANDISE", status: "ISSUED" } as never });
  await db.$transaction((tx) => writeInvoiceLinesTakingStock(tx, { orgId, invoiceId: invoice.id, invoiceNumber, userId, lines }));
  return { invoiceId: invoice.id, invoiceNumber };
}
const voidIt = (invoiceId: string) => db.$transaction((tx) => voidInvoice(tx, { orgId, invoiceId, userId }));

test("a goods invoice takes stock in base units and snapshots factor and cost", async () => {
  const partId = await partWith(30, 6);
  const { invoiceId } = await goodsInvoice([line(partId, 2), line(null, 1)]);
  expect(await onHand(partId)).toBe(18);
  const lines = await db.invoiceLine.findMany({ where: { invoiceId }, orderBy: { lineTotal: "desc" } });
  const partLine = lines.find((l) => l.sourceId === partId)!;
  expect(partLine.stockTakenQty).toBe(12);
  expect(partLine.saleUomFactor).toBe(6);
  expect(partLine.costAtSale).toBe(10);
  expect(lines.find((l) => l.sourceId === null)!.stockTakenQty).toBe(0);
});

test("too little stock refuses the invoice lines", async () => {
  const partId = await partWith(1);
  await expect(goodsInvoice([line(partId, 3)])).rejects.toBeInstanceOf(StockRefused);
  expect(await onHand(partId)).toBe(1);
});

test("voiding puts back what was taken, once, however many voids arrive", async () => {
  const partId = await partWith(10);
  const { invoiceId } = await goodsInvoice([line(partId, 4)]);
  expect(await onHand(partId)).toBe(6);
  const results = await Promise.all([voidIt(invoiceId), voidIt(invoiceId), voidIt(invoiceId)]);
  expect(results.filter((r) => r.status === "VOIDED").length).toBe(1);
  expect(results.filter((r) => r.status === "ALREADY_VOID").length).toBe(2);
  expect(await onHand(partId)).toBe(10);
});

test("an invoice converted from a quotation takes its goods from stock, and voiding returns them", async () => {
  const partId = await partWith(5);
  const quotation = await db.quotation.create({
    data: {
      orgId, branchId: await mainBranch(db, orgId), quoteNumber: `IS-Q-${Date.now()}-${n++}`, status: "ACCEPTED", subtotal: 50, totalAmount: 50,
      items: { create: [{ partId, description: "Quoted part", quantity: 2, unitPrice: 25, lineTotal: 50 }] },
    } as never,
  });
  const invoice = await db.$transaction((tx) => ensureInvoiceFromQuotation(tx, { orgId, quotationId: quotation.id, currency: "UGX", actorId: userId }));
  expect(await onHand(partId)).toBe(3);
  const lines = await db.invoiceLine.findMany({ where: { invoiceId: invoice!.id } });
  expect(lines.map((l) => [l.stockTakenQty, l.costAtSale])).toEqual([[2, 10]]);

  expect((await voidIt(invoice!.id)).status).toBe("VOIDED");
  expect(await onHand(partId)).toBe(5);
});

test("a quotation for more than is in stock does not convert", async () => {
  const partId = await partWith(1);
  const quotation = await db.quotation.create({
    data: {
      orgId, branchId: await mainBranch(db, orgId), quoteNumber: `IS-Q-${Date.now()}-${n++}`, status: "ACCEPTED", subtotal: 50, totalAmount: 50,
      items: { create: [{ partId, description: "Quoted part", quantity: 2, unitPrice: 25, lineTotal: 50 }] },
    } as never,
  });
  await expect(db.$transaction((tx) => ensureInvoiceFromQuotation(tx, { orgId, quotationId: quotation.id, currency: "UGX", actorId: userId }))).rejects.toBeInstanceOf(StockRefused);
  expect((await db.quotation.findUniqueOrThrow({ where: { id: quotation.id } })).convertedToInvoiceId).toBeNull();
  expect(await onHand(partId)).toBe(1);
});

test("an invoice with money collected is not voided", async () => {
  const partId = await partWith(10);
  const { invoiceId } = await goodsInvoice([line(partId, 1)]);
  await db.invoice.update({ where: { id: invoiceId }, data: { paidAmount: 25 } });
  expect((await voidIt(invoiceId)).status).toBe("HAS_PAYMENTS");
  expect(await onHand(partId)).toBe(9);
  const other = (await createOrg(db, "inv-stock-other")).id;
  expect((await db.$transaction((tx) => voidInvoice(tx, { orgId: other, invoiceId, userId }))).status).toBe("NOT_FOUND");
});

test("an invoice with a credit note, or whose cost has counted, is not voided (finding 48)", async () => {
  const partId = await partWith(10);
  const credited = await goodsInvoice([line(partId, 1)]);
  await db.creditNote.create({
    data: { orgId, branchId: await mainBranch(db, orgId), creditNoteNumber: `IS-CN-${Date.now()}-${n++}`, invoiceId: credited.invoiceId, totalAmount: 25, createdById: userId } as never,
  });
  expect((await voidIt(credited.invoiceId)).status).toBe("HAS_CREDIT_NOTES");

  const counted = await goodsInvoice([line(partId, 1)]);
  await db.invoice.update({ where: { id: counted.invoiceId }, data: { costOfGoodsAt: new Date() } });
  expect((await voidIt(counted.invoiceId)).status).toBe("HAS_CREDIT_NOTES");
  expect(await onHand(partId)).toBe(8);
});

test("editing returns the old lines' stock and takes the new lines'", async () => {
  const a = await partWith(10);
  const b = await partWith(10);
  const { invoiceId, invoiceNumber } = await goodsInvoice([line(a, 4)]);
  await db.$transaction((tx) => replaceInvoiceLines(tx, { orgId, invoiceId, invoiceNumber, userId, lines: [line(a, 1), line(b, 3)] }));
  expect(await onHand(a)).toBe(9);
  expect(await onHand(b)).toBe(7);
  const lines = await db.invoiceLine.findMany({ where: { invoiceId } });
  expect(lines.length).toBe(2);
  expect(lines.every((l) => l.saleUomFactor === 1 && l.costAtSale === 10)).toBe(true);
});

test("editing an invoice that never took stock still takes none", async () => {
  const partId = await partWith(5);
  const invoiceNumber = `IS-${Date.now()}-${n++}`;
  const invoice = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceNumber, totalAmount: 50, invoiceType: "SERVICE", status: "ISSUED" } as never });
  await db.$transaction((tx) => writeInvoiceLinesTakingStock(tx, { orgId, invoiceId: invoice.id, invoiceNumber, userId, lines: [line(partId, 2)], takeStock: false }));
  await db.$transaction((tx) => replaceInvoiceLines(tx, { orgId, invoiceId: invoice.id, invoiceNumber, userId, lines: [line(partId, 3)] }));
  expect(await onHand(partId)).toBe(5);
});

test("only the invoice stock module voids an invoice or moves stock for one", () => {
  for (const file of [
    "app/api/invoices/[id]/actions/route.ts",
    "app/api/invoices/bulk-void/route.ts",
    "app/(app)/documents/invoices/page.tsx",
    "app/(app)/documents/invoices/[id]/page.tsx",
  ]) {
    const source = readFileSync(file, "utf8");
    expect(source).not.toMatch(/moveStock\(/);
    expect(source).not.toMatch(/status: "VOID" \}/);
  }
});

/**
 * Voiding or editing an invoice puts back the stock it took, and nothing
 * else (issue #24).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { ensureInvoiceFromQuotation } from "@/lib/commercial/document-workflow";
import { matchInvoiceLineToStock, MatchRefused, replaceInvoiceLines, unmatchInvoiceLine, voidInvoice, writeInvoiceLinesTakingStock } from "@/lib/commercial/invoice-stock";
import { findLineWithoutSource, invoiceTypeFor } from "@/lib/commercial/invoice-type";
import { loadCostOfGoodsSold } from "@/lib/finance/period-figures";
import { itemForPurchase, newItemNames } from "@/lib/inventory/new-item";
import { moveStock, StockRefused } from "@/lib/inventory/stock";

import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob, mainBranch } from "./helpers";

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

test("a paid-then-unpaid invoice with no stock lines can be voided: no cost counted", async () => {
  const { invoiceId } = await goodsInvoice([line(null, 1)]);
  await db.invoice.update({ where: { id: invoiceId }, data: { costOfGoodsAt: new Date() } });
  expect((await voidIt(invoiceId)).status).toBe("VOIDED");
});

test("a repair invoice whose cost counted is still not voided", async () => {
  const counted = await goodsInvoice([line(null, 1)]);
  const job = await createTestJob(db as never, orgId, userId);
  if (!job) throw new Error("test job not created");
  await db.invoice.update({ where: { id: counted.invoiceId }, data: { costOfGoodsAt: new Date(), invoiceType: "REPAIR", jobId: job.id } as never });
  expect((await voidIt(counted.invoiceId)).status).toBe("HAS_CREDIT_NOTES");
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

const match = (invoiceId: string, lineId: string | null, partId: string, org = orgId) =>
  db.$transaction((tx) => matchInvoiceLineToStock(tx, { orgId: org, invoiceId, userId, lineId, partId }));
const unmatch = (invoiceId: string, lineId: string) => db.$transaction((tx) => unmatchInvoiceLine(tx, { orgId, invoiceId, userId, lineId }));
const lineOf = async (invoiceId: string) => db.invoiceLine.findFirstOrThrow({ where: { invoiceId } });

test("a paid invoice's line matched to stock takes the goods and their cost, and leaves the money alone", async () => {
  const org = (await createOrg(db, "inv-match")).id;
  const part = await db.part.create({ data: { orgId: org, name: "Tab", sku: `M-${Date.now()}`, unitCost: 10, saleUomFactor: 2 } as never });
  await db.$transaction((tx) => moveStock(tx, { orgId: org, partId: part.id, change: 10, reason: "Opening", userId }));
  const paidAt = new Date("2026-10-05T09:00:00Z");
  const october = { start: new Date("2026-10-01T00:00:00Z"), end: new Date("2026-11-01T00:00:00Z") } as Parameters<typeof loadCostOfGoodsSold>[1];
  const invoice = await db.invoice.create({ data: {
    orgId: org, branchId: await mainBranch(db, org), invoiceNumber: `M-${Date.now()}`, totalAmount: 75, paidAmount: 75, invoiceType: "SERVICE", status: "PAID", paidAt, costOfGoodsAt: paidAt,
    lines: { create: [{ orgId: org, sourceType: "Custom", description: "3 tabs", quantity: 3, unitPrice: 25, lineTotal: 75 }] },
  } as never });
  const before = await lineOf(invoice.id);
  expect(await loadCostOfGoodsSold(org, october)).toBe(0);

  await match(invoice.id, before.id, part.id, org);
  expect(await onHand(part.id)).toBe(4);
  const line = await lineOf(invoice.id);
  expect([line.sourceType, line.sourceId, line.saleUomFactor, line.costAtSale, line.stockTakenQty]).toEqual(["Part", part.id, 2, 10, 6]);
  expect([line.description, line.quantity, line.unitPrice, line.lineTotal]).toEqual([before.description, before.quantity, before.unitPrice, before.lineTotal]);
  const after = await db.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
  expect([after.status, after.totalAmount, after.paidAmount, after.invoiceType]).toEqual(["PAID", 75, 75, "MERCHANDISE"]);
  expect(after.paidAt).toEqual(paidAt);
  expect(await loadCostOfGoodsSold(org, october)).toBe(60);
});

test("a line is matched once however many clicks arrive, and the match can be undone", async () => {
  const partId = await partWith(10);
  const { invoiceId } = await goodsInvoice([line(null, 2)]);
  const { id } = await lineOf(invoiceId);
  const results = await Promise.allSettled([match(invoiceId, id, partId), match(invoiceId, id, partId), match(invoiceId, id, partId)]);
  expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
  expect(await onHand(partId)).toBe(8);

  await unmatch(invoiceId, id);
  expect(await onHand(partId)).toBe(10);
  const back = await lineOf(invoiceId);
  expect([back.sourceType, back.sourceId, back.costAtSale, back.stockTakenQty]).toEqual(["Custom", null, null, 0]);
  expect((await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).invoiceType).toBe("MERCHANDISE");
  await expect(unmatch(invoiceId, id)).rejects.toBeInstanceOf(MatchRefused);
});

test("a line that named its item but left stock alone keeps the cost it was sold at", async () => {
  const partId = await partWith(5);
  const { invoiceId } = await goodsInvoice([line(null, 1)]);
  const { id } = await lineOf(invoiceId);
  await db.invoiceLine.update({ where: { id }, data: { sourceType: "Part", sourceId: partId, saleUomFactor: 1, costAtSale: 7 } });
  await match(invoiceId, id, partId);
  expect((await lineOf(invoiceId)).costAtSale).toBe(7);
  expect(await onHand(partId)).toBe(4);

  // Undone, it is as it was: still naming the item, at that cost.
  await unmatch(invoiceId, id);
  const back = await lineOf(invoiceId);
  expect([back.sourceType, back.sourceId, back.costAtSale, back.stockTakenQty]).toEqual(["Part", partId, 7, 0]);
  expect(await onHand(partId)).toBe(5);
});

test("goods sold from stock when the invoice was written cannot be put back by undoing a match", async () => {
  const partId = await partWith(3);
  const { invoiceId } = await goodsInvoice([line(partId, 1)]);
  await expect(unmatch(invoiceId, (await lineOf(invoiceId)).id)).rejects.toBeInstanceOf(MatchRefused);
  expect(await onHand(partId)).toBe(2);
});

test("matching takes from the location that has the goods, and undoing returns them there", async () => {
  const partId = await partWith(0);
  const shop = await db.stockLocation.create({ data: { orgId, name: `Shop ${n++}`, branchId: await mainBranch(db, orgId), isActive: true } as never });
  await db.$transaction((tx) => moveStock(tx, { orgId, partId, change: 2, locationId: shop.id, reason: "Bought", userId }));
  const { invoiceId } = await goodsInvoice([line(null, 2)]);
  const { id } = await lineOf(invoiceId);
  const there = async () => (await db.partLocationStock.findFirstOrThrow({ where: { partId, locationId: shop.id } })).qtyOnHand;
  await match(invoiceId, id, partId);
  expect(await there()).toBe(0);
  await unmatch(invoiceId, id);
  expect(await there()).toBe(2);
});

test("a purchase line typed by hand finds its item by name, or makes one", async () => {
  const first = await db.$transaction((tx) => itemForPurchase(tx, orgId, " Dell  3120 "));
  const second = await db.$transaction((tx) => itemForPurchase(tx, orgId, "dell 3120"));
  expect(second.id).toBe(first.id);
  const two = await db.$transaction(async (tx) => [await itemForPurchase(tx, orgId, "JBL Flip"), await itemForPurchase(tx, orgId, "JBL Go")]);
  expect(two[0].id).not.toBe(two[1].id);
  expect(await newItemNames(db, orgId, ["DELL 3120", "JBL Go", "Brand new"])).toEqual(["Brand new"]);
});

test("an invoice with a total and no lines gets one line for the whole total", async () => {
  const partId = await partWith(1);
  const invoice = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceNumber: `IS-${Date.now()}-${n++}`, totalAmount: 600, paidAmount: 600, status: "PAID", invoiceType: "SERVICE", subject: "Dell 3120" } as never });
  await match(invoice.id, null, partId);
  const lines = await db.invoiceLine.findMany({ where: { invoiceId: invoice.id } });
  expect(lines.map((l) => [l.description, l.quantity, l.lineTotal, l.stockTakenQty])).toEqual([["Dell 3120", 1, 600, 1]]);
  await expect(match(invoice.id, null, partId)).rejects.toBeInstanceOf(MatchRefused);
});

test("matching is refused without the stock, and on void, credited, repair and other people's invoices", async () => {
  const partId = await partWith(1);
  const short = await goodsInvoice([line(null, 2)]);
  await expect(match(short.invoiceId, (await lineOf(short.invoiceId)).id, partId)).rejects.toBeInstanceOf(StockRefused);

  const refusedFor = async (data: object) => {
    const { invoiceId } = await goodsInvoice([line(null, 1)]);
    await db.invoice.update({ where: { id: invoiceId }, data });
    await expect(match(invoiceId, (await lineOf(invoiceId)).id, partId)).rejects.toBeInstanceOf(MatchRefused);
  };
  await refusedFor({ status: "VOID" });
  await refusedFor({ invoiceType: "REPAIR" });

  const credited = await goodsInvoice([line(null, 1)]);
  await db.creditNote.create({ data: { orgId, branchId: await mainBranch(db, orgId), creditNoteNumber: `IS-CN-${Date.now()}-${n++}`, invoiceId: credited.invoiceId, totalAmount: 25, createdById: userId } as never });
  await expect(match(credited.invoiceId, (await lineOf(credited.invoiceId)).id, partId)).rejects.toBeInstanceOf(MatchRefused);

  const other = (await createOrg(db, "inv-match-other")).id;
  const mine = await goodsInvoice([line(null, 1)]);
  const lineId = (await lineOf(mine.invoiceId)).id;
  await expect(match(mine.invoiceId, lineId, partId, other)).rejects.toBeInstanceOf(MatchRefused);
  const theirs = await db.part.create({ data: { orgId: other, name: "Theirs", sku: `T-${Date.now()}`, unitCost: 1 } as never });
  await expect(match(mine.invoiceId, lineId, theirs.id)).rejects.toBeInstanceOf(MatchRefused);
  expect(await onHand(partId)).toBe(1);
});

test("the type follows the lines, and each line says where it comes from", () => {
  expect(invoiceTypeFor({ sellsStock: true })).toBe("MERCHANDISE");
  expect(invoiceTypeFor({ current: "MERCHANDISE", sellsStock: false })).toBe("SERVICE");
  for (const kept of ["REPAIR", "CONTRACT", "OTHER"] as const) expect(invoiceTypeFor({ current: kept, sellsStock: true })).toBe(kept);
  const typed = { description: "Laptop", partId: null };
  expect(findLineWithoutSource([{ description: "Fitting", isService: true }, { description: "SSD", partId: "p" }, typed])).toBe(typed);
  expect(findLineWithoutSource([{ description: "  " }])).toBeUndefined();
});

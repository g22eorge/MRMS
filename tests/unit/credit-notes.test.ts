/**
 * One credit note module: one valuation, one cap, and returned items restock
 * once (issue #28).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { issueCreditNote, receiveReturnedItems } from "@/lib/commercial/credit-notes";
import { moveStock } from "@/lib/inventory/stock";

import { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "credit-notes")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function part(stock: number) {
  const row = await db.part.create({ data: { orgId, name: `CN part ${n}`, sku: `CN-${Date.now()}-${n++}`, unitCost: 10, sellingPrice: 100 } as never });
  if (stock > 0) await db.$transaction((tx) => moveStock(tx, { orgId, partId: row.id, change: stock, reason: "Opening", userId }));
  return row.id;
}
const onHand = async (partId: string) => (await db.part.findUniqueOrThrow({ where: { id: partId } })).qtyOnHand;

/** A paid sale of 2 units at 100 with a 20 discount: billed 180. */
async function discountedSale(partId: string) {
  const sale = await db.sale.create({
    data: {
      orgId, branchId: await mainBranch(db, orgId), saleNumber: `CN-S-${Date.now()}-${n++}`, status: "PAID", currency: "UGX",
      subtotal: 200, discountAmount: 20, totalAmount: 180, paidAmount: 180, createdById: userId,
      items: { create: [{ partId, description: "Bag", quantity: 2, unitPrice: 100, lineTotal: 200, saleUomFactor: 1 }] },
    } as never,
    include: { items: true },
  });
  return { saleId: sale.id, lineId: (sale as unknown as { items: { id: string }[] }).items[0].id };
}

const issue = (saleId: string, returns: { lineId: string; quantity: number | null }[], extra: Record<string, unknown> = {}) =>
  db.$transaction((tx) => issueCreditNote(tx, { orgId, userId, baseCurrency: "UGX", source: { kind: "sale", id: saleId }, reason: "Return", returns, ...extra }));

test("a return on a discounted sale is worth its share of what was billed", async () => {
  const partId = await part(0);
  const { saleId, lineId } = await discountedSale(partId);
  const result = await issue(saleId, [{ lineId, quantity: 1 }]);
  if (result.status !== "ISSUED") throw new Error(result.status);
  // Half the goods, so half of the 180 billed: 90, not the 100 list price.
  expect(result.totalAmount).toBe(90);
  expect((await db.sale.findUniqueOrThrow({ where: { id: saleId } })).status).toBe("PARTIALLY_RETURNED");
});

test("credit notes cannot exceed the bill, even two at once, and over-quantity is refused", async () => {
  const partId = await part(0);
  const { saleId, lineId } = await discountedSale(partId);
  expect((await issue(saleId, [{ lineId, quantity: 3 }])).status).toBe("QUANTITY_OVER");

  const results = await Promise.all([issue(saleId, [{ lineId, quantity: 2 }]), issue(saleId, [{ lineId, quantity: 1 }])]);
  expect(results.filter((r) => r.status === "ISSUED").length).toBe(1);
  // The loser is refused: over the bill, or the sale is already fully returned.
  expect(results.filter((r) => r.status === "OVER_CREDITED" || r.status === "NOT_SETTLED" || r.status === "QUANTITY_OVER").length).toBe(1);
  const credited = await db.creditNote.aggregate({ where: { orgId, saleId }, _sum: { totalAmount: true } });
  expect(credited._sum.totalAmount).toBeLessThanOrEqual(180);
});

test("a second credit note cannot return more units than are left to return", async () => {
  const partId = await part(0);
  const { saleId, lineId } = await discountedSale(partId);
  expect((await issue(saleId, [{ lineId, quantity: 1 }])).status).toBe("ISSUED");
  // One of the two is back already, so two more is over.
  const over = await issue(saleId, [{ lineId, quantity: 2 }]);
  expect(over.status === "QUANTITY_OVER" && over.alreadyReturned).toBe(1);
});

test("returned items go back into stock once, however many times it is submitted", async () => {
  const partId = await part(5);
  const { saleId, lineId } = await discountedSale(partId);
  const result = await issue(saleId, [{ lineId, quantity: null }]);
  if (result.status !== "ISSUED") throw new Error(result.status);
  expect(await onHand(partId)).toBe(5);

  const receive = () => db.$transaction((tx) => receiveReturnedItems(tx, { orgId, userId, creditNoteId: result.creditNoteId }));
  const results = await Promise.all([receive(), receive(), receive()]);
  expect(results.filter((r) => r.status === "RECEIVED").length).toBe(1);
  expect(results.filter((r) => r.status === "ALREADY_RECEIVED").length).toBe(2);
  expect(await onHand(partId)).toBe(7);
});

test("return and receive in one step restocks immediately", async () => {
  const partId = await part(1);
  const { saleId, lineId } = await discountedSale(partId);
  const result = await issue(saleId, [{ lineId, quantity: 1 }], { receivedBack: true });
  expect(result.status).toBe("ISSUED");
  expect(await onHand(partId)).toBe(2);
});

test("an unpaid sale, and another organisation's sale, are refused", async () => {
  const partId = await part(0);
  const { saleId, lineId } = await discountedSale(partId);
  const other = (await createOrg(db, "credit-notes-other")).id;
  const elsewhere = await db.$transaction((tx) =>
    issueCreditNote(tx, { orgId: other, userId, baseCurrency: "UGX", source: { kind: "sale", id: saleId }, reason: "x", returns: [{ lineId, quantity: 1 }] }),
  );
  expect(elsewhere.status).toBe("NOT_FOUND");
  await db.sale.update({ where: { id: saleId }, data: { status: "OPEN", paidAmount: 0 } });
  expect((await issue(saleId, [{ lineId, quantity: 1 }])).status).toBe("NOT_SETTLED");
});

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

test("only the credit notes module writes a credit note or receives its items", () => {
  const all = [...sources("app"), ...sources("lib")];
  const writers = all.filter((file) => /creditNote\.create(Many)?\(/.test(readFileSync(file, "utf8")));
  expect(writers).toEqual(["lib/commercial/credit-notes.ts"]);
  const receivers = all.filter((file) => /itemsReceivedBackAt: new Date\(\)/.test(readFileSync(file, "utf8")));
  expect(receivers).toEqual(["lib/commercial/credit-notes.ts"]);
});

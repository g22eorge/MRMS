/** ADR-015: a shop's dashboard cards count its sales, stock and debts. */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { loadShopCards } from "@/lib/trades/shop-today";
import { tradeWorkspace } from "@/lib/trades/workspace";
import { createOrg, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let branchId: string;
let otherBranch: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "shop-today")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  branchId = (await db.branch.create({ data: { orgId, name: "One" } })).id;
  otherBranch = (await db.branch.create({ data: { orgId, name: "Two" } })).id;
  const part = (name: string, qtyOnHand: number, reorderLevel: number, extra = {}) => db.part.create({ data: { orgId, sku: `ST-${name}`, name, qtyOnHand, reorderLevel, ...extra } });
  await part("Plenty", 50, 5);
  await part("Low", 2, 5);
  await part("Gone", 0, 0);
  await part("Gone too", 0, 5);
  await part("Switched off", 0, 5, { isActive: false });
  const client = (fullName: string, creditLimit: number | null) => db.client.create({ data: { orgId, fullName, phone: `+2567${Math.floor(Math.random() * 1e8)}`, creditLimit } });
  const [big, small] = [await client("Big", 50_000), await client("Small", 50_000)];
  const sale = (extra: Record<string, unknown>) =>
    db.sale.create({ data: { orgId, branchId, saleNumber: `ST-${Math.random()}`, currency: "UGX", subtotal: 10_000, totalAmount: 10_000, createdById: userId, ...extra } });
  await sale({ paidAmount: 10_000, status: "PAID" });
  await sale({ branchId: otherBranch, paidAmount: 10_000, status: "PAID" });
  await sale({ status: "VOID" });
  await sale({ totalAmount: 0, subtotal: 0 });
  await sale({ createdAt: new Date(Date.now() - 3 * 86_400_000), paidAmount: 10_000, status: "PAID" });
  const invoice = (clientId: string, totalAmount: number) =>
    db.invoice.create({ data: { orgId, branchId, clientId, invoiceNumber: `ST-${Math.random()}`, status: "ISSUED", currency: "UGX", totalAmount, createdById: userId } });
  await invoice(small.id, 20_000);
  await invoice(big.id, 90_000);
});
afterAll(teardownTestDb);

const all = new Set(["POS", "INVENTORY", "INVOICING", "PURCHASE_ORDERS"]);
const load = (trade: string, modules = all, branch: { branchId?: string } = {}) =>
  loadShopCards({ orgId, baseCurrency: "UGX", zone: "Africa/Kampala", cards: tradeWorkspace(trade)!.today, modules, branch });
const counts = async (...args: Parameters<typeof load>) => (await load(...args)).map((card) => [card.title, card.count]);

test("a retail shop sees its sales and its stock", async () => {
  expect(await counts("retail")).toEqual([["Sales today", 2], ["Running low", 1], ["Out of stock", 2]]);
  expect(await counts("retail", all, { branchId: otherBranch })).toEqual([["Sales today", 1], ["Running low", 1], ["Out of stock", 2]]);
});

test("a wholesaler sees who owes, biggest first, and who is over the limit", async () => {
  const cards = await load("wholesale");
  expect(cards.map((card) => [card.title, card.count])).toEqual([["Clients who owe", 2], ["Over their credit limit", 1], ["Running low", 1], ["Deliveries to receive", 0]]);
  expect(cards[0].links?.map((link) => link.label)).toEqual(["Big", "Small"]);
});

test("a card whose module is off is left out", async () => {
  expect(await counts("wholesale", new Set(["INVENTORY"]))).toEqual([["Running low", 1]]);
});

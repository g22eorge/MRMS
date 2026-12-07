/**
 * The starting position: entered once, against Owner's Equity, and replaced
 * rather than added to when saved again.
 */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import { isSystemEntryReference } from "@/lib/accounting/post";
import { loadOpeningBalances, saveOpeningBalances, suggestStockValue, type OpeningAmounts } from "@/lib/finance/opening-balances";

import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
});
beforeEach(async () => {
  orgId = (await createOrg(db, `opening-${n++}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

const zero: OpeningAmounts = { till: 0, mobile: 0, bank: 0, stock: 0, loan: 0 };
const day = new Date("2026-12-01T00:00:00.000Z");

const save = (amounts: Partial<OpeningAmounts>, date = day) =>
  db.$transaction((tx) => saveOpeningBalances(tx, { orgId, userId, date, amounts: { ...zero, ...amounts } }));

async function ledger(code: string) {
  const lines = await db.journalLine.findMany({
    where: { journalEntry: { orgId, status: "POSTED" }, account: { code } },
    select: { debit: true, credit: true },
  });
  return lines.reduce((sum, l) => sum + l.debit - l.credit, 0);
}
async function trialDifference() {
  const lines = await db.journalLine.findMany({ where: { journalEntry: { orgId, status: "POSTED" } }, select: { debit: true, credit: true } });
  return lines.reduce((sum, l) => sum + l.debit - l.credit, 0);
}
const tillBalance = async () => (await db.bankAccount.findFirst({ where: { orgId, ledgerCode: "1010" } }))?.currentBalance ?? 0;

test("the starting position balances against Owner's Equity", async () => {
  await save({ till: 200_000, mobile: 50_000, bank: 1_000_000, stock: 400_000, loan: 300_000 });
  expect(await ledger("1010")).toBe(200_000);
  expect(await ledger("1020")).toBe(50_000);
  expect(await ledger("1030")).toBe(1_000_000);
  expect(await ledger("1200")).toBe(400_000);
  expect(await ledger("2400")).toBe(-300_000);
  // Equity is what is owned less what is owed.
  expect(await ledger("3000")).toBe(-(200_000 + 50_000 + 1_000_000 + 400_000 - 300_000));
  expect(await trialDifference()).toBe(0);
});

test("the till, mobile money and bank balances move with it", async () => {
  await save({ till: 200_000 });
  expect(await tillBalance()).toBe(200_000);
});

test("saving again replaces the figures instead of adding to them", async () => {
  await save({ till: 200_000, stock: 400_000 });
  await save({ till: 150_000, stock: 400_000 });
  expect(await ledger("1010")).toBe(150_000);
  expect(await tillBalance()).toBe(150_000);
  expect(await ledger("1200")).toBe(400_000);
  expect(await trialDifference()).toBe(0);

  const position = await loadOpeningBalances(db, orgId);
  expect(position.entered).toBe(true);
  expect(position.amounts.till).toBe(150_000);
  expect(position.amounts.stock).toBe(400_000);
});

test("setting a figure back to zero removes it", async () => {
  await save({ till: 200_000, loan: 100_000 });
  await save({ till: 200_000 });
  expect(await ledger("2400")).toBe(0);
  expect((await loadOpeningBalances(db, orgId)).amounts.loan).toBe(0);
});

test("saving the same figures twice writes nothing new", async () => {
  await save({ bank: 500_000 });
  const before = await db.journalEntry.count({ where: { orgId } });
  const result = await save({ bank: 500_000 });
  expect(result.changed).toBe(0);
  expect(await db.journalEntry.count({ where: { orgId } })).toBe(before);
});

test("a new date moves every figure to it", async () => {
  await save({ bank: 500_000 });
  const later = new Date("2026-12-05T00:00:00.000Z");
  await save({ bank: 500_000 }, later);
  expect((await loadOpeningBalances(db, orgId)).date?.getTime()).toBe(later.getTime());
  expect(await ledger("1030")).toBe(500_000);
});

test("negative figures are refused", async () => {
  await expect(save({ till: -1 })).rejects.toThrow();
});

test("nothing entered reads as not started", async () => {
  const position = await loadOpeningBalances(db, orgId);
  expect(position.entered).toBe(false);
  expect(position.amounts.till).toBe(0);
});

test("opening entries cannot be voided as manual entries", () => {
  expect(isSystemEntryReference("opening:1010")).toBe(true);
  expect(isSystemEntryReference("opening:1010:amend:2")).toBe(true);
});

test("the stock suggestion is quantity times cost of active items", async () => {
  await db.part.create({ data: { orgId, name: "Screen", sku: `s-${n}`, qtyOnHand: 3, unitCost: 50_000 } });
  await db.part.create({ data: { orgId, name: "Battery", sku: `b-${n}`, qtyOnHand: 2, unitCost: 20_000 } });
  await db.part.create({ data: { orgId, name: "Old", sku: `o-${n}`, qtyOnHand: 5, unitCost: 1_000, isActive: false } });
  expect(await suggestStockValue(db, orgId)).toBe(190_000);
});

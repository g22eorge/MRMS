/**
 * Correcting or deleting a recorded payment corrects the ledger and the stored
 * bank or till balance together (issue #25).
 */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { amendPosting, postJournalEntry, postRefund, postSalePayment, reverseJournalEntry, reversePosting } from "@/lib/accounting/post";

import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
});
// A fresh organisation per test: balances start at zero.
beforeEach(async () => {
  orgId = (await createOrg(db, `ledger-amend-${n++}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

/** Stored balance of the tracked account for a ledger code (1010 till, 1020 mobile money). */
async function balance(code: string) {
  return (await db.bankAccount.findFirst({ where: { orgId, ledgerCode: code } }))?.currentBalance ?? 0;
}
/** Net of posted ledger lines on an account code: debits less credits. */
async function ledger(code: string) {
  const lines = await db.journalLine.findMany({
    where: { journalEntry: { orgId, status: "POSTED" }, account: { code } },
    select: { debit: true, credit: true },
  });
  return lines.reduce((sum, l) => sum + l.debit - l.credit, 0);
}
const receive = (reference: string, amount: number, method = "CASH") =>
  db.$transaction((tx) => postSalePayment(tx, { orgId, userId, amount, method, reference, description: "Payment" }));
const amend = (reference: string, amount: number, method = "CASH", kind: "RECEIPT" | "REFUND" = "RECEIPT") =>
  db.$transaction((tx) => amendPosting(tx, { orgId, userId, reference, kind, amount, method }));

test("correcting an amount moves the ledger and the till balance to the new amount", async () => {
  await receive("pay:a", 100);
  expect(await balance("1010")).toBe(100);
  expect(await amend("pay:a", 60)).toBe(true);
  expect(await balance("1010")).toBe(60);
  expect(await ledger("1010")).toBe(60);
  expect(await ledger("4000")).toBe(-60);

  // A second correction works too: each one reverses the entry before it.
  await amend("pay:a", 75);
  expect(await balance("1010")).toBe(75);
  expect(await ledger("1010")).toBe(75);
  expect(await ledger("4000")).toBe(-75);
});

test("changing the channel moves the money between accounts", async () => {
  await receive("pay:b", 80, "CASH");
  await amend("pay:b", 80, "MOBILE_MONEY");
  expect(await balance("1010")).toBe(0);
  expect(await balance("1020")).toBe(80);
  expect(await ledger("1010")).toBe(0);
  expect(await ledger("1020")).toBe(80);
});

test("deleting reverses the entry, every correction, and the balance", async () => {
  await receive("pay:c", 100);
  await amend("pay:c", 40);
  const reversed = await db.$transaction((tx) => reversePosting(tx, { orgId, userId, reference: "pay:c" }));
  expect(reversed).toBe(1);
  expect(await balance("1010")).toBe(0);
  expect(await ledger("1010")).toBe(0);
  expect(await ledger("4000")).toBe(0);
  // Again: nothing left to reverse.
  expect(await db.$transaction((tx) => reversePosting(tx, { orgId, userId, reference: "pay:c" }))).toBe(0);
  expect(await balance("1010")).toBe(0);
});

test("older delta entries are reversed with the payment", async () => {
  await receive("pay:d", 100);
  await db.$transaction((tx) => postJournalEntry(tx, {
    orgId, userId, description: "Receipt amount adjusted", reference: "pay:d:adj:1",
    lines: [{ code: "1000", debit: 20 }, { code: "4000", credit: 20 }],
  }));
  await db.$transaction((tx) => reversePosting(tx, { orgId, userId, reference: "pay:d" }));
  expect(await ledger("1000")).toBe(0);
  expect(await ledger("1010")).toBe(0);
  expect(await ledger("4000")).toBe(0);
});

test("a refund is corrected as money out, and its reversal puts the balance back", async () => {
  await receive("pay:e", 100);
  await db.$transaction((tx) => postRefund(tx, { orgId, userId, amount: 40, method: "CASH", reference: "refund:e" }));
  expect(await balance("1010")).toBe(60);
  await amend("refund:e", 10, "CASH", "REFUND");
  expect(await balance("1010")).toBe(90);
  await db.$transaction((tx) => reversePosting(tx, { orgId, userId, reference: "refund:e" }));
  expect(await balance("1010")).toBe(100);
  expect(await ledger("1010")).toBe(100);
});

test("an entry that never moved a balance does not move one when reversed", async () => {
  // History posted before balances were tracked: a ledger entry, no bank row.
  await db.$transaction((tx) => postJournalEntry(tx, {
    orgId, userId, description: "Old payment", reference: "pay:f",
    lines: [{ code: "1010", debit: 50 }, { code: "4000", credit: 50 }],
  }));
  await receive("pay:g", 30);
  await db.$transaction((tx) => reverseJournalEntry(tx, { orgId, userId, originalReference: "pay:f" }));
  expect(await balance("1010")).toBe(30);
  expect(await ledger("1010")).toBe(30);
});

test("something that never posted is not given an entry by a correction", async () => {
  expect(await amend("pay:never", 25)).toBe(false);
  expect(await db.journalEntry.count({ where: { orgId } })).toBe(0);
});

test("the receipts page corrects the ledger only through the posting module", () => {
  const source = readFileSync("app/(app)/documents/receipts/page.tsx", "utf8");
  expect(source).not.toMatch(/postJournalEntry\(/);
  expect(source).not.toMatch(/:adj:/);
});

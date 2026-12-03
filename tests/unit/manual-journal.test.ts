/**
 * Hand-written journal entries go through the posting module (issue #32):
 * accounts are the organisation's own, numbers come from the shared
 * allocator, and an entry written by the system cannot be voided by hand.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { createManualEntry, ensureCoreAccounts, isSystemEntryReference, postSalePayment, voidManualEntry } from "@/lib/accounting/post";

import { setupTestDb, teardownTestDb, createOrg, createUser } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let otherOrgId = "";
let userId = "";
let accounts: Record<string, string> = {};
let otherAccounts: Record<string, string> = {};

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "manual-journal")).id;
  otherOrgId = (await createOrg(db, "manual-journal-other")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  accounts = await db.$transaction((tx) => ensureCoreAccounts(tx, orgId));
  otherAccounts = await db.$transaction((tx) => ensureCoreAccounts(tx, otherOrgId));
});
afterAll(teardownTestDb);

const codes = () => Object.keys(accounts);
const create = (lines: { accountId: string; debit: number; credit: number }[], reference?: string) =>
  db.$transaction((tx) => createManualEntry(tx, { orgId, userId, date: new Date("2026-06-15T09:00:00Z"), description: "Adjustment", reference, lines }));

test("a balanced entry on the organisation's accounts is saved as a draft with distinct numbers", async () => {
  const [a, b] = codes();
  const lines = [
    { accountId: accounts[a], debit: 500, credit: 0 },
    { accountId: accounts[b], debit: 0, credit: 500 },
  ];
  const first = await create(lines);
  const second = await create(lines);
  if (first.status !== "CREATED" || second.status !== "CREATED") throw new Error("not created");
  expect(first.entryNumber).not.toBe(second.entryNumber);
  const saved = await db.journalEntry.findUniqueOrThrow({ where: { id: first.id }, include: { lines: true } });
  expect(saved.status).toBe("DRAFT");
  expect(saved.lines.length).toBe(2);
});

test("another organisation's account, an unbalanced entry and a system reference are refused", async () => {
  const [a, b] = codes();
  const foreign = await create([
    { accountId: accounts[a], debit: 100, credit: 0 },
    { accountId: otherAccounts[b], debit: 0, credit: 100 },
  ]);
  expect(foreign.status).toBe("UNKNOWN_ACCOUNT");

  const lopsided = await create([
    { accountId: accounts[a], debit: 100, credit: 0 },
    { accountId: accounts[b], debit: 0, credit: 90 },
  ]);
  expect(lopsided.status).toBe("NOT_BALANCED");

  const borrowed = await create(
    [
      { accountId: accounts[a], debit: 100, credit: 0 },
      { accountId: accounts[b], debit: 0, credit: 100 },
    ],
    "pay:abc123",
  );
  expect(borrowed.status).toBe("RESERVED_REFERENCE");
  expect(isSystemEntryReference("INV-2026-0001")).toBe(false);
  expect(isSystemEntryReference("refund:xyz:reversal")).toBe(true);
});

test("voiding a posted manual entry posts its reversal once", async () => {
  const [a, b] = codes();
  const created = await create([
    { accountId: accounts[a], debit: 250, credit: 0 },
    { accountId: accounts[b], debit: 0, credit: 250 },
  ]);
  if (created.status !== "CREATED") throw new Error("not created");
  await db.journalEntry.update({ where: { id: created.id }, data: { status: "POSTED", postedAt: new Date() } });

  const results = await Promise.all([1, 2, 3].map(() =>
    db.$transaction((tx) => voidManualEntry(tx, { orgId, userId, entryId: created.id })).catch(() => ({ status: "ERROR" as const })),
  ));
  expect(results.filter((r) => r.status === "VOIDED").length).toBe(1);
  expect((await db.journalEntry.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("VOID");
  const reversals = await db.journalEntry.findMany({ where: { orgId, reference: `journal-void:${created.id}` }, include: { lines: true } });
  expect(reversals.length).toBe(1);
  expect(reversals[0].lines.find((l) => l.accountId === accounts[a])?.credit).toBe(250);
});

test("an entry written by a payment cannot be voided by hand, or from another organisation", async () => {
  await db.$transaction((tx) => postSalePayment(tx, { orgId, userId, amount: 300, method: "CASH", reference: "pay:test-payment-1", description: "Payment" }));
  const system = await db.journalEntry.findFirstOrThrow({ where: { orgId, reference: "pay:test-payment-1" } });
  const refused = await db.$transaction((tx) => voidManualEntry(tx, { orgId, userId, entryId: system.id }));
  expect(refused.status).toBe("SYSTEM_ENTRY");
  expect((await db.journalEntry.findUniqueOrThrow({ where: { id: system.id } })).status).toBe("POSTED");

  const elsewhere = await db.$transaction((tx) => voidManualEntry(tx, { orgId: otherOrgId, userId, entryId: system.id }));
  expect(elsewhere.status).toBe("NOT_FOUND");
});

test("the journal page writes entries only through the posting module", () => {
  const source = readFileSync("app/(app)/finance/journal/page.tsx", "utf8");
  expect(source).not.toMatch(/journalEntry\.create\(/);
  expect(source).not.toMatch(/maxNumberSequence/);
});

test("report pages do not turn a failed query into a zero", () => {
  for (const file of ["app/(app)/reports/page.tsx", "app/(app)/finance/reports/cash-flow/page.tsx"]) {
    expect(readFileSync(file, "utf8")).not.toMatch(/\.catch\(\(\) =>/);
  }
});

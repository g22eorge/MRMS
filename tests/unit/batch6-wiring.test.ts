/**
 * Batch 6 of the review (owner 2026-12-08): notification switches that now do
 * something, manual journals that move the bank accounts and void cleanly,
 * account codes that keep their meaning, and recurring invoices that carry a
 * rate.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { checkNewAccountCode, createManualEntry, ensureCoreAccounts, mirrorManualEntryCash, voidManualEntry } from "@/lib/accounting/post";
import { recurringInvoiceRate } from "@/lib/commercial/recurring-invoices";
import { loadCashLedgerBalances, loadTrialBalance } from "@/lib/finance/statement-figures";
import { afterJobTransition } from "@/lib/jobs/transition";
import { notifyJobAssigned } from "@/lib/notifications";

import { createOrg, createTestJob, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let admin = "";
let tech = "";
const tag = Math.random().toString(36).slice(2, 8);

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `batch6-${tag}`)).id;
  admin = (await createUser(db, orgId, { role: "ADMIN" })).id;
  tech = (await createUser(db, orgId, { role: "TECHNICIAN_INTERNAL" })).id;
});
afterAll(async () => {
  await db.fxReferenceRate.deleteMany({ where: { source: `test-${tag}` } });
  await teardownTestDb();
});

const notes = (userId: string, type: string) => db.notification.count({ where: { orgId, userId, type: type as never } });

test("a job moved to Awaiting approval tells staff, once per move", async () => {
  const job = await createTestJob(db, orgId, admin);
  if (!job) throw new Error("no job");
  await db.job.update({ where: { id: job.id }, data: { clientBill: 80_000 } });
  await afterJobTransition({ orgId, jobId: job.id, jobNumber: job.jobNumber, from: "DIAGNOSING", to: "AWAITING_APPROVAL", actorUserId: admin, mayNameClient: true });
  expect(await notes(admin, "APPROVAL_NEEDED")).toBe(1);
});

test("Job given to you follows the technician's own switch", async () => {
  const job = await createTestJob(db, orgId, admin);
  if (!job) throw new Error("no job");
  await notifyJobAssigned(orgId, job.id, job.jobNumber, "HP 840", tech);
  expect(await notes(tech, "JOB_ASSIGNED")).toBe(1);
  await db.notificationPreferences.upsert({ where: { userId: tech }, create: { userId: tech, notifyJobAssigned: false }, update: { notifyJobAssigned: false } });
  await notifyJobAssigned(orgId, job.id, job.jobNumber, "HP 840", tech);
  expect(await notes(tech, "JOB_ASSIGNED")).toBe(1);
});

test("an outside technician's price sends Estimate sent in", () => {
  const src = readFileSync("app/(app)/jobs/[id]/actions.ts", "utf8");
  expect(src).toContain("await notifyEstimateSubmitted(orgId, job.id, job.jobNumber,");
});

test("a manual journal on the till moves the till account, and voiding it nets to nothing", async () => {
  const accounts = await db.$transaction((tx) => ensureCoreAccounts(tx, orgId));
  const created = await db.$transaction((tx) =>
    createManualEntry(tx, {
      orgId, userId: admin, date: new Date(), description: "Owner put cash in", reference: null,
      lines: [
        { accountId: accounts["1010"], debit: 50_000, credit: 0 },
        { accountId: accounts["3000"], debit: 0, credit: 50_000 },
      ],
    }),
  );
  if (created.status !== "CREATED") throw new Error(created.status);
  await db.journalEntry.update({ where: { id: created.id }, data: { status: "POSTED", postedAt: new Date() } });
  await db.$transaction((tx) => mirrorManualEntryCash(tx, { orgId, entryId: created.id }));
  // Twice is once.
  await db.$transaction((tx) => mirrorManualEntryCash(tx, { orgId, entryId: created.id }));

  const till = await db.bankAccount.findFirstOrThrow({ where: { orgId, ledgerCode: "1010" } });
  expect(till.currentBalance).toBe(50_000);
  expect((await loadCashLedgerBalances(orgId)).get("1010")).toBe(50_000);

  await db.$transaction(async (tx) => {
    const voided = await voidManualEntry(tx, { orgId, userId: admin, entryId: created.id });
    expect(voided.status).toBe("VOIDED");
    await mirrorManualEntryCash(tx, { orgId, entryId: created.id, reverse: true });
  });
  expect((await db.bankAccount.findUniqueOrThrow({ where: { id: till.id } })).currentBalance).toBe(0);
  // The voided entry and its reversal cancel out; before, the entry was undone twice.
  expect((await loadCashLedgerBalances(orgId)).get("1010") ?? 0).toBe(0);
  const trial = await loadTrialBalance({ orgId, asOf: new Date() });
  expect(trial.rows.find((r) => r.code === "3000")).toBeUndefined();
});

test("the bank page refuses typed lines and deletion on automatic accounts", () => {
  const src = readFileSync("app/(app)/finance/bank/page.tsx", "utf8");
  expect(src).toContain("if (account.ledgerCode) {");
  expect(src).toContain("cannot be deleted");
  expect(src).toContain("currentBalance: ledgerCash.get(a.ledgerCode) ?? 0");
});

test("a code the app posts to keeps its meaning", () => {
  expect(checkNewAccountCode("1010", "EXPENSE")).toEqual({
    ok: false,
    error: "1010 is Cash on Hand (Till), which the app posts to automatically, so it can only be an asset account.",
  });
  expect(checkNewAccountCode("1010", "ASSET")).toEqual({ ok: true, locked: true });
  expect(checkNewAccountCode("4000", "EXPENSE")).toMatchObject({ ok: false });
  expect(checkNewAccountCode("1999", "EXPENSE")).toEqual({ ok: true, locked: false });
});

test("a recurring invoice in another currency takes the day's rate, else its own", async () => {
  await db.organization.update({ where: { id: orgId }, data: { baseCurrency: "KES" } });
  const rate = (currency: string, saved: number | null) =>
    db.$transaction((tx) => recurringInvoiceRate(tx, orgId, { currency, exchangeRateToBase: saved }));

  expect(await rate("KES", 99)).toBeNull();
  // No published rate: the saved one.
  await db.fxReferenceRate.deleteMany({ where: { base: "EUR", quote: "KES" } });
  expect(await rate("EUR", 140)).toBe(140);
  // A fresh published rate wins; a stale one does not.
  await db.fxReferenceRate.create({ data: { base: "EUR", quote: "KES", rate: 151.25, source: `test-${tag}` } });
  expect(await rate("EUR", 140)).toBe(151.25);
  await db.fxReferenceRate.updateMany({ where: { base: "EUR", quote: "KES" }, data: { fetchedAt: new Date(Date.now() - 72 * 3_600_000) } });
  expect(await rate("EUR", 140)).toBe(140);
});

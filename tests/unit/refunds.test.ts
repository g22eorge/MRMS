/**
 * Paying money back goes through one module with one limit (issue #21).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { issueRefund, refundLimitMessage } from "@/lib/commercial/refunds";

import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "refunds")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function invoiceWith(total: number, paid: number) {
  const job = (await createTestJob(db, orgId, userId))!;
  const invoice = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), jobId: job.id, invoiceNumber: `RF-${Date.now()}-${n++}`, totalAmount: total, invoiceType: "SERVICE" } as never });
  if (paid > 0) {
    await db.payment.create({ data: { orgId, branchId: await mainBranch(db, orgId), invoiceId: invoice.id, amount: paid, currency: "UGX", method: "CASH" } as never });
  }
  await db.$transaction((tx) => syncInvoicePaymentState(tx, { orgId, invoiceId: invoice.id, baseCurrency: "UGX", actorUserId: userId }));
  return invoice.id;
}

const refund = (source: { type: "invoice" | "sale" | "creditNote"; id: string }, amount: number, extra: Record<string, unknown> = {}) =>
  db.$transaction((tx) => issueRefund(tx, { orgId, userId, baseCurrency: "UGX", source, amount, method: "CASH", ...extra } as never));

const paidOn = async (invoiceId: string) => (await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).paidAmount;

test("a refund lowers what was paid, posts to the ledger, and cannot exceed what is left", async () => {
  const invoiceId = await invoiceWith(100, 100);
  const first = await refund({ type: "invoice", id: invoiceId }, 60);
  if (first.status !== "ISSUED") throw new Error(first.status);
  expect(await paidOn(invoiceId)).toBe(40);
  expect((await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).status).not.toBe("PAID");
  const entry = await db.journalEntry.findFirst({ where: { orgId, reference: `refund:${first.refundId}` } });
  expect(entry?.totalAmount).toBe(60);

  const second = await refund({ type: "invoice", id: invoiceId }, 60, { method: "BANK_TRANSFER" });
  expect(second.status).toBe("OVER_LIMIT");
  if (second.status === "OVER_LIMIT") {
    expect(second.refundable).toBe(40);
    expect(refundLimitMessage(second)).toContain("40");
  }
  expect(await paidOn(invoiceId)).toBe(40);
});

test("the same refund submitted twice is recorded once", async () => {
  const invoiceId = await invoiceWith(100, 100);
  const first = await refund({ type: "invoice", id: invoiceId }, 30);
  const again = await refund({ type: "invoice", id: invoiceId }, 30);
  expect(first.status).toBe("ISSUED");
  expect(again.status).toBe("DUPLICATE");
  expect(await db.refund.count({ where: { orgId, invoiceId } })).toBe(1);
});

test("two refunds at the same moment cannot both fit under the limit", async () => {
  const invoiceId = await invoiceWith(100, 100);
  const results = await Promise.all([
    refund({ type: "invoice", id: invoiceId }, 70),
    refund({ type: "invoice", id: invoiceId }, 70, { method: "BANK_TRANSFER" }),
  ]);
  expect(results.filter((r) => r.status === "ISSUED").length).toBe(1);
  expect(results.filter((r) => r.status === "OVER_LIMIT").length).toBe(1);
  expect(await paidOn(invoiceId)).toBe(30);
});

test("on a part-paid invoice a credit note pays back only what is in the customer's favour", async () => {
  // Bill 160, paid 100, credit 80: 60 was still owed, so 20 is cash back.
  const invoiceId = await invoiceWith(160, 100);
  const note = await db.creditNote.create({
    data: { orgId, branchId: await mainBranch(db, orgId), invoiceId, creditNoteNumber: `CN-RF-${Date.now()}-${n++}`, currency: "UGX", totalAmount: 80, reason: "Return", createdById: userId } as never,
  });
  const refused = await refund({ type: "creditNote", id: note.id }, 80);
  expect(refused.status).toBe("OVER_LIMIT");
  if (refused.status === "OVER_LIMIT") {
    expect(refused.refundable).toBe(20);
    expect(refused.reason).toBe("BALANCE");
  }
  expect(await db.refund.count({ where: { orgId, creditNoteId: note.id } })).toBe(0);

  const capped = await refund({ type: "creditNote", id: note.id }, 80, { capToRefundable: true });
  if (capped.status !== "ISSUED") throw new Error(capped.status);
  expect(capped.amount).toBe(20);
  expect(capped.invoiceId).toBe(invoiceId);
  expect(await paidOn(invoiceId)).toBe(80);
});

test("an unpaid invoice has nothing to refund, with or without a credit note", async () => {
  const invoiceId = await invoiceWith(100, 0);
  const direct = await refund({ type: "invoice", id: invoiceId }, 10);
  expect(direct.status).toBe("OVER_LIMIT");
  const note = await db.creditNote.create({
    data: { orgId, branchId: await mainBranch(db, orgId), invoiceId, creditNoteNumber: `CN-RF-${Date.now()}-${n++}`, currency: "UGX", totalAmount: 50, reason: "Return", createdById: userId } as never,
  });
  const viaNote = await refund({ type: "creditNote", id: note.id }, 50, { capToRefundable: true });
  expect(viaNote.status).toBe("OVER_LIMIT");
  expect(await db.refund.count({ where: { orgId, invoiceId } })).toBe(0);
});

test("another organisation's document, and a foreign refund without a rate, are refused", async () => {
  const invoiceId = await invoiceWith(100, 100);
  const other = (await createOrg(db, "refunds-other")).id;
  const elsewhere = await db.$transaction((tx) =>
    issueRefund(tx, { orgId: other, userId, baseCurrency: "UGX", source: { type: "invoice", id: invoiceId }, amount: 10, method: "CASH" }),
  );
  expect(elsewhere.status).toBe("NOT_FOUND");
  const noRate = await refund({ type: "invoice", id: invoiceId }, 10, { currency: "USD" });
  expect(noRate.status).toBe("RATE_REQUIRED");
  expect(await paidOn(invoiceId)).toBe(100);
});

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

test("only the refunds module writes a refund", () => {
  const writers = [...sources("app"), ...sources("lib")].filter((file) => /\brefund\.create(Many)?\(/.test(readFileSync(file, "utf8")));
  expect(writers).toEqual(["lib/commercial/refunds.ts"]);
  // The job Billing tab no longer posts a refund as a payment.
  expect(readFileSync("app/(app)/jobs/[id]/actions.ts", "utf8")).not.toMatch(/postRefund\(/);
});

/**
 * One recorder for invoice payments, locked so two payments at once cannot
 * both fit under one balance (issue #27).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { recordInvoicePayment } from "@/lib/commercial/invoice-payments";
import { payRemainingTechnicianCost } from "@/lib/commercial/technician-payouts";

import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "inv-pay")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function invoice(total: number) {
  const job = (await createTestJob(db, orgId, userId))!;
  const row = await db.invoice.create({ data: { orgId, branchId: await mainBranch(db, orgId), jobId: job.id, invoiceNumber: `IP-${Date.now()}-${n++}`, totalAmount: total, invoiceType: "SERVICE" } as never });
  return { invoiceId: row.id, jobId: job.id };
}

const pay = (invoiceId: string, amount: number, extra: Record<string, unknown> = {}) =>
  db.$transaction((tx) => recordInvoicePayment(tx, { orgId, userId, baseCurrency: "UGX", invoiceId, amount, method: "CASH", ...extra } as never));

test("a payment writes its receipt and ledger entry and updates the invoice", async () => {
  const { invoiceId } = await invoice(100);
  const part = await pay(invoiceId, 40);
  if (part.status !== "RECORDED") throw new Error(part.status);
  expect(part.paidAmount).toBe(40);
  expect(part.isPaid).toBe(false);
  expect(await db.receipt.count({ where: { orgId, paymentId: part.paymentId } })).toBe(1);
  expect(await db.journalEntry.count({ where: { orgId, reference: `pay:${part.paymentId}` } })).toBe(1);

  const rest = await pay(invoiceId, 60, { method: "BANK_TRANSFER" });
  if (rest.status !== "RECORDED") throw new Error(rest.status);
  expect(rest.isPaid).toBe(true);
  expect((await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).status).toBe("PAID");
});

test("more than is owed is refused unless the user confirmed it", async () => {
  const { invoiceId } = await invoice(100);
  await pay(invoiceId, 70);
  const over = await pay(invoiceId, 50);
  expect(over.status).toBe("OVER_BALANCE");
  if (over.status === "OVER_BALANCE") expect(over.owed).toBe(30);
  const confirmed = await pay(invoiceId, 50, { allowOverpayment: true });
  expect(confirmed.status).toBe("RECORDED");
});

test("two different payments at the same moment cannot both fit", async () => {
  const { invoiceId } = await invoice(100);
  const results = await Promise.all([pay(invoiceId, 60), pay(invoiceId, 70, { method: "BANK_TRANSFER" })]);
  expect(results.filter((r) => r.status === "RECORDED").length).toBe(1);
  expect(results.filter((r) => r.status === "OVER_BALANCE").length).toBe(1);
  const row = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
  expect(row.paidAmount).toBeLessThanOrEqual(100);
});

test("a double submission is one payment; an adjustment has no receipt", async () => {
  const { invoiceId } = await invoice(100);
  const first = await pay(invoiceId, 25);
  const again = await pay(invoiceId, 25);
  expect(first.status).toBe("RECORDED");
  expect(again.status).toBe("DUPLICATE");
  expect(await db.payment.count({ where: { orgId, invoiceId } })).toBe(1);

  const adjusted = await pay(invoiceId, 10, { kind: "ADJUSTMENT" });
  if (adjusted.status !== "RECORDED") throw new Error(adjusted.status);
  expect(await db.receipt.count({ where: { orgId, paymentId: adjusted.paymentId } })).toBe(0);
  expect(adjusted.paidAmount).toBe(35);
});

test("a void invoice, another organisation's invoice and a foreign payment without a rate are refused", async () => {
  const { invoiceId } = await invoice(100);
  const other = (await createOrg(db, "inv-pay-other")).id;
  const elsewhere = await db.$transaction((tx) =>
    recordInvoicePayment(tx, { orgId: other, userId, baseCurrency: "UGX", invoiceId, amount: 10, method: "CASH" }),
  );
  expect(elsewhere.status).toBe("NOT_FOUND");
  expect((await pay(invoiceId, 10, { currency: "USD" })).status).toBe("RATE_REQUIRED");
  await db.invoice.update({ where: { id: invoiceId }, data: { status: "VOID" } });
  expect((await pay(invoiceId, 10)).status).toBe("NOT_FOUND");
});

test("marking a technician paid twice at once pays the remainder once", async () => {
  const { jobId } = await invoice(100);
  await db.job.update({ where: { id: jobId }, data: { externalTechFee: 50 } });
  const results = await Promise.all([1, 2, 3].map(() =>
    db.$transaction((tx) => payRemainingTechnicianCost(tx, { orgId, jobId, method: "CASH", actorUserId: userId })),
  ));
  expect(results.every((r) => r.ok)).toBe(true);
  const payouts = await db.technicianPayout.findMany({ where: { orgId, jobId } });
  expect(payouts.reduce((sum, p) => sum + p.amount, 0)).toBe(50);
});

test("screens record invoice payments only through the recorder", () => {
  for (const file of [
    "app/api/invoices/add-payment/route.ts",
    "app/(app)/payout-followups/actions.ts",
    "app/(app)/jobs/[id]/actions.ts",
  ]) {
    expect(readFileSync(file, "utf8")).not.toMatch(/payment\.create\(/);
  }
  const receipts = readFileSync("app/(app)/documents/receipts/page.tsx", "utf8");
  expect(receipts).not.toMatch(/payment\.create\(\{ data: \{ orgId, invoiceId/);
});

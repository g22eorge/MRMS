/**
 * A credit note shows as "Outstanding" and offers a refund only for cash it
 * may really hand back. One that wrote off an unpaid invoice brought no money
 * in, so it shows nothing outstanding.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { refundableOnCreditNotes } from "@/lib/commercial/refundable";

import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
let n = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "cn-refundable")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function creditedInvoice(total: number, paid: number, refunded = 0) {
  const branchId = await mainBranch(db, orgId);
  const job = (await createTestJob(db, orgId, userId))!;
  const invoice = await db.invoice.create({ data: { orgId, branchId, jobId: job.id, invoiceNumber: `CNR-${Date.now()}-${n++}`, totalAmount: total, invoiceType: "SERVICE" } as never });
  if (paid > 0) await db.payment.create({ data: { orgId, branchId, invoiceId: invoice.id, amount: paid, currency: "UGX", method: "CASH", createdById: userId } as never });
  const creditNote = await db.creditNote.create({ data: { orgId, branchId, invoiceId: invoice.id, creditNoteNumber: `CNR-CN-${Date.now()}-${n++}`, totalAmount: total, currency: "UGX", reason: "test", createdById: userId } as never });
  if (refunded > 0) await db.refund.create({ data: { orgId, branchId, invoiceId: invoice.id, creditNoteId: creditNote.id, amount: refunded, currency: "UGX", method: "CASH", createdById: userId } as never });
  await db.$transaction((tx) => syncInvoicePaymentState(tx, { orgId, invoiceId: invoice.id, baseCurrency: "UGX", actorUserId: userId }));
  return db.creditNote.findUniqueOrThrow({ where: { id: creditNote.id }, include: { refunds: { select: { amount: true } } } });
}

const refundable = async (cn: Awaited<ReturnType<typeof creditedInvoice>>) =>
  (await refundableOnCreditNotes({ orgId, baseCurrency: "UGX", creditNotes: [cn] })).get(cn.id);

test("a write-off of an unpaid invoice has nothing to refund", async () => {
  expect(await refundable(await creditedInvoice(395_000, 0))).toBe(0);
});

test("a credit on a paid invoice can still be refunded in full", async () => {
  expect(await refundable(await creditedInvoice(100_000, 100_000))).toBe(100_000);
});

test("what was already refunded comes off", async () => {
  expect(await refundable(await creditedInvoice(100_000, 100_000, 30_000))).toBe(70_000);
});

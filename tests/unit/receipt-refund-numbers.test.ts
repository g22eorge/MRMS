/**
 * Receipts and refunds carry the business's running number, taken in the
 * transaction that records the money.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { recordInvoicePayment } from "@/lib/commercial/invoice-payments";
import {
  legacyReceiptReference,
  legacyRefundReference,
  paymentIdStartFromSearch,
  refundDisplayNumber,
  refundIdStartFromSearch,
} from "@/lib/commercial/legacy-references";
import { issueRefund } from "@/lib/commercial/refunds";

import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob, mainBranch } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let n = 0;

type Business = { orgId: string; userId: string; tag: string };
let first: Business;
let second: Business;

async function business(slug: string): Promise<Business> {
  const org = await createOrg(db, slug);
  const user = await createUser(db, org.id, { role: "ADMIN" });
  // No branding row, so the document code is the slug in capitals.
  const row = await db.organization.findUniqueOrThrow({ where: { id: org.id }, select: { slug: true } });
  return { orgId: org.id, userId: user.id, tag: row.slug.toUpperCase() };
}

beforeAll(async () => {
  db = await setupTestDb();
  first = await business("numbers-a");
  second = await business("numbers-b");
});
afterAll(teardownTestDb);

async function invoiceFor(b: Business, total: number) {
  const job = (await createTestJob(db, b.orgId, b.userId))!;
  const invoice = await db.invoice.create({
    data: { orgId: b.orgId, branchId: await mainBranch(db, b.orgId), jobId: job.id, invoiceNumber: `NUM-${Date.now()}-${n++}`, totalAmount: total, invoiceType: "SERVICE" } as never,
  });
  return invoice.id;
}

async function pay(b: Business, invoiceId: string, amount: number, kind: "PAYMENT" | "ADJUSTMENT" = "PAYMENT") {
  const result = await db.$transaction((tx) =>
    recordInvoicePayment(tx, { orgId: b.orgId, userId: b.userId, baseCurrency: "UGX", invoiceId, amount, method: "CASH", kind }),
  );
  if (result.status !== "RECORDED") throw new Error(result.status);
  return result.paymentId;
}

const receiptNumberOf = async (b: Business, paymentId: string) =>
  (await db.receipt.findFirst({ where: { orgId: b.orgId, paymentId }, select: { receiptNumber: true } }))?.receiptNumber ?? null;

async function refund(b: Business, invoiceId: string, amount: number) {
  const result = await db.$transaction((tx) =>
    issueRefund(tx, { orgId: b.orgId, userId: b.userId, baseCurrency: "UGX", source: { type: "invoice", id: invoiceId }, amount, method: "CASH" } as never),
  );
  if (result.status !== "ISSUED") throw new Error(result.status);
  return (await db.refund.findFirstOrThrow({ where: { id: result.refundId, orgId: b.orgId }, select: { id: true, refundNumber: true } }));
}

/** TAG/TYPE/YYYY/MM/NNNN -> its parts. */
function parts(number: string | null) {
  const match = /^(.+)\/([A-Z]+)\/(\d{4})\/(\d{2})\/(\d+)$/.exec(number ?? "");
  if (!match) throw new Error(`not a document number: ${number}`);
  return { tag: match[1], type: match[2], month: `${match[3]}/${match[4]}`, seq: Number(match[5]), digits: match[5].length };
}

test("two payments in one business get consecutive receipt numbers; another business has its own sequence", async () => {
  const invoiceId = await invoiceFor(first, 1000);
  const a = parts(await receiptNumberOf(first, await pay(first, invoiceId, 100)));
  const b = parts(await receiptNumberOf(first, await pay(first, invoiceId, 200)));
  expect(a).toMatchObject({ tag: first.tag, type: "RCT", seq: 1, digits: 4 });
  expect(b).toMatchObject({ tag: first.tag, type: "RCT", month: a.month, seq: 2 });

  const other = parts(await receiptNumberOf(second, await pay(second, await invoiceFor(second, 1000), 100)));
  expect(other).toMatchObject({ tag: second.tag, type: "RCT", seq: 1 });

  // The first business carries on from where it was.
  expect(parts(await receiptNumberOf(first, await pay(first, invoiceId, 300))).seq).toBe(3);
});

test("an adjustment has no receipt and uses no number", async () => {
  const invoiceId = await invoiceFor(first, 1000);
  const before = parts(await receiptNumberOf(first, await pay(first, invoiceId, 110))).seq;
  expect(await receiptNumberOf(first, await pay(first, invoiceId, 120, "ADJUSTMENT"))).toBeNull();
  expect(parts(await receiptNumberOf(first, await pay(first, invoiceId, 130))).seq).toBe(before + 1);
});

test("refunds get consecutive numbers of their own, per business", async () => {
  const invoiceId = await invoiceFor(first, 1000);
  await pay(first, invoiceId, 900);
  const a = parts((await refund(first, invoiceId, 50)).refundNumber);
  const b = parts((await refund(first, invoiceId, 60)).refundNumber);
  expect(a).toMatchObject({ tag: first.tag, type: "RFD", seq: 1, digits: 4 });
  expect(b).toMatchObject({ tag: first.tag, type: "RFD", month: a.month, seq: 2 });

  const otherInvoice = await invoiceFor(second, 1000);
  await pay(second, otherInvoice, 900);
  expect(parts((await refund(second, otherInvoice, 50)).refundNumber)).toMatchObject({ tag: second.tag, type: "RFD", seq: 1 });
});

test("a refund that fails does not use up a number", async () => {
  const invoiceId = await invoiceFor(first, 1000);
  await pay(first, invoiceId, 500);
  const before = parts((await refund(first, invoiceId, 10)).refundNumber).seq;
  await expect(
    db.$transaction(async (tx) => {
      const result = await issueRefund(tx, { orgId: first.orgId, userId: first.userId, baseCurrency: "UGX", source: { type: "invoice", id: invoiceId }, amount: 20, method: "CASH" } as never);
      expect(result.status).toBe("ISSUED");
      throw new Error("the rest of the action failed");
    }),
  ).rejects.toThrow("the rest of the action failed");
  expect(parts((await refund(first, invoiceId, 30)).refundNumber).seq).toBe(before + 1);
});

test("a refund number already in use in the business is stepped over, and two businesses may share a number", async () => {
  const invoiceId = await invoiceFor(first, 1000);
  await pay(first, invoiceId, 700);
  const last = await refund(first, invoiceId, 11);
  const p = parts(last.refundNumber);
  const next = `${p.tag}/RFD/${p.month}/${String(p.seq + 1).padStart(4, "0")}`;
  // The next number reaches the table some other way (an import, a backfill).
  const taken = await refund(first, invoiceId, 12);
  await db.documentSequence.updateMany({ where: { orgId: first.orgId, type: "RFD" }, data: { value: p.seq } });
  expect(taken.refundNumber).toBe(next);
  expect(parts((await refund(first, invoiceId, 13)).refundNumber).seq).toBe(p.seq + 2);

  // The same text in another business is not a clash: the rule is per business.
  const otherInvoice = await invoiceFor(second, 1000);
  await pay(second, otherInvoice, 700);
  const theirs = await refund(second, otherInvoice, 11);
  await db.refund.update({ where: { id: theirs.id }, data: { refundNumber: next } });
  // ...but twice in one business is refused by the database.
  const again = await refund(second, otherInvoice, 12);
  await expect(Promise.resolve(db.refund.update({ where: { id: again.id }, data: { refundNumber: next } }))).rejects.toMatchObject({ code: "P2002" });
});

test("the old printed references still name their record", () => {
  expect(legacyRefundReference("cmx6nq1kz00002lhn3x93n0gv")).toBe("REF-CMX6NQ1K");
  expect(legacyReceiptReference("cmx6nq1kz00002lhn3x93n0gv")).toBe("RCPT-CMX6NQ1K");
  expect(refundIdStartFromSearch(" ref-CMX6NQ1K ")).toBe("cmx6nq1k");
  expect(paymentIdStartFromSearch("RCPT-CMX6NQ1K")).toBe("cmx6nq1k");
  // Not an old reference: an ordinary search, or the other kind.
  expect(refundIdStartFromSearch("RCPT-CMX6NQ1K")).toBeNull();
  expect(paymentIdStartFromSearch("EIS/RCT/2026/12/0001")).toBeNull();
  expect(refundIdStartFromSearch("REF-")).toBeNull();
  // A refund prints its number; one without a number keeps the old reference.
  expect(refundDisplayNumber({ id: "cmx6nq1kz00002lhn3x93n0gv", refundNumber: "EIS/RFD/2026/12/0001" })).toBe("EIS/RFD/2026/12/0001");
  expect(refundDisplayNumber({ id: "cmx6nq1kz00002lhn3x93n0gv", refundNumber: null })).toBe("REF-CMX6NQ1K");
});

test("the refund and receipt lists find a record by its number or its old reference", async () => {
  const invoiceId = await invoiceFor(first, 1000);
  const paymentId = await pay(first, invoiceId, 400);
  const made = await refund(first, invoiceId, 40);

  const byOld = refundIdStartFromSearch(legacyRefundReference(made.id))!;
  const found = await db.refund.findMany({ where: { orgId: first.orgId, id: { startsWith: byOld } }, select: { id: true } });
  expect(found.map((r) => r.id)).toContain(made.id);
  // Never across businesses.
  expect(await db.refund.count({ where: { orgId: second.orgId, id: made.id } })).toBe(0);

  const number = (await receiptNumberOf(first, paymentId))!;
  const byNumber = await db.payment.findMany({ where: { orgId: first.orgId, receipts: { some: { receiptNumber: { contains: number.slice(-12), mode: "insensitive" } } } }, select: { id: true } });
  expect(byNumber.map((p) => p.id)).toContain(paymentId);
  const byOldReceipt = paymentIdStartFromSearch(legacyReceiptReference(paymentId))!;
  expect((await db.payment.findMany({ where: { orgId: first.orgId, id: { startsWith: byOldReceipt } }, select: { id: true } })).map((p) => p.id)).toContain(paymentId);
});

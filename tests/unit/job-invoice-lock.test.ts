/**
 * Lock once invoiced (owner 2026-12-08): an issued repair invoice is not
 * rewritten by downloading, sending or taking a payment; the bill is locked
 * once the job is ready and invoiced; a voided invoice frees its job and its
 * quotation to be invoiced again under a new number.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { ensureInvoiceFromQuotation } from "@/lib/commercial/document-workflow";
import { voidInvoice } from "@/lib/commercial/invoice-stock";
import { issueJobInvoice, jobBillLock } from "@/lib/commercial/job-invoice";
import { prisma } from "@/lib/prisma";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
const tag = Math.random().toString(36).slice(2, 8);

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `invoice-lock-${tag}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function billedJob(bill: number, status = "COMPLETED") {
  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("could not create a test job");
  await db.job.update({ where: { id: job.id }, data: { clientBill: bill, status: status as never } });
  return job.id;
}

const lineIds = async (invoiceId: string) =>
  (await db.invoiceLine.findMany({ where: { invoiceId }, select: { id: true }, orderBy: { id: "asc" } })).map((l) => l.id);

test("issuing again for the same bill leaves the issued invoice and its lines alone", async () => {
  const jobId = await billedJob(120_000);
  const first = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  if (!first.ok) throw new Error(first.error);
  const before = await lineIds(first.invoiceId);
  expect(before.length).toBeGreaterThan(0);

  const again = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  expect(again).toMatchObject({ ok: true, invoiceId: first.invoiceId, created: false });
  expect(await lineIds(first.invoiceId)).toEqual(before);
});

test("the bill is locked once the job is ready and invoiced, not before", async () => {
  const jobId = await billedJob(60_000, "IN_REPAIR");
  expect(await jobBillLock(prisma, orgId, jobId)).toBeNull();

  // A deposit invoice before the job is ready follows the bill.
  const deposit = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  if (!deposit.ok) throw new Error(deposit.error);
  expect(await jobBillLock(prisma, orgId, jobId)).toBeNull();
  await db.job.update({ where: { id: jobId }, data: { clientBill: 75_000, status: "READY_FOR_PICKUP" } });
  await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: deposit.invoiceId }, select: { totalAmount: true } });
  expect(invoice.totalAmount).toBe(75_000);

  expect(await jobBillLock(prisma, orgId, jobId)).toBe(deposit.invoiceNumber);
});

test("voiding a job's invoice frees the job, which is invoiced again under a new number", async () => {
  const jobId = await billedJob(90_000);
  const first = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  if (!first.ok) throw new Error(first.error);

  const voided = await prisma.$transaction((tx) => voidInvoice(tx, { orgId, invoiceId: first.invoiceId, userId }));
  expect(voided.status).toBe("VOIDED");

  const old = await db.invoice.findUniqueOrThrow({ where: { id: first.invoiceId }, select: { jobId: true, status: true, notes: true } });
  expect(old).toMatchObject({ jobId: null, status: "VOID" });
  expect(old.notes).toContain("Voided invoice for job");
  const job = await db.job.findUniqueOrThrow({ where: { id: jobId }, select: { invoiceNumber: true, invoiceIssuedAt: true } });
  expect(job).toEqual({ invoiceNumber: null, invoiceIssuedAt: null });
  expect(await jobBillLock(prisma, orgId, jobId)).toBeNull();

  const second = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  if (!second.ok) throw new Error(second.error);
  expect(second.created).toBe(true);
  expect(second.invoiceNumber).not.toBe(first.invoiceNumber);
});

test("an invoice voided before voiding freed its job is set aside when the job is invoiced", async () => {
  const jobId = await billedJob(30_000);
  const first = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  if (!first.ok) throw new Error(first.error);
  // The old behaviour: VOID, still linked, number still stamped on the job.
  await db.invoice.update({ where: { id: first.invoiceId }, data: { status: "VOID" } });

  const second = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  if (!second.ok) throw new Error(second.error);
  expect(second.created).toBe(true);
  expect(second.invoiceNumber).not.toBe(first.invoiceNumber);
  expect((await db.invoice.findUniqueOrThrow({ where: { id: first.invoiceId }, select: { jobId: true } })).jobId).toBeNull();
});

test("voiding a quotation's invoice lets the quotation be converted again", async () => {
  const branchId = await mainBranch(db, orgId);
  const client = await db.client.create({ data: { orgId, fullName: "Quote Client", phone: `0700${tag}1` } as never });
  const quotation = await db.quotation.create({
    data: {
      orgId,
      branchId,
      clientId: client.id,
      quoteNumber: `Q-${tag}`,
      status: "SENT",
      createdById: userId,
      subtotal: 50_000,
      totalAmount: 50_000,
      items: { create: [{ description: "Service", quantity: 1, unitPrice: 50_000, lineTotal: 50_000 }] },
    } as never,
  });
  const convert = () =>
    prisma.$transaction((tx) => ensureInvoiceFromQuotation(tx, { orgId, quotationId: quotation.id, currency: "UGX", actorId: userId }));

  const first = await convert();
  if (!first) throw new Error("not converted");
  await prisma.$transaction((tx) => voidInvoice(tx, { orgId, invoiceId: first.id, userId }));
  expect((await db.quotation.findUniqueOrThrow({ where: { id: quotation.id }, select: { convertedToInvoiceId: true } })).convertedToInvoiceId).toBeNull();

  const second = await convert();
  if (!second) throw new Error("not converted again");
  expect(second.id).not.toBe(first.id);
  expect(second.status).not.toBe("VOID");
});

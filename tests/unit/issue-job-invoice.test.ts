/**
 * Issue #12: issuing a job's invoice is lib/commercial/job-invoice.ts, not a
 * side effect of rendering its PDF. Downloading, sending, recording a
 * payment and completing a job all issue through issueJobInvoice; the PDF
 * renderer only reads.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { issueJobInvoice } from "@/lib/commercial/job-invoice";
import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let otherOrgId: string;
let userId: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `issue-inv-${Math.random().toString(36).slice(2, 8)}`)).id;
  otherOrgId = (await createOrg(db, `issue-inv-other-${Math.random().toString(36).slice(2, 8)}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function billedJob(bill: number, extra: Record<string, unknown> = {}) {
  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("could not create a test job");
  await db.job.update({ where: { id: job.id }, data: { clientBill: bill, status: "COMPLETED", ...extra } });
  return job.id;
}

test("issuing creates the Invoice from the job and stamps the job with its number", async () => {
  const jobId = await billedJob(150_000);
  const result = await issueJobInvoice({ orgId, jobId, actorUserId: userId });

  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.created).toBe(true);
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: result.invoiceId },
    select: { orgId: true, jobId: true, clientId: true, totalAmount: true, status: true, invoiceNumber: true, currency: true, _count: { select: { lines: true } } },
  });
  const job = await db.job.findUniqueOrThrow({ where: { id: jobId }, select: { clientId: true, invoiceNumber: true, invoiceIssuedAt: true } });
  expect(invoice).toMatchObject({ orgId, jobId, clientId: job.clientId, totalAmount: 150_000, status: "ISSUED", currency: "UGX" });
  expect(invoice._count.lines).toBeGreaterThan(0);
  expect(job.invoiceNumber).toBe(invoice.invoiceNumber);
  expect(job.invoiceIssuedAt).not.toBeNull();
});

test("issuing again updates the same invoice and keeps its number and issue date", async () => {
  const jobId = await billedJob(80_000);
  const first = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  if (!first.ok) throw new Error(first.error);
  const before = await db.invoice.findUniqueOrThrow({ where: { id: first.invoiceId }, select: { issuedAt: true } });

  await db.job.update({ where: { id: jobId }, data: { clientBill: 95_000 } });
  const second = await issueJobInvoice({ orgId, jobId, actorUserId: userId });

  expect(second.ok && second.created).toBe(false);
  expect(second.ok && second.invoiceId).toBe(first.invoiceId);
  expect(second.ok && second.invoiceNumber).toBe(first.invoiceNumber);
  const after = await db.invoice.findUniqueOrThrow({ where: { id: first.invoiceId }, select: { issuedAt: true, totalAmount: true } });
  expect(after.totalAmount).toBe(95_000);
  expect(after.issuedAt.getTime()).toBe(before.issuedAt.getTime());
  expect(await db.invoice.count({ where: { jobId } })).toBe(1);
});

test("a job with nothing to charge gets a PAID invoice", async () => {
  const jobId = await billedJob(0);
  const result = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  if (!result.ok) throw new Error(result.error);
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: result.invoiceId }, select: { status: true } });
  expect(invoice.status).toBe("PAID");
});

test("a number already stamped on the job is the one its invoice gets", async () => {
  const stamped = `TEST/INV/${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
  const jobId = await billedJob(40_000, { invoiceNumber: stamped });
  const result = await issueJobInvoice({ orgId, jobId, actorUserId: userId });
  expect(result.ok && result.invoiceNumber).toBe(stamped);
});

test("a job in another organisation is not found", async () => {
  const jobId = await billedJob(10_000);
  const result = await issueJobInvoice({ orgId: otherOrgId, jobId, actorUserId: userId });
  expect(result).toEqual({ ok: false, error: "Job not found" });
  expect(await db.invoice.count({ where: { jobId } })).toBe(0);
});

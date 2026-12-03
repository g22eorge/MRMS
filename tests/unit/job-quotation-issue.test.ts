/**
 * A repair job's quotation is issued once, by one module, and the renderer
 * only reads (issue #30).
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { issueJobQuotation } from "@/lib/commercial/job-quotation";

import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "job-quote")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function diagnosingJob() {
  const job = (await createTestJob(db, orgId, userId))!;
  await db.job.update({ where: { id: job.id }, data: { status: "DIAGNOSING" } });
  return job.id;
}

test("issuing stores the number and date once, with one audit entry", async () => {
  const jobId = await diagnosingJob();
  const first = await issueJobQuotation({ orgId, jobId, actorUserId: userId });
  if (!first.ok) throw new Error(first.error);
  expect(first.issuedNow).toBe(true);

  const again = await issueJobQuotation({ orgId, jobId, actorUserId: userId });
  if (!again.ok) throw new Error(again.error);
  expect(again.issuedNow).toBe(false);
  expect(again.quotationNumber).toBe(first.quotationNumber);
  expect(again.quotedAt.getTime()).toBe(first.quotedAt.getTime());

  const job = await db.job.findUniqueOrThrow({ where: { id: jobId }, select: { quotationNumber: true, quotedAt: true } });
  expect(job.quotationNumber).toBe(first.quotationNumber);
  expect(await db.auditLog.count({ where: { jobId, action: "QUOTATION_GENERATED" } })).toBe(1);
});

test("issues at the same moment give one number", async () => {
  const jobId = await diagnosingJob();
  const results = await Promise.all([1, 2, 3, 4].map(() => issueJobQuotation({ orgId, jobId, actorUserId: userId })));
  const numbers = new Set(results.map((r) => (r.ok ? r.quotationNumber : "failed")));
  expect(numbers.size).toBe(1);
  expect(numbers.has("failed")).toBe(false);
  expect(await db.auditLog.count({ where: { jobId, action: "QUOTATION_GENERATED" } })).toBe(1);
});

test("a job that is not ready, or belongs to another organisation, is refused", async () => {
  const job = (await createTestJob(db, orgId, userId))!;
  await db.job.update({ where: { id: job.id }, data: { status: "RECEIVED" } });
  expect((await issueJobQuotation({ orgId, jobId: job.id })).ok).toBe(false);

  const other = (await createOrg(db, "job-quote-other")).id;
  const jobId = await diagnosingJob();
  expect((await issueJobQuotation({ orgId: other, jobId })).ok).toBe(false);
  expect((await db.job.findUniqueOrThrow({ where: { id: jobId }, select: { quotationNumber: true } })).quotationNumber).toBeNull();
});

test("the quotation renderer writes nothing", () => {
  const source = readFileSync("lib/pdf/generate-quotation.ts", "utf8");
  expect(source).not.toMatch(/\.(update|updateMany|create|createMany|upsert|delete|deleteMany)\(/);
  expect(source).not.toMatch(/\$transaction|nextDocumentNumber/);
});

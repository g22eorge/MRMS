/**
 * Owner decisions 2026-12-08 on taking jobs in:
 * - a new job charges VAT only when the business says VAT applies by default;
 * - a web request is converted by the one converter, which finds the client
 *   by the number in either form and only fills what the client lacks;
 * - the client gets one "job received" message per visit, and none when the
 *   business has client WhatsApp updates switched off.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { notifyClientJobCreated } from "@/lib/notifications/client-messages";
import { convertRepairRequest } from "@/lib/repair-requests/convert";

import { createOrg, createTestJob, createUser, mainBranch, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId = "";
let userId = "";
const tag = Math.random().toString(36).slice(2, 8);
const digits = String(Math.floor(1_000_000 + Math.random() * 8_999_999));

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `intake-defaults-${tag}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(teardownTestDb);

async function request(phone: string, extra: Record<string, unknown> = {}) {
  return db.repairRequest.create({
    data: {
      orgId,
      branchId: await mainBranch(db, orgId),
      requestNumber: `RR-${tag}-${Math.random().toString(36).slice(2, 7)}`,
      customerName: "amina",
      phone,
      deviceType: "PHONE_ANDROID",
      brand: "HP",
      problemDescription: "No power",
      handoverMethod: "SELF_DROPOFF",
      ...extra,
    } as never,
  });
}

test("a converted request finds the client by the number in either form and fills only blanks", async () => {
  const client = await db.client.create({ data: { orgId, fullName: "Amina Yusuf", phone: `+25677${digits}` } as never });
  const req = await request(`077${digits}`, { email: `amina-${tag}@example.test` });

  const result = await convertRepairRequest({ orgId, requestId: req.id, actorUserId: userId });
  expect(result.status).toBe("CONVERTED");
  if (result.status !== "CONVERTED") return;

  const job = await db.job.findUniqueOrThrow({ where: { id: result.jobId }, select: { clientId: true, vatApplicable: true } });
  expect(job.clientId).toBe(client.id);
  const after = await db.client.findUniqueOrThrow({ where: { id: client.id }, select: { fullName: true, email: true } });
  expect(after).toEqual({ fullName: "Amina Yusuf", email: `amina-${tag}@example.test` });
  expect(result.customerName).toBe("Amina Yusuf");
  expect(await db.client.count({ where: { orgId, phone: { contains: digits } } })).toBe(1);

  // No VAT default set for this business: the job does not charge VAT.
  expect(job.vatApplicable).toBe(false);

  // A second press makes no second job.
  expect((await convertRepairRequest({ orgId, requestId: req.id, actorUserId: userId })).status).toBe("ALREADY_CONVERTED");
});

test("with VAT on by default, a converted request's job charges VAT", async () => {
  await db.documentBrandingSettings.upsert({
    where: { orgId },
    create: { orgId, vatDefaultApplicable: true } as never,
    update: { vatDefaultApplicable: true },
  });
  const req = await request(`078${digits}`);
  const result = await convertRepairRequest({ orgId, requestId: req.id, actorUserId: userId });
  if (result.status !== "CONVERTED") throw new Error(result.status);
  expect((await db.job.findUniqueOrThrow({ where: { id: result.jobId }, select: { vatApplicable: true } })).vatApplicable).toBe(true);
  await db.documentBrandingSettings.update({ where: { orgId }, data: { vatDefaultApplicable: false } });
});

const received = (jobId: string) =>
  db.outboundMessage.findMany({ where: { orgId, jobId, type: "JOB_CREATED" }, select: { body: true } });

test("one job-received message names every job booked in the visit", async () => {
  const first = (await createTestJob(db, orgId, userId))!;
  await notifyClientJobCreated({ orgId, jobId: first.id, jobNumber: "J-1", alsoJobNumbers: ["J-2"], phone: `+25670${digits}`, customerName: "Amina" });
  const rows = await received(first.id);
  expect(rows.length).toBe(1);
  expect(rows[0].body).toContain("J-1");
  expect(rows[0].body).toContain("J-2");
});

test("no job-received message when client WhatsApp updates are off", async () => {
  await db.organization.update({ where: { id: orgId }, data: { clientStatusWhatsApp: false } });
  const job = (await createTestJob(db, orgId, userId))!;
  await notifyClientJobCreated({ orgId, jobId: job.id, jobNumber: "J-3", phone: `+25670${digits}`, customerName: "Amina" });
  expect(await received(job.id)).toEqual([]);
  await db.organization.update({ where: { id: orgId }, data: { clientStatusWhatsApp: true } });
});

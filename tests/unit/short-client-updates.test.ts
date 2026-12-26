/**
 * The short set of client messages (owner, 2026-12-26): received, the price to
 * approve, ready with what is left to pay, and one delay notice. Every other
 * stage is silent, and nothing is said twice.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import type { JobStatus } from "@prisma/client";

import { notifyClientJobCreated, notifyPaymentReceived, notifyStatusChange } from "@/lib/notifications";
import { setMessageProvidersForTests } from "@/lib/notifications/providers";
import { DEFAULT_SHORT_UPDATES, offersShortUpdates, readShortUpdates, statusUpdateKind, storedKinds, type ShortUpdates } from "@/lib/notifications/short-updates";
import { createOrg, createTestJob, createUser, setupTestDb, teardownTestDb } from "./helpers";

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let jobId: string;

// A number of its own for each test: a client is one per number.
let PHONE = "";
let seq = 0;

// Midday in Kampala, inside the sending hours, whenever the test is run.
const NOON = new Date();
NOON.setUTCHours(9, 0, 0, 0);

beforeAll(async () => {
  setSystemTime(NOON);
  db = await setupTestDb();
  setMessageProvidersForTests({
    whatsappConfigFor: async () => ({ businessNumber: "+256700000000", phoneNumberId: "1", accessToken: "x" }) as never,
    sendWhatsAppText: async () => ({ success: true, messageId: crypto.randomUUID() }),
    sendWhatsAppTemplate: async () => ({ success: true, messageId: crypto.randomUUID() }),
    sendWhatsAppPdf: async () => ({ success: true, messageId: crypto.randomUUID() }),
    emailConfigured: () => true,
    sendEmail: async () => ({ success: true, messageId: crypto.randomUUID() }),
    sendSms: async () => ({ success: false, error: "off" }),
  });
  orgId = (await createOrg(db, "short-updates")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(async () => {
  setMessageProvidersForTests(null);
  setSystemTime();
  await teardownTestDb();
});
beforeEach(async () => {
  await db.whatsAppOptOut.deleteMany({ where: { orgId } });
  PHONE = `07720003${String(++seq).padStart(2, "0")}`;
  await setKinds(DEFAULT_SHORT_UPDATES);
  await db.organization.update({ where: { id: orgId }, data: { clientStatusWhatsApp: true } });
  jobId = (await createTestJob(db, orgId, userId))!.id;
  await db.job.update({ where: { id: jobId }, data: { clientBill: 350_000 } });
  const job = await db.job.findUniqueOrThrow({ where: { id: jobId }, select: { clientId: true } });
  await db.client.update({ where: { id: job.clientId }, data: { fullName: "Peter", phone: PHONE, email: "peter@example.com" } });
});

const setKinds = (kinds: Partial<ShortUpdates>) => db.organization.update({ where: { id: orgId }, data: { clientUpdateKinds: { ...DEFAULT_SHORT_UPDATES, ...kinds } } });

/** What the client gets: sent, or waiting for the sending hours. */
async function told() {
  const rows = await db.outboundMessage.findMany({ where: { orgId, jobId, status: { not: "DEAD" } }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ channel: r.channel, type: r.type, body: r.body, label: (JSON.parse(r.templateVars ?? "{}") as { newStatusLabel?: string }).newStatusLabel }));
}

async function walk(...statuses: JobStatus[]) {
  for (let i = 1; i < statuses.length; i++) await notifyStatusChange(orgId, jobId, statuses[i - 1]!, statuses[i]!, "TEST-1", "Peter");
}

describe("a whole repair", () => {
  test("tells the client three things, though it passes six stages", async () => {
    await notifyClientJobCreated({ orgId, jobId, jobNumber: "TEST-1", phone: PHONE, customerName: "Peter" });
    await walk("RECEIVED", "DIAGNOSING", "AWAITING_APPROVAL");
    // The client answers later than ten minutes after, so nothing is merged.
    await db.outboundMessage.updateMany({ where: { orgId, jobId }, data: { status: "SENT" } });
    await db.outboundMessage.updateMany({ where: { orgId, jobId, type: "JOB_CREATED" }, data: { createdAt: new Date(Date.now() - 4 * 3600_000) } });
    await db.outboundMessage.updateMany({ where: { orgId, jobId, type: "JOB_STATUS_UPDATE" }, data: { createdAt: new Date(Date.now() - 3 * 3600_000) } });
    await walk("AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP", "COMPLETED");
    const messages = await told();
    expect(messages.map((m) => m.type)).toEqual(["JOB_CREATED", "JOB_STATUS_UPDATE", "JOB_STATUS_UPDATE"]);
    expect(messages[1]!.label).toBe("Awaiting your approval. Price: UGX 350,000. Reply YES to go ahead");
    expect(messages[2]!.label).toBe("Ready for collection. To pay: UGX 350,000");
    expect(messages.every((m) => m.channel === "WHATSAPP")).toBe(true);
  });

  test("a job completed straight from the bench is told as ready, once", async () => {
    await walk("IN_REPAIR", "COMPLETED");
    const messages = await told();
    expect(messages).toHaveLength(1);
    expect(messages[0]!.label).toBe("Ready for collection. To pay: UGX 350,000");
    expect(messages[0]!.body).not.toContain("Rate your");
  });

  test("a job with no price yet says nothing about money", async () => {
    await db.job.update({ where: { id: jobId }, data: { clientBill: null } });
    await walk("IN_REPAIR", "READY_FOR_PICKUP");
    expect((await told())[0]!.label).toBe("Ready for collection");
  });

  test("a job already paid asks for nothing", async () => {
    await db.job.update({ where: { id: jobId }, data: { clientPaid: true } });
    await walk("IN_REPAIR", "READY_FOR_PICKUP");
    expect((await told())[0]!.label).toBe("Ready for collection. Nothing left to pay");
  });

  test("the silent stages stay silent", async () => {
    await walk("RECEIVED", "DIAGNOSING", "IN_REPAIR", "CLOSED");
    await walk("READY_FOR_PICKUP", "DELIVERED", "COMPLETED");
    expect(await told()).toHaveLength(0);
  });
});

describe("nothing is said twice", () => {
  test("a second wait for a part is silent", async () => {
    await walk("IN_REPAIR", "WAITING_FOR_PARTS");
    await db.outboundMessage.updateMany({ where: { orgId, jobId }, data: { status: "SENT" } });
    await walk("WAITING_FOR_PARTS", "IN_REPAIR", "WAITING_FOR_PARTS");
    const messages = await told();
    expect(messages).toHaveLength(1);
    expect(messages[0]!.label).toBe("Waiting for parts. We will message you when it is ready");
  });

  test("a new price is asked again, the same price is not", async () => {
    await walk("DIAGNOSING", "AWAITING_APPROVAL");
    await db.outboundMessage.updateMany({ where: { orgId, jobId }, data: { status: "SENT", createdAt: new Date(Date.now() - 3600_000) } });
    await walk("DIAGNOSING", "AWAITING_APPROVAL");
    expect(await told()).toHaveLength(1);
    await db.job.update({ where: { id: jobId }, data: { clientBill: 400_000 } });
    await walk("DIAGNOSING", "AWAITING_APPROVAL");
    expect((await told()).map((m) => m.label)).toEqual([
      "Awaiting your approval. Price: UGX 350,000. Reply YES to go ahead",
      "Awaiting your approval. Price: UGX 400,000. Reply YES to go ahead",
    ]);
  });

  test("a price put back is asked again", async () => {
    for (const price of [350_000, 400_000, 350_000]) {
      await db.job.update({ where: { id: jobId }, data: { clientBill: price } });
      await walk("DIAGNOSING", "AWAITING_APPROVAL");
      await db.outboundMessage.updateMany({ where: { orgId, jobId, status: { not: "DEAD" } }, data: { status: "SENT" } });
      setSystemTime(new Date(Date.now() + 20 * 60_000));
    }
    setSystemTime(NOON);
    expect((await told()).filter((m) => m.label?.includes("Price"))).toHaveLength(3);
  });

  test("one still waiting for the morning is dropped when the job moves on", async () => {
    await walk("DIAGNOSING", "AWAITING_APPROVAL");
    await db.outboundMessage.updateMany({ where: { orgId, jobId }, data: { status: "PENDING", nextAttemptAt: new Date(Date.now() + 3600_000) } });
    await walk("AWAITING_APPROVAL", "IN_REPAIR");
    expect(await told()).toHaveLength(0);
  });
});

describe("one channel", () => {
  test("email only for a client who replied STOP", async () => {
    await db.whatsAppOptOut.create({ data: { orgId, phone: `256${PHONE.slice(1)}`, source: "REPLY" } });
    await walk("IN_REPAIR", "READY_FOR_PICKUP");
    const messages = await told();
    expect(messages.map((m) => m.channel)).toEqual(["EMAIL"]);
    expect(messages[0]!.label).toContain("To pay: UGX 350,000");
  });

  test("a stage set to email does not send a second copy", async () => {
    await db.communicationPolicy.deleteMany({ where: { orgId } });
    await db.communicationPolicy.create({ data: { orgId, status: "READY_FOR_PICKUP", emailEnabled: true, nudge1Hours: 24, nudge2Hours: 72 } });
    await walk("IN_REPAIR", "READY_FOR_PICKUP");
    expect((await told()).map((m) => m.channel)).toEqual(["WHATSAPP"]);
    await db.communicationPolicy.deleteMany({ where: { orgId } });
  });
});

describe("the switches", () => {
  test("the main switch off sends nothing at all", async () => {
    await db.organization.update({ where: { id: orgId }, data: { clientStatusWhatsApp: false } });
    await notifyClientJobCreated({ orgId, jobId, jobNumber: "TEST-1", phone: PHONE, customerName: "Peter" });
    await walk("DIAGNOSING", "AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP");
    expect(await told()).toHaveLength(0);
  });

  test("each kind has its own", async () => {
    await setKinds({ received: false, approval: false, ready: false, delay: false });
    await notifyClientJobCreated({ orgId, jobId, jobNumber: "TEST-1", phone: PHONE, customerName: "Peter" });
    await walk("DIAGNOSING", "AWAITING_APPROVAL", "IN_REPAIR", "WAITING_FOR_PARTS", "IN_REPAIR", "READY_FOR_PICKUP");
    expect(await told()).toHaveLength(0);
  });

  test("a payment is thanked, and collecting reminded, only when switched on", async () => {
    const pay = () => notifyPaymentReceived({ orgId, jobId, jobNumber: "TEST-1", amount: 50_000, currency: "UGX", actorName: "Rest" });
    await pay();
    expect(await told()).toHaveLength(0);
    await setKinds({ payment: true, pickupReminder: true });
    await pay();
    await walk("IN_REPAIR", "READY_FOR_PICKUP");
    const types = (await told()).map((m) => m.type).sort();
    expect(types).toEqual(["JOB_STATUS_UPDATE", "JOB_STATUS_UPDATE", "READY_FOR_PICKUP_NUDGE_1"]);
  });

  test("a business that chose nothing tells every stage, as before", async () => {
    await db.$executeRaw`UPDATE "Organization" SET "clientUpdateKinds" = NULL WHERE id = ${orgId}`;
    await walk("RECEIVED", "DIAGNOSING");
    expect((await told()).map((m) => m.label)).toEqual(["Diagnosis"]);
  });
});

test("a trade with its own stages is not offered it", () => {
  expect(offersShortUpdates(null)).toBe(true);
  expect(offersShortUpdates("repair")).toBe(true);
  expect(offersShortUpdates("tailoring")).toBe(false);
});

test("the stored choice reads back, with new kinds at their own start", () => {
  expect(readShortUpdates(null)).toBeNull();
  expect(readShortUpdates("x")).toBeNull();
  expect(readShortUpdates({ received: false })).toEqual({ ...DEFAULT_SHORT_UPDATES, received: false });
  expect(readShortUpdates({ only: false, received: false })).toBeNull();
  expect(storedKinds({ only: false, received: false }).received).toBe(false);
  expect(statusUpdateKind("READY_FOR_PICKUP", "COMPLETED")).toBeNull();
  expect(statusUpdateKind("IN_REPAIR", "COMPLETED")).toBe("ready");
});

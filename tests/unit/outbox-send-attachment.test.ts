/**
 * sendMessage with an attachment: the two PDF paths through the outbox.
 *
 * A job document is rebuilt from the job when it is delivered, so a failure
 * stays retryable. A file built in memory (receipts, statements, credit
 * notes) is not stored, so the outbox sends it once and a failure is final.
 * Before this, the in-memory path wrote and closed its own outbox rows.
 */
import { afterAll, beforeAll, expect, mock, test } from "bun:test";

import * as realWhatsApp from "@/lib/notifications/whatsapp";
import * as realEmail from "@/lib/notifications/email";
import * as realJobCard from "@/lib/pdf/generate-job-card";

let uploadResult: { ok: true; mediaId: string } | { ok: false; error: string } = { ok: true, mediaId: "media.1" };
const uploads: Array<{ content: Buffer; filename: string }> = [];
let docResult: { success: boolean; messageId?: string; error?: string; errorCode?: string } = { success: true, messageId: "wamid.doc" };
const docSends: Array<{ to: string; filename: string; caption: string }> = [];
let emailResult: { success: true; messageId: string } | { success: false; error: string } = { success: true, messageId: "email.doc" };
const emails: Array<{ subject: string; attachments?: Array<{ filename: string; content: Buffer }> }> = [];

mock.module("@/lib/notifications/whatsapp", () => ({
  ...realWhatsApp,
  getWhatsAppConfigForOrg: async () => ({
    businessNumber: "+256700000000",
    provider: "meta",
    accessToken: "test-token-value",
    phoneNumberId: "123456789",
  }),
  uploadWhatsAppMedia: async (content: Buffer, filename: string) => {
    uploads.push({ content, filename });
    return uploadResult;
  },
  sendWhatsAppDocument: async (to: string, _mediaId: string, filename: string, caption: string) => {
    docSends.push({ to, filename, caption });
    return docResult;
  },
}));

mock.module("@/lib/notifications/email", () => ({
  ...realEmail,
  emailIsConfigured: () => true,
  sendEmail: async (input: { subject: string; attachments?: Array<{ filename: string; content: Buffer }> }) => {
    emails.push(input);
    return emailResult;
  },
}));

mock.module("@/lib/pdf/generate-job-card", () => ({
  ...realJobCard,
  generateJobCardBuffer: async () => ({ ok: true, buffer: Buffer.from("%PDF-job-card"), filename: "job-card.pdf" }),
}));

const { sendMessage } = await import("@/lib/notifications/whatsapp-outbox");
const { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let jobId: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "outbox-attach")).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("could not create a test job");
  jobId = job.id;
});
afterAll(teardownTestDb);

const pdf = Buffer.from("%PDF-receipt");

test("an in-memory file goes out over WhatsApp and the row records it", async () => {
  uploadResult = { ok: true, mediaId: "media.1" };
  docResult = { success: true, messageId: "wamid.receipt" };
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: "+256700000301",
    body: "Your receipt is ready",
    type: "JOB_STATUS_UPDATE",
    attachment: { file: { filename: "receipt.pdf", content: pdf } },
  });

  expect(result.status).toBe("SENT");
  expect(uploads.at(-1)?.content.equals(pdf)).toBe(true);
  expect(docSends.at(-1)).toMatchObject({ to: "+256700000301", filename: "receipt.pdf", caption: "Your receipt is ready" });
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("SENT");
  expect(row.templateKey).toBe("WHATSAPP_PDF_DOCUMENT");
  expect(row.providerMessageId).toBe("wamid.receipt");
  expect(row.lockedAt).toBeNull();
});

test("a failed in-memory file is final: the row is DEAD with the provider's error", async () => {
  uploadResult = { ok: true, mediaId: "media.2" };
  docResult = { success: false, error: "WhatsApp API error: 400 bad recipient", errorCode: "131026" };
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: "+256700000302",
    body: "Your statement",
    type: "JOB_STATUS_UPDATE",
    attachment: { file: { filename: "statement.pdf", content: pdf } },
  });

  expect(result.status).toBe("FAILED");
  expect(result.error).toContain("bad recipient");
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("DEAD");
  expect(row.lastErrorCode).toBe("API_ERROR_131026");
  expect(row.attemptCount).toBe(1);
  expect(row.lockedAt).toBeNull();
});

test("an in-memory file goes out as an email attachment", async () => {
  emailResult = { success: true, messageId: "email.receipt" };
  const result = await sendMessage({
    channel: "EMAIL",
    orgId,
    to: "client@example.invalid",
    subject: "Your receipt",
    body: "Attached.",
    type: "JOB_STATUS_UPDATE",
    attachment: { file: { filename: "receipt.pdf", content: pdf } },
  });

  expect(result.status).toBe("SENT");
  const sent = emails.at(-1)!;
  expect(sent.subject).toBe("Your receipt");
  expect(sent.attachments?.[0]?.filename).toBe("receipt.pdf");
  expect(sent.attachments?.[0]?.content.equals(pdf)).toBe(true);
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("SENT");
});

test("a job document is rebuilt from the job and sent", async () => {
  docResult = { success: true, messageId: "wamid.jobcard" };
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: "+256700000303",
    body: "[Job card PDF]",
    type: "STAFF_REPLY",
    jobId,
    attachment: {
      rebuildFromJob: {
        documentKind: "job_card",
        filename: "job-card.pdf",
        caption: "Your job card",
        staffName: "Alex",
        staffRole: "ADMIN",
        staffUserId: userId,
      },
    },
  });

  expect(result.status).toBe("SENT");
  expect(docSends.at(-1)).toMatchObject({ to: "+256700000303", caption: "Your job card" });
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("SENT");
  expect(row.jobId).toBe(jobId);
  expect(JSON.parse(row.templateVars ?? "{}").documentKind).toBe("job_card");
});

test("a failed job document stays retryable", async () => {
  docResult = { success: false, error: "WhatsApp API error: 500 upstream" };
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: "+256700000304",
    body: "[Job card PDF]",
    type: "STAFF_REPLY",
    jobId,
    attachment: {
      rebuildFromJob: {
        documentKind: "job_card",
        filename: "job-card.pdf",
        caption: "Your job card",
        staffName: "Alex",
        staffRole: "ADMIN",
        staffUserId: userId,
      },
    },
  });

  expect(result.status).toBe("FAILED");
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("FAILED");
});

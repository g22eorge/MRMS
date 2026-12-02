/**
 * sendMessage: the one way to send a client WhatsApp or email.
 *
 * It writes the outbox row first, delivers it unless it is scheduled for
 * later, and answers with one result shape. Callers used to queue and then
 * deliver themselves, and two of them (quote follow-ups, invoice reminders)
 * only queued, so their messages waited for the next morning's retry sweep.
 */
import { afterAll, beforeAll, expect, mock, test } from "bun:test";

import * as realWhatsApp from "@/lib/notifications/whatsapp";
import * as realEmail from "@/lib/notifications/email";

let waResult: { success: boolean; messageId?: string; error?: string; errorCode?: string } = { success: true, messageId: "wamid.ok" };
let waCalls = 0;
let emailResult: { success: true; messageId: string } | { success: false; error: string } = { success: true, messageId: "email.ok" };
let emailCalls = 0;

mock.module("@/lib/notifications/whatsapp", () => ({
  ...realWhatsApp,
  getWhatsAppConfigForOrg: async () => ({
    businessNumber: "+256700000000",
    provider: "meta",
    accessToken: "test-token-value",
    phoneNumberId: "123456789",
  }),
  sendCustomWhatsAppMessage: async () => {
    waCalls += 1;
    return waResult;
  },
}));

mock.module("@/lib/notifications/email", () => ({
  ...realEmail,
  emailIsConfigured: () => true,
  sendEmail: async () => {
    emailCalls += 1;
    return emailResult;
  },
}));

const { sendMessage } = await import("@/lib/notifications/whatsapp-outbox");
const { setupTestDb, teardownTestDb, createOrg } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "outbox-send")).id;
});
afterAll(teardownTestDb);

test("a WhatsApp message is written and delivered at once", async () => {
  waResult = { success: true, messageId: "wamid.1" };
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: "+256700000201",
    body: "Your device is ready",
    type: "ADMIN_TEST",
    reminderStage: "DUE",
  });

  expect(result.status).toBe("SENT");
  expect(result.outboxId).toBeTruthy();
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("SENT");
  expect(row.channel).toBe("WHATSAPP");
  expect(row.providerMessageId).toBe("wamid.1");
  expect(row.reminderStage).toBe("DUE");
  expect(row.orgId).toBe(orgId);
});

test("a provider failure is reported and the row stays retryable", async () => {
  waResult = { success: false, error: "WhatsApp API error: 500 upstream" };
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: "+256700000202",
    body: "Reminder",
    type: "ADMIN_TEST",
  });

  expect(result.status).toBe("FAILED");
  expect(result.error).toContain("upstream");
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("FAILED");
  expect(row.attemptCount).toBe(1);
  expect(row.lastError).toContain("upstream");
});

test("onFailure 'dead' closes a failed row so the retry sweep cannot send it later", async () => {
  waResult = { success: false, error: "WhatsApp API error: 500 upstream" };
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: "+256700000203",
    body: "Campaign",
    type: "CAMPAIGN_MESSAGE",
    onFailure: "dead",
  });

  expect(result.status).toBe("FAILED");
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("DEAD");
  expect(row.lastError).toContain("upstream");
});

test("a message for later is queued and not sent now", async () => {
  const before = waCalls;
  const sendAt = new Date(Date.now() + 6 * 60 * 60 * 1000);
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: "+256700000204",
    body: "Still waiting for collection",
    type: "ADMIN_TEST",
    sendAt,
  });

  expect(result.status).toBe("QUEUED");
  expect(waCalls).toBe(before);
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("PENDING");
  expect(row.attemptCount).toBe(0);
  expect(row.nextAttemptAt.getTime()).toBe(sendAt.getTime());
});

test("an email is written with its subject and delivered at once", async () => {
  emailResult = { success: true, messageId: "email.1" };
  const before = emailCalls;
  const result = await sendMessage({
    channel: "EMAIL",
    orgId,
    to: "client@example.invalid",
    subject: "Your quotation",
    body: "Please find the details below.",
    type: "ADMIN_TEST",
  });

  expect(result.status).toBe("SENT");
  expect(emailCalls).toBe(before + 1);
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId! } });
  expect(row.status).toBe("SENT");
  expect(row.channel).toBe("EMAIL");
  expect(row.subject).toBe("Your quotation");
});

test("an email failure is reported with the provider's error", async () => {
  emailResult = { success: false, error: "Resend rejected the sender" };
  const result = await sendMessage({
    channel: "EMAIL",
    orgId,
    to: "client2@example.invalid",
    subject: "Reminder",
    body: "Balance due",
    type: "ADMIN_TEST",
  });

  expect(result.status).toBe("FAILED");
  expect(result.error).toContain("Resend rejected");
});

test("a preview is written for the outbox page and never sent", async () => {
  const before = waCalls;
  const result = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to: "+256700000205",
    body: "Invoice INV-1 is due today",
    type: "INVOICE_REMINDER",
    reminderStage: "DUE",
    preview: true,
  });

  expect(result.status).toBe("PREVIEW");
  expect(waCalls).toBe(before);
  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id: result.outboxId } });
  expect(row.status).toBe("PREVIEW");
  expect(row.attemptCount).toBe(0);
});

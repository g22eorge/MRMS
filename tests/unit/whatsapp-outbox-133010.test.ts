/**
 * Meta's 133010 ("Account not registered") is the business's own number not
 * being registered, not the recipient. A row that hits it must stay retryable,
 * so messages go out once the number is registered again. It used to be
 * marked DEAD on the first attempt as "client not on WhatsApp".
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { setMessageProvidersForTests } from "@/lib/notifications/providers";

let sendResult: { success: boolean; messageId?: string; error?: string; errorCode?: string } = { success: false };

const restoreProviders = setMessageProvidersForTests({
  whatsappConfigFor: async () => ({
    businessNumber: "+256700000000",
    provider: "meta",
    accessToken: "test-token-value",
    phoneNumberId: "123456789",
  }),
  sendWhatsAppText: async () => sendResult,
});

const { deliverOutboundMessage, sendMessage } = await import("@/lib/notifications/whatsapp-outbox");
const { setupTestDb, teardownTestDb, createOrg } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "wa-133010")).id;
});
afterAll(async () => {
  restoreProviders();
  await teardownTestDb();
});

/** A PENDING row that is due now, not yet attempted. */
async function newRow(to: string) {
  // Written for later so sendMessage does not deliver it; then made due.
  const { outboxId } = await sendMessage({
    channel: "WHATSAPP",
    orgId,
    to,
    body: "Your device is ready",
    type: "ADMIN_TEST",
    sendAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  await db.outboundMessage.update({ where: { id: outboxId }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
  return outboxId;
}

test("an Account-not-registered error is kept for retry, not marked dead", async () => {
  sendResult = {
    success: false,
    errorCode: "133010",
    error: 'WhatsApp API error: 400 {"error":{"message":"(#133010) Account not registered","code":133010}}',
  };
  const id = await newRow("+256700000101");
  await deliverOutboundMessage(id);

  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id } });
  expect(row.status).toBe("FAILED");
  expect(row.lastErrorCode).toBe("API_ERROR_133010");
  expect(row.attemptCount).toBe(1);
});

test("the same row sends once the number is registered again", async () => {
  sendResult = {
    success: false,
    errorCode: "133010",
    error: 'WhatsApp API error: 400 {"error":{"message":"(#133010) Account not registered","code":133010}}',
  };
  const id = await newRow("+256700000102");
  await deliverOutboundMessage(id);

  // The retry is due (as when the retry job picks it up after the backoff).
  await db.outboundMessage.update({ where: { id }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
  sendResult = { success: true, messageId: "wamid.test" };
  await deliverOutboundMessage(id);

  const row = await db.outboundMessage.findUniqueOrThrow({ where: { id } });
  expect(row.status).toBe("SENT");
  expect(row.lastErrorCode).toBeNull();
});

test("a shared PDF the outbox can't rebuild is closed with its original error", async () => {
  let called = false;
  sendResult = { success: true, messageId: "should-not-send" };
  const row = await db.outboundMessage.create({
    data: {
      channel: "WHATSAPP",
      status: "FAILED",
      type: "JOB_STATUS_UPDATE",
      to: "+256700000103",
      body: "Invoice INV-1",
      templateKey: "WHATSAPP_PDF_DOCUMENT",
      templateVars: null,
      provider: "meta",
      jobId: null,
      orgId,
      attemptCount: 1,
      lastError: "Media upload failed: 400 (#133010) Account not registered",
      nextAttemptAt: new Date(Date.now() - 1000),
    },
    select: { id: true },
  });
  const res = await deliverOutboundMessage(row.id);
  called = "sent" in res;

  const after = await db.outboundMessage.findUniqueOrThrow({ where: { id: row.id } });
  expect(called).toBe(false);
  expect(after.status).toBe("DEAD");
  expect(after.lastError).toContain("133010");
  expect(after.lastError).not.toContain("Missing jobId");
});

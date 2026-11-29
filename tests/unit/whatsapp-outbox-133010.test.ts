/**
 * Meta's 133010 ("Account not registered") is the business's own number not
 * being registered, not the recipient. A row that hits it must stay retryable,
 * so messages go out once the number is registered again. It used to be
 * marked DEAD on the first attempt as "client not on WhatsApp".
 */
import { afterAll, beforeAll, expect, mock, test } from "bun:test";

import * as realWhatsApp from "@/lib/notifications/whatsapp";

let sendResult: { success: boolean; messageId?: string; error?: string; errorCode?: string } = { success: false };

mock.module("@/lib/notifications/whatsapp", () => ({
  ...realWhatsApp,
  getWhatsAppConfigForOrg: async () => ({
    businessNumber: "+256700000000",
    provider: "meta",
    accessToken: "test-token-value",
    phoneNumberId: "123456789",
  }),
  sendCustomWhatsAppMessage: async () => sendResult,
}));

const { deliverOutboundMessage, enqueueWhatsAppMessage } = await import("@/lib/notifications/whatsapp-outbox");
const { setupTestDb, teardownTestDb, createOrg } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "wa-133010")).id;
});
afterAll(teardownTestDb);

async function newRow(to: string) {
  await enqueueWhatsAppMessage({ orgId, to, body: "Your device is ready", type: "ADMIN_TEST" });
  const row = await db.outboundMessage.findFirst({ where: { orgId, to }, orderBy: { createdAt: "desc" } });
  return row!.id;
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

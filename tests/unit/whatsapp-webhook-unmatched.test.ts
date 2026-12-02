/**
 * Issue #16: an inbound WhatsApp on a business number that matches no
 * organisation is not stored. It used to be written with orgId null, where
 * no org's staff could ever see it, holding a client's number and text.
 */
import crypto from "node:crypto";

import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

import * as realOrgConfig from "@/lib/org-whatsapp-config";

let ownedOrgId = "";
mock.module("@/lib/org-whatsapp-config", () => ({
  ...realOrgConfig,
  findOrgIdByWhatsAppPhoneNumberId: async (phoneNumberId: string) => (phoneNumberId === "PNID-OWNED" ? ownedOrgId : null),
}));

const { POST } = await import("@/app/api/webhooks/whatsapp/route");
const { setupTestDb, teardownTestDb, createOrg } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
const run = Math.random().toString(36).slice(2, 10);

beforeAll(async () => {
  db = await setupTestDb();
  ownedOrgId = (await createOrg(db, `wa-inbound-${run}`)).id;
});
afterAll(teardownTestDb);

function inbound(phoneNumberId: string, wamid: string) {
  return {
    metadata: { phone_number_id: phoneNumberId },
    messages: [{ id: wamid, from: "256772000123", timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "Is my laptop ready?" } }],
  };
}

test("a message on an owned number is stored under that org; one on an unknown number is not", async () => {
  const owned = `wamid.owned.${run}`;
  const unknown = `wamid.unknown.${run}`;
  const payload = { entry: [{ changes: [{ value: inbound("PNID-OWNED", owned) }, { value: inbound("PNID-NOBODY", unknown) }] }] };

  // Signed the way Meta signs it, so the route's signature check passes
  // whether or not this environment sets an app secret.
  const body = JSON.stringify(payload);
  const secret = "test-webhook-secret";
  process.env.WHATSAPP_WEBHOOK_APP_SECRET = secret;
  const signature = "sha256=" + crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");
  const res = await POST(
    new NextRequest("http://localhost/api/webhooks/whatsapp", { method: "POST", body, headers: { "x-hub-signature-256": signature } }),
  );
  const json = await res.json();

  expect(res.status).toBe(200);
  expect(json.inboundStored).toBe(1);
  expect(json.inboundUnmatched).toBe(1);

  const stored = await db.inboundMessage.findUnique({ where: { wamid: owned }, select: { orgId: true, body: true } });
  expect(stored).toEqual({ orgId: ownedOrgId, body: "Is my laptop ready?" });
  expect(await db.inboundMessage.findUnique({ where: { wamid: unknown } })).toBeNull();
});

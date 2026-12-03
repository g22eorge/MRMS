/**
 * A staff reply in the portal is announced to the customer: WhatsApp when
 * there is a phone number, otherwise email, through the outbox and linked to
 * the job.
 */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import { notifyClientOfPortalReply } from "@/lib/notifications/portal-reply";
import { setMessageProvidersForTests } from "@/lib/notifications/providers";
import { setupTestDb, teardownTestDb, createOrg, createUser, createTestJob } from "./helpers";

let waOk = true;
let waCalls = 0;
let emailCalls = 0;
const restoreProviders = setMessageProvidersForTests({
  whatsappConfigFor: async () => ({ businessNumber: "+256700000000", provider: "meta", accessToken: "test-token-value", phoneNumberId: "123456789" }),
  sendWhatsAppText: async () => {
    waCalls += 1;
    return waOk ? { success: true, messageId: "wamid.ok" } : { success: false, error: "outside the 24 hour window" };
  },
  emailConfigured: () => true,
  sendEmail: async () => {
    emailCalls += 1;
    return { success: true, messageId: "email.ok" };
  },
});

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;

async function jobFor(contact: { phone: string; email: string | null }) {
  const job = await createTestJob(db, orgId, userId);
  if (!job) throw new Error("no job");
  const { clientId } = await db.job.findUniqueOrThrow({ where: { id: job.id }, select: { clientId: true } });
  await db.client.update({ where: { id: clientId as string }, data: contact as never });
  return job.id;
}
const rows = (jobId: string) =>
  db.outboundMessage.findMany({ where: { jobId }, orderBy: { createdAt: "asc" }, select: { channel: true, status: true, type: true, orgId: true, body: true } });

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, "portal-reply")).id;
  userId = (await createUser(db, orgId, { role: "OPS" })).id;
});
beforeEach(() => {
  waOk = true;
  waCalls = 0;
  emailCalls = 0;
});
afterAll(async () => {
  restoreProviders();
  await teardownTestDb();
});

test("a customer with a phone number is told by WhatsApp, and the row is on the job", async () => {
  const jobId = await jobFor({ phone: `+2567${Date.now().toString().slice(-8)}`, email: "c1@example.test" });
  const notice = await notifyClientOfPortalReply({ orgId, jobId, body: "Your screen has arrived." });

  expect([notice.status, notice.channel]).toEqual(["SENT", "WHATSAPP"]);
  expect([waCalls, emailCalls]).toEqual([1, 0]);
  const [row] = await rows(jobId);
  expect([row.channel, row.status, row.type, row.orgId]).toEqual(["WHATSAPP", "SENT", "STAFF_REPLY", orgId]);
  expect(row.body).toContain("Your screen has arrived.");
  // No portal account, so no link they could not open.
  expect(row.body).not.toContain("/portal/");
});

test("a customer with only an email address is told by email", async () => {
  const jobId = await jobFor({ phone: "", email: "c2@example.test" });
  const notice = await notifyClientOfPortalReply({ orgId, jobId, body: "Ready tomorrow." });

  expect([notice.status, notice.channel]).toEqual(["SENT", "EMAIL"]);
  expect([waCalls, emailCalls]).toEqual([0, 1]);
});

test("when WhatsApp fails at once the email goes instead, and the WhatsApp row is closed", async () => {
  waOk = false;
  const jobId = await jobFor({ phone: `+2567${Date.now().toString().slice(-8)}`, email: "c3@example.test" });
  const notice = await notifyClientOfPortalReply({ orgId, jobId, body: "Please call us." });

  expect([notice.status, notice.channel]).toEqual(["SENT", "EMAIL"]);
  expect((await rows(jobId)).map((row) => [row.channel, row.status])).toEqual([["WHATSAPP", "DEAD"], ["EMAIL", "SENT"]]);
});

test("several replies in a row are one notice", async () => {
  const jobId = await jobFor({ phone: `+2567${Date.now().toString().slice(-8)}`, email: null });
  await notifyClientOfPortalReply({ orgId, jobId, body: "First." });
  const second = await notifyClientOfPortalReply({ orgId, jobId, body: "Second." });

  expect(second.status).toBe("SKIPPED");
  expect(waCalls).toBe(1);
});

test("nobody to tell, or another organisation's job: nothing is sent", async () => {
  // Phone is required and unique per organisation, so "none" is blank space.
  const jobId = await jobFor({ phone: " ", email: null });
  expect((await notifyClientOfPortalReply({ orgId, jobId, body: "Hello" })).status).toBe("SKIPPED");

  const other = (await createOrg(db, "portal-reply-other")).id;
  const reachable = await jobFor({ phone: `+2567${Date.now().toString().slice(-8)}`, email: "c5@example.test" });
  expect((await notifyClientOfPortalReply({ orgId: other, jobId: reachable, body: "Hello" })).status).toBe("SKIPPED");
  expect([waCalls, emailCalls]).toEqual([0, 0]);
});

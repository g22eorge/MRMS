/**
 * Campaign sending against the database, with stand-in providers: who is
 * messaged, by what, and what a reply does. The rules being protected are
 * that a person who opted out is never messaged, that free WhatsApp text only
 * goes to someone who wrote in the last day, and that nobody is marked sent
 * who was not.
 */
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import { setMessageProvidersForTests } from "@/lib/notifications/providers";

type Call = { via: "text" | "template" | "sms" | "email"; to: string; body: string; template?: string; params?: string[] };
let calls: Call[] = [];
let smsWorks = true;

const restoreProviders = setMessageProvidersForTests({
  whatsappConfigFor: async () => ({ businessNumber: "+256700000000", provider: "meta", accessToken: "test-token-value", phoneNumberId: "123456789" }),
  sendWhatsAppText: async (to, body) => { calls.push({ via: "text", to, body }); return { success: true, messageId: "wamid.t" }; },
  sendWhatsAppTemplate: async (to, template, _language, params) => { calls.push({ via: "template", to, body: "", template, params }); return { success: true, messageId: "wamid.tpl" }; },
  sendSms: async (to, body) => { calls.push({ via: "sms", to, body }); return smsWorks ? { success: true, messageId: "sms1" } : { success: false, error: "SMS quota exceeded" }; },
  emailConfigured: () => true,
  sendEmail: async (message) => { calls.push({ via: "email", to: String(message.to), body: message.text }); return { success: true, messageId: "em1" }; },
});

const { sendCampaignBatch, sendDueCampaigns } = await import("@/lib/campaigns/send");
const { campaignReplyReceived } = await import("@/lib/campaigns/replies");
const { OPT_OUT_LINE } = await import("@/lib/campaigns/rules");
const { askedToStop, importOptOuts, resumeWhatsApp } = await import("@/lib/notifications/whatsapp-opt-out");
const { ASKED_TO_STOP } = await import("@/lib/notifications/whatsapp-opt-out-rules");
const { sendMessage } = await import("@/lib/notifications/whatsapp-outbox");
const { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } = await import("./helpers");

type Db = Awaited<ReturnType<typeof setupTestDb>>;
let db: Db;
let orgId: string;
let userId: string;
let seq = 0;

beforeAll(async () => {
  db = await setupTestDb();
  orgId = (await createOrg(db, `campaign-send-${Date.now()}`)).id;
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
});
afterAll(async () => {
  restoreProviders();
  await teardownTestDb();
});
beforeEach(() => {
  calls = [];
  smsWorks = true;
});

/** A fresh local number each time, so tests cannot see each other's replies. */
function phone() {
  seq += 1;
  return `07${String(Date.now()).slice(-6)}${String(seq).padStart(2, "0")}`;
}
const international = (local: string) => `256${local.slice(1)}`;

async function campaignFor(type: "WHATSAPP" | "SMS" | "EMAIL" | "CALL", people: { phone: string; name: string; email?: string }[], extra: { scheduledAt?: Date } = {}) {
  const campaign = await db.campaign.create({ data: { orgId, branchId: await mainBranch(db, orgId), name: `Offer ${seq}`, type, body: "Hi {name}, 10% off screens.", createdById: userId, ...extra } });
  const clients = [];
  for (const p of people) {
    const client = await db.client.create({ data: { orgId, fullName: p.name, phone: p.phone, email: p.email ?? null } });
    await db.campaignContact.create({ data: { orgId, campaignId: campaign.id, clientId: client.id } });
    clients.push(client);
  }
  return { campaign, clients };
}
const statuses = async (campaignId: string) =>
  (await db.campaignContact.findMany({ where: { campaignId }, orderBy: { createdAt: "asc" }, select: { status: true } })).map((c) => c.status);

test("WhatsApp: free text to someone who wrote today, and nothing to the rest without a template", async () => {
  const wrote = phone();
  const silent = phone();
  const { campaign } = await campaignFor("WHATSAPP", [{ phone: wrote, name: "Amina" }, { phone: silent, name: "Brian" }]);
  await db.inboundMessage.create({ data: { orgId, wamid: `w-${wrote}`, from: international(wrote), body: "hello", timestamp: new Date(Date.now() - 60 * 60 * 1000) } });

  const result = await sendCampaignBatch(orgId, campaign.id);

  expect(result).toMatchObject({ sent: 1, skipped: 1, failed: 0 });
  expect(calls).toEqual([{ via: "text", to: wrote, body: `Hi Amina, 10% off screens.\n\n${OPT_OUT_LINE}` }]);
  expect(await statuses(campaign.id)).toEqual(["SENT", "PENDING"]);
  expect("errors" in result && result.errors[0]).toContain("Brian: has not written on WhatsApp in the last 24 hours");
});

test("WhatsApp: the approved template reaches someone who has not written", async () => {
  await db.organization.update({ where: { id: orgId }, data: { campaignWhatsAppTemplate: "shop_offer", campaignWhatsAppTemplateLanguage: "en" } });
  const silent = phone();
  const { campaign } = await campaignFor("WHATSAPP", [{ phone: silent, name: "Brian" }]);

  const result = await sendCampaignBatch(orgId, campaign.id);
  await db.organization.update({ where: { id: orgId }, data: { campaignWhatsAppTemplate: null } });

  expect(result).toMatchObject({ sent: 1, skipped: 0 });
  expect(calls).toEqual([{ via: "template", to: silent, body: "", template: "shop_offer", params: ["Brian", "Hi Brian, 10% off screens."] }]);
  expect(await statuses(campaign.id)).toEqual(["SENT"]);
});

test("SMS: sent through the outbox, without a reply line nobody could answer", async () => {
  const to = phone();
  const { campaign } = await campaignFor("SMS", [{ phone: to, name: "Carol" }]);

  const result = await sendCampaignBatch(orgId, campaign.id);

  expect(result).toMatchObject({ sent: 1 });
  expect(calls).toEqual([{ via: "sms", to, body: "Hi Carol, 10% off screens." }]);
  const row = await db.outboundMessage.findFirstOrThrow({ where: { orgId, to, channel: "SMS" } });
  expect(row.status).toBe("SENT");
  expect(row.type).toBe("CAMPAIGN_MESSAGE");
});

test("SMS: a refused message leaves the contact pending and the reason on the outbox", async () => {
  smsWorks = false;
  const to = phone();
  const { campaign } = await campaignFor("SMS", [{ phone: to, name: "Dan" }]);

  const result = await sendCampaignBatch(orgId, campaign.id);

  expect(result).toMatchObject({ sent: 0, failed: 1 });
  expect(await statuses(campaign.id)).toEqual(["PENDING"]);
  const row = await db.outboundMessage.findFirstOrThrow({ where: { orgId, to, channel: "SMS" } });
  expect(row.status).toBe("DEAD");
  expect(row.lastError).toContain("SMS quota exceeded");
});

test("someone who replied STOP is never messaged again, and START lets them back in", async () => {
  const to = phone();
  const first = await campaignFor("SMS", [{ phone: to, name: "Eve" }]);
  await sendCampaignBatch(orgId, first.campaign.id);

  expect(await campaignReplyReceived({ orgId, from: international(to), body: "Stop", at: new Date() })).toBe("stopped");
  expect(await statuses(first.campaign.id)).toEqual(["OPTED_OUT"]);
  expect((await db.client.findUniqueOrThrow({ where: { id: first.clients[0].id } })).campaignOptOutAt).not.toBeNull();

  calls = [];
  const second = await db.campaign.create({ data: { orgId, branchId: await mainBranch(db, orgId), name: "Second", type: "SMS", body: "Again {name}", createdById: userId } });
  await db.campaignContact.create({ data: { orgId, campaignId: second.id, clientId: first.clients[0].id } });
  const blocked = await sendCampaignBatch(orgId, second.id);
  expect(blocked).toMatchObject({ sent: 0, skipped: 1 });
  expect(calls).toEqual([]);
  expect(await statuses(second.id)).toEqual(["OPTED_OUT"]);

  expect(await campaignReplyReceived({ orgId, from: international(to), body: "START", at: new Date() })).toBe("opted-in");
  expect((await db.client.findUniqueOrThrow({ where: { id: first.clients[0].id } })).campaignOptOutAt).toBeNull();
});

test("an ordinary reply marks the contact as replied; a stranger's message changes nothing", async () => {
  const to = phone();
  const { campaign } = await campaignFor("SMS", [{ phone: to, name: "Fay" }]);
  await sendCampaignBatch(orgId, campaign.id);

  expect(await campaignReplyReceived({ orgId, from: international(phone()), body: "How much?", at: new Date() })).toBe("none");
  expect(await statuses(campaign.id)).toEqual(["SENT"]);
  expect(await campaignReplyReceived({ orgId, from: international(to), body: "How much is a screen?", at: new Date() })).toBe("replied");
  expect(await statuses(campaign.id)).toEqual(["RESPONDED"]);
});

test("a reply in another organisation does not touch this one's contacts", async () => {
  const to = phone();
  const { campaign } = await campaignFor("SMS", [{ phone: to, name: "Gus" }]);
  await sendCampaignBatch(orgId, campaign.id);
  const other = await createOrg(db, `campaign-other-${Date.now()}`);

  // Kept for the other business by number, though the person is no client there.
  expect(await campaignReplyReceived({ orgId: other.id, from: international(to), body: "STOP", at: new Date() })).toBe("stopped");
  expect(await askedToStop(other.id, to)).toBe(true);
  expect(await askedToStop(orgId, to)).toBe(false);
  expect(await statuses(campaign.id)).toEqual(["SENT"]);
});

test("STOP to a WhatsApp offer stops offers only; a second STOP stops repair messages too, and START brings both back", async () => {
  const to = phone();
  const { campaign } = await campaignFor("WHATSAPP", [{ phone: to, name: "Ida" }]);
  await db.inboundMessage.create({ data: { orgId, wamid: `w-${to}`, from: international(to), body: "hello", timestamp: new Date() } });
  await sendCampaignBatch(orgId, campaign.id);
  const reply = (body: string) => campaignReplyReceived({ orgId, from: international(to), body, at: new Date() });
  const repairUpdate = () => sendMessage({ channel: "WHATSAPP", orgId, to, body: "Your device is ready", type: "JOB_STATUS_UPDATE" });

  expect(await reply("STOP")).toBe("opted-out");
  expect((await repairUpdate()).status).toBe("SENT");

  expect(await reply("STOP")).toBe("stopped");
  expect(calls.at(-1)?.body).toContain("not even when a repair is ready");
  const held = await repairUpdate();
  expect(held).toMatchObject({ status: "FAILED", error: ASKED_TO_STOP });
  expect(await db.outboundMessage.findUniqueOrThrow({ where: { id: held.outboxId } })).toMatchObject({ status: "DEAD", attemptCount: 0, lastAttemptAt: null });
  // A person's own reply still goes.
  expect((await sendMessage({ channel: "WHATSAPP", orgId, to, body: "It is ready, shall I bring it?", type: "STAFF_REPLY" })).status).toBe("SENT");

  expect(await reply("START")).toBe("opted-in");
  expect((await repairUpdate()).status).toBe("SENT");
});

test("a list of opt-outs from elsewhere: added once, offers off, and START after it is not undone by a second import", async () => {
  const to = phone();
  const client = await db.client.create({ data: { orgId, fullName: "Jon", phone: to } });
  expect(await importOptOuts(orgId, [to, international(to), "n/a 12"], "Broadcast log")).toEqual({ added: 1, known: 0, unreadable: 1 });
  expect(await askedToStop(orgId, to)).toBe(true);
  expect((await db.client.findUniqueOrThrow({ where: { id: client.id } })).campaignOptOutAt).not.toBeNull();
  await resumeWhatsApp(orgId, to);
  expect(await importOptOuts(orgId, [to], "Broadcast log")).toMatchObject({ added: 0, known: 1 });
  expect(await askedToStop(orgId, to)).toBe(false);
});

test("a scheduled campaign goes out when its time has come, once", async () => {
  const to = phone();
  const due = await campaignFor("SMS", [{ phone: to, name: "Hal" }], { scheduledAt: new Date(Date.now() - 60_000) });
  const later = await campaignFor("SMS", [{ phone: phone(), name: "Ivy" }], { scheduledAt: new Date(Date.now() + 3_600_000) });

  await sendDueCampaigns();
  await sendDueCampaigns();

  expect(calls.filter((c) => c.to === to)).toHaveLength(1);
  expect((await db.campaign.findUniqueOrThrow({ where: { id: due.campaign.id } })).status).toBe("ACTIVE");
  expect((await db.campaign.findUniqueOrThrow({ where: { id: later.campaign.id } })).status).toBe("DRAFT");
  expect(await statuses(later.campaign.id)).toEqual(["PENDING"]);
});

test("a campaign marked active by hand before its time goes out at that time, once", async () => {
  const to = phone();
  const notYet = phone();
  const sendTime = new Date(Date.now() - 60_000);
  // Marked Active an hour before the send time: the page stamps the start then.
  const due = await campaignFor("SMS", [{ phone: to, name: "Kit" }], { scheduledAt: sendTime });
  await db.campaign.update({ where: { id: due.campaign.id }, data: { status: "ACTIVE", startedAt: new Date(sendTime.getTime() - 3_600_000) } });
  const later = await campaignFor("SMS", [{ phone: notYet, name: "Lee" }], { scheduledAt: new Date(Date.now() + 3_600_000) });
  await db.campaign.update({ where: { id: later.campaign.id }, data: { status: "ACTIVE", startedAt: new Date() } });

  await sendDueCampaigns();
  // Someone added after the scheduled send waits for the Send button.
  const lateClient = await db.client.create({ data: { orgId, fullName: "Mo", phone: phone() } });
  await db.campaignContact.create({ data: { orgId, campaignId: due.campaign.id, clientId: lateClient.id } });
  await sendDueCampaigns();

  expect(calls.filter((c) => c.to === to)).toHaveLength(1);
  expect(calls.filter((c) => c.to === notYet || c.to === lateClient.phone)).toEqual([]);
  expect(await statuses(due.campaign.id)).toEqual(["SENT", "PENDING"]);
  expect(await statuses(later.campaign.id)).toEqual(["PENDING"]);
  const after = await db.campaign.findUniqueOrThrow({ where: { id: due.campaign.id } });
  expect(after.status).toBe("ACTIVE");
  expect(after.startedAt!.getTime()).toBeGreaterThanOrEqual(sendTime.getTime());
});

test("a paused campaign is not sent, by the button or at its send time, until it is resumed", async () => {
  const to = phone();
  const { campaign } = await campaignFor("SMS", [{ phone: to, name: "Nia" }], { scheduledAt: new Date(Date.now() - 60_000) });
  await db.campaign.update({ where: { id: campaign.id }, data: { status: "PAUSED", startedAt: new Date(Date.now() - 3_600_000) } });

  expect(await sendCampaignBatch(orgId, campaign.id)).toEqual({ error: "This campaign is paused. Resume it to send.", status: 400 });
  await sendDueCampaigns();
  expect(calls).toEqual([]);
  expect(await statuses(campaign.id)).toEqual(["PENDING"]);
  expect((await db.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).status).toBe("PAUSED");

  await db.campaign.update({ where: { id: campaign.id }, data: { status: "ACTIVE" } });
  expect(await sendCampaignBatch(orgId, campaign.id)).toMatchObject({ sent: 1 });
  expect(calls.filter((c) => c.to === to)).toHaveLength(1);
});

test("a call campaign messages nobody", async () => {
  const { campaign } = await campaignFor("CALL", [{ phone: phone(), name: "Jo" }]);
  const result = await sendCampaignBatch(orgId, campaign.id);
  expect(result).toMatchObject({ sent: 0, skipped: 1 });
  expect(calls).toEqual([]);
  expect(await statuses(campaign.id)).toEqual(["PENDING"]);
});

// ── A test message, to a number or address the sender types ────────────────
const { sendCampaignTest, testRecipient } = await import("@/lib/campaigns/test-send");

test("a test goes to the typed number as the message a contact would get, and adds nobody", async () => {
  const { campaign } = await campaignFor("SMS", []);
  const to = phone();

  const result = await sendCampaignTest(orgId, campaign.id, ` ${to} `, "Grace");

  expect(result).toEqual({ ok: true, sentTo: to });
  expect(calls).toEqual([{ via: "sms", to, body: "Hi Grace, 10% off screens." }]);
  expect(await statuses(campaign.id)).toEqual([]);
  expect((await db.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).status).toBe("DRAFT");
});

test("a WhatsApp test follows the same rule as a real send", async () => {
  const { campaign } = await campaignFor("WHATSAPP", []);
  const to = phone();

  const refused = await sendCampaignTest(orgId, campaign.id, to, "Grace");
  expect(refused.ok).toBe(false);
  expect(!refused.ok && refused.error).toContain("has not written on WhatsApp in the last 24 hours");
  expect(calls).toEqual([]);

  await db.inboundMessage.create({ data: { orgId, wamid: `w-${to}`, from: international(to), body: "hi", timestamp: new Date(Date.now() - 60 * 60 * 1000) } });
  expect(await sendCampaignTest(orgId, campaign.id, to, "Grace")).toEqual({ ok: true, sentTo: to });
  expect(calls).toEqual([{ via: "text", to, body: `Hi Grace, 10% off screens.\n\n${OPT_OUT_LINE}` }]);
});

test("a test says why it was not sent", async () => {
  smsWorks = false;
  const sms = await campaignFor("SMS", []);
  const failed = await sendCampaignTest(orgId, sms.campaign.id, phone(), "Grace");
  expect(failed).toEqual({ ok: false, error: "Not sent: SMS quota exceeded" });

  const call = await campaignFor("CALL", []);
  expect((await sendCampaignTest(orgId, call.campaign.id, phone(), "Grace")).ok).toBe(false);

  const other = await createOrg(db, `campaign-test-other-${Date.now()}`);
  expect(await sendCampaignTest(other.id, sms.campaign.id, phone(), "Grace")).toEqual({ ok: false, error: "Campaign not found." });
  // Only the refused SMS reached a provider.
  expect(calls.map((c) => c.via)).toEqual(["sms"]);
});

test("a test needs the right kind of address", () => {
  expect(testRecipient("EMAIL", " me@shop.ug ")).toEqual({ to: "me@shop.ug" });
  expect("error" in testRecipient("EMAIL", "0772123456")).toBe(true);
  expect(testRecipient("SMS", "0772 123456")).toEqual({ to: "0772 123456" });
  expect("error" in testRecipient("SMS", "me@shop.ug")).toBe(true);
  expect("error" in testRecipient("WHATSAPP", "12345")).toBe(true);
});

test("an offer email ends with a link that stops offers, and the link opts the person out", async () => {
  const { campaign, clients } = await campaignFor("EMAIL", [{ phone: phone(), name: "Grace", email: "grace@example.test" }]);
  await sendCampaignBatch(orgId, campaign.id);
  expect(calls).toHaveLength(1);
  const link = calls[0].body.match(/\/unsubscribe\/(\S+)/);
  expect(link).not.toBeNull();

  const { readUnsubscribeToken } = await import("@/lib/campaigns/unsubscribe");
  expect(readUnsubscribeToken(link![1])).toEqual({ orgId, kind: "client", id: clients[0].id });
  // Changing one character breaks it.
  expect(readUnsubscribeToken(`${link![1].slice(0, -1)}x`)).toBeNull();
});

test("a trial business sends at most its day's allowance of campaign emails (owner, 2026-12-20)", async () => {
  const { CAMPAIGN_EMAILS_PER_DAY } = await import("@/lib/campaigns/allowance");
  const trialOrg = (await createOrg(db, `campaign-cap-${Date.now()}`)).id;
  await db.organization.update({ where: { id: trialOrg }, data: { plan: "STANDARD", billingStatus: "TRIALING" } });
  const trialUser = (await createUser(db, trialOrg, { role: "ADMIN" })).id;
  // The allowance is all but two used already today.
  await db.outboundMessage.createMany({
    data: Array.from({ length: CAMPAIGN_EMAILS_PER_DAY.trial - 2 }, (_, i) => ({
      orgId: trialOrg, channel: "EMAIL" as const, type: "CAMPAIGN_MESSAGE" as const, to: `p${i}@example.test`, body: "x", status: "SENT" as const,
    })) as never,
  });
  const campaign = await db.campaign.create({ data: { orgId: trialOrg, branchId: await mainBranch(db, trialOrg), name: "Capped", type: "EMAIL", body: "Hi {name}", createdById: trialUser } });
  for (let i = 0; i < 5; i += 1) {
    const client = await db.client.create({ data: { orgId: trialOrg, fullName: `Person ${i}`, phone: phone(), email: `cap${i}@example.test` } });
    await db.campaignContact.create({ data: { orgId: trialOrg, campaignId: campaign.id, clientId: client.id } });
  }

  const first = await sendCampaignBatch(trialOrg, campaign.id);
  expect(first).toMatchObject({ sent: 2, remaining: true });
  const again = await sendCampaignBatch(trialOrg, campaign.id);
  expect(again).toMatchObject({ sent: 0, remaining: true });
  expect(calls.filter((c) => c.via === "email")).toHaveLength(2);
});

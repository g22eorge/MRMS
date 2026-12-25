/**
 * Follow-ups a week and six months after a repair or a sale: who is messaged,
 * what it says, and everyone who must be left alone.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { setMessageProvidersForTests } from "@/lib/notifications/providers";

type Call = { via: string; to: string; body: string; template?: string; params?: string[] };
let calls: Call[] = [];
const ok = { success: true as const, messageId: "m1" };
const restore = setMessageProvidersForTests({
  whatsappConfigFor: async () => ({ businessNumber: "+256700000000", provider: "meta", accessToken: "test-token-value", phoneNumberId: "123456789" }),
  sendWhatsAppText: async (to, body) => { calls.push({ via: "text", to, body }); return ok; },
  sendWhatsAppTemplate: async (to, template, _l, params) => { calls.push({ via: "template", to, body: "", template, params }); return ok; },
  sendSms: async () => { throw new Error("follow-ups never go by SMS"); },
  emailConfigured: () => true,
  sendEmail: async (m) => { calls.push({ via: "email", to: String(m.to), body: m.text }); return ok; },
});

const { runFollowUps } = await import("@/lib/follow-ups/run");
const { FOLLOW_UP_TEMPLATES, dueBetween, shortItemName, whatsAppText } = await import("@/lib/follow-ups/messages");
const { setupTestDb, teardownTestDb, createOrg, createUser, mainBranch } = await import("./helpers");

let db: Awaited<ReturnType<typeof setupTestDb>>;
let orgId: string, branchId: string, userId: string;
let seq = 0;
const stamp = Date.now();
// 10:00 in Kampala today, so sending hours and row dates both hold.
const NOW = new Date(new Date().setUTCHours(7, 0, 0, 0));
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const sixMonthsAgo = () => new Date(dueBetween("SIX_MONTHS", NOW).to.getTime() - 3_600_000);

/** Each test has a business of its own. */
async function business(settings: Record<string, unknown> = { enabled: true, dryRun: false, whatsAppApproved: true }) {
  orgId = (await createOrg(db, `follow-${stamp}-${(seq += 1)}`)).id;
  branchId = await mainBranch(db, orgId);
  userId = (await createUser(db, orgId, { role: "ADMIN" })).id;
  await db.followUpSettings.create({ data: { orgId, ...settings } });
}
const client = (extra: Record<string, unknown> = {}) =>
  db.client.create({ data: { orgId, fullName: "Amina", phone: `07${String(stamp).slice(-5)}${String((seq += 1)).padStart(3, "0")}`, ...extra } });
const job = (clientId: string, doneAt: Date | null, extra: Record<string, unknown> = {}) =>
  db.job.create({ data: { orgId, branchId, clientId, createdById: userId, receivedAt: doneAt ? new Date(doneAt.getTime() - 86_400_000) : daysAgo(1), completedAt: doneAt, status: doneAt ? "COMPLETED" : "IN_REPAIR", jobNumber: `TEST-FU-${stamp}-${(seq += 1)}`, deviceType: "WINDOWS_PC", brand: "HP", model: "EliteBook 840", issueDescription: "x", ...extra } as never });
const invoice = (clientId: string, issuedAt: Date, line: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  db.invoice.create({ data: { orgId, branchId, clientId, invoiceNumber: `TEST-FU-I-${stamp}-${(seq += 1)}`, issuedAt, status: "PAID", totalAmount: 900_000, lines: { create: [{ orgId, description: "Lenovo Laptop | 8GB", unitPrice: 900_000, lineTotal: 900_000, sourceType: "Part", ...line }] }, ...extra } as never });

beforeAll(async () => { db = await setupTestDb(); });
afterAll(async () => { restore(); await teardownTestDb(); });
beforeEach(() => { calls = []; });

describe("who is messaged", () => {
  test("a week after a repair, once, in the approved words", async () => {
    await business();
    const c = await client();
    await job(c.id, daysAgo(7.5));
    expect((await runFollowUps(orgId, NOW)).queued).toBe(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].template).toBe("follow_up_repair_week");
    expect(calls[0].params?.slice(0, 2)).toEqual(["Amina", "HP EliteBook 840"]);
    expect((await runFollowUps(orgId, NOW)).queued).toBe(0);
    expect(calls).toHaveLength(1);
  });

  test("a week after goods were paid for, but not labour, small sales or unpaid ones", async () => {
    await business();
    await invoice((await client({ fullName: "Buyer" })).id, daysAgo(8), {});
    await invoice((await client()).id, daysAgo(8), { sourceType: "Custom", description: "Laptop Repair" });
    await invoice((await client()).id, daysAgo(8), {}, { totalAmount: 20_000 });
    await invoice((await client()).id, daysAgo(8), {}, { status: "ISSUED" });
    await runFollowUps(orgId, NOW);
    expect(calls.map((c) => [c.template, c.params?.[0], c.params?.[1]])).toEqual([["follow_up_sale_week", "Buyer", "Lenovo Laptop"]]);
  });

  test("goods typed on an invoice count when the line names them, not when it names work", async () => {
    await business();
    const typed = async (fullName: string, description: string) => invoice((await client({ fullName })).id, daysAgo(8), { sourceType: "Custom", description });
    await typed("Laptop", "Lenovo 8GB laptop | 256GB");
    await typed("Battery", "Battery");
    await typed("Screen", "Dell laptop - screen replacement");
    await typed("Setup", "Install Adobe on MacBook");
    await invoice((await client({ fullName: "Bag" })).id, daysAgo(8), { description: "Leather Bag" });
    await typed("Virus", "Laptop virus removal");
    await typed("Deposit", "Deposit for laptop");
    await typed("Specs", "HP laptop\nScreen replacement");
    await typed("Bundle", "HP Laptop with bag");
    await invoice((await client({ fullName: "Mouse" })).id, daysAgo(8), { sourceType: "Custom", description: "Repair of server" }, {
      lines: { create: [
        { orgId, description: "Repair of server", unitPrice: 800_000, lineTotal: 800_000, sourceType: "Custom" },
        { orgId, description: "Wireless mouse", unitPrice: 100_000, lineTotal: 100_000, sourceType: "Part" },
      ] },
    });
    await typed("Vague", "Quotation EIS/QUO/1");
    await runFollowUps(orgId, NOW);
    expect(calls.map((c) => [c.params?.[0], c.params?.[1]]).sort()).toEqual([["Battery", "Battery"], ["Bundle", "HP Laptop with bag"], ["Laptop", "Lenovo 8GB laptop"]]);
  });

  test("at six months only when they have not been back", async () => {
    await business();
    await job((await client({ fullName: "Away" })).id, sixMonthsAgo());
    const back = await client({ fullName: "Back" });
    await job(back.id, sixMonthsAgo());
    await job(back.id, daysAgo(60));
    await runFollowUps(orgId, NOW);
    expect(calls.map((c) => [c.template, c.params?.[0]])).toEqual([["follow_up_repair_six_months", "Away"]]);
  });

  test("one message for several devices", async () => {
    await business();
    const c = await client();
    await job(c.id, daysAgo(8));
    await job(c.id, daysAgo(7.2));
    await runFollowUps(orgId, NOW);
    expect(calls).toHaveLength(1);
  });

  test("nobody from before it was turned on", async () => {
    await business();
    await job((await client()).id, daysAgo(13));
    await job((await client()).id, daysAgo(90));
    await job((await client()).id, daysAgo(300));
    await runFollowUps(orgId, NOW);
    expect(calls).toEqual([]);
  });

  test("not someone with a repair open, a complaint, no wish for offers, or work that was not done", async () => {
    await business();
    const open = await client();
    await job(open.id, daysAgo(8));
    await job(open.id, null);
    const unhappy = await client();
    await job(unhappy.id, daysAgo(8));
    await db.complaint.create({ data: { orgId, branchId, complaintNumber: `TEST-FU-C-${stamp}`, clientId: unhappy.id, clientName: "U", clientPhone: unhappy.phone, description: "x" } });
    await job((await client({ campaignOptOutAt: NOW })).id, daysAgo(8));
    await job((await client()).id, daysAgo(8), { recommendationOption: "RETURN_UNREPAIRED" });
    await job((await client()).id, daysAgo(8), { clientApproved: false });
    await runFollowUps(orgId, NOW);
    expect(calls).toEqual([]);
  });
});

describe("how it goes", () => {
  test("without Meta's approval: email, or nothing, and WhatsApp only to someone who just wrote", async () => {
    await business({ enabled: true, dryRun: false });
    await job((await client()).id, daysAgo(8));
    await job((await client({ email: "amina@example.test" })).id, daysAgo(8));
    const wrote = await client();
    await job(wrote.id, daysAgo(8));
    await db.inboundMessage.create({ data: { orgId, wamid: `fu-${stamp}`, from: `256${wrote.phone.slice(1)}`, body: "hi", timestamp: new Date(NOW.getTime() - 3_600_000) } });
    const summary = await runFollowUps(orgId, NOW);
    expect([summary.queued, summary.unreachable]).toEqual([2, 1]);
    expect(calls.map((c) => c.via).sort()).toEqual(["email", "text"]);
    // A reply to the shared address never reaches the business.
    expect(calls.find((c) => c.via === "email")?.body).not.toContain("reply");
  });

  test("preview writes the message once and sends nothing, and does not use up the real one", async () => {
    await business({ enabled: true, dryRun: true, whatsAppApproved: true });
    const c = await client();
    await job(c.id, daysAgo(8));
    expect((await runFollowUps(orgId, NOW)).preview).toBe(1);
    expect((await runFollowUps(orgId, NOW)).preview).toBe(0);
    expect(calls).toEqual([]);
    await db.followUpSettings.update({ where: { orgId }, data: { dryRun: false } });
    expect((await runFollowUps(orgId, NOW)).queued).toBe(1);
  });

  test("off means off", async () => {
    await business({});
    await job((await client()).id, daysAgo(8));
    await runFollowUps(orgId, NOW);
    expect(await db.outboundMessage.count({ where: { orgId } })).toBe(0);
  });
});

describe("the wording", () => {
  test("follows Meta's rules and never speaks of a warranty", () => {
    for (const t of FOLLOW_UP_TEMPLATES) {
      expect(t.body).not.toMatch(/^\{\{|\}\}$/);
      expect(t.body).not.toMatch(/\}\}\s*\{\{/);
      expect(t.body).not.toMatch(/warrant|—/i);
      expect(whatsAppText(t, { client: "Amina", item: "HP EliteBook", business: "Eagle Info" })).not.toContain("{{");
      if (t.stage === "SIX_MONTHS") expect(t.body).toContain("Reply STOP");
    }
  });
  test("keeps a stock name short", () => {
    expect(shortItemName("Dell Tower Desktop – Professional Specifications Intel Core i3")).toBe("Dell Tower Desktop");
    expect(shortItemName("Lenovo 8GB | 256GB")).toBe("Lenovo 8GB");
    expect(shortItemName("MacBook Air 2018 i5 16/512ssd")).toBe("MacBook Air 2018 i5 16/512ssd");
  });
});

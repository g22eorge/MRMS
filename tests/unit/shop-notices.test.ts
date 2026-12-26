/**
 * Duukar's own WhatsApp messages to the businesses that use it: off until
 * switched on, from Eagle's number, to administrators only, once per event,
 * and never to someone who replied STOP or to Eagle itself.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { setMessageProvidersForTests } from "@/lib/notifications/providers";

let refuse = false;
const restoreProviders = setMessageProvidersForTests({
  whatsappConfigFor: async () => ({ businessNumber: "+256700000000", provider: "meta", accessToken: "test-token-value", phoneNumberId: "123456789" }),
  sendWhatsAppText: async () => ({ success: true, messageId: "wamid.t" }),
  sendWhatsAppTemplate: async () => (refuse ? { success: false, error: "refused", errorCode: "131026" } : { success: true, messageId: "wamid.tpl" }),
  sendSms: async () => ({ success: true, messageId: "sms1" }),
  emailConfigured: () => false,
  sendEmail: async () => ({ success: true, messageId: "em1" }),
});

const { SHOP_MESSAGES, SHOP_MESSAGE_KEYS, SHOP_MESSAGE_FOOTER, fillShopMessage, shopMessageBlanks, shopMessageForMeta } = await import("@/lib/notifications/shop-messages");
const { plannedWorkWords, sendPlannedWork, sendShopNotice, setShopMessage, shopMessageReach, shopMessagesOn } = await import("@/lib/notifications/shop-notices");
const { runSubscriptionLifecycle } = await import("@/lib/billing/subscription-lifecycle");
const { moveToFreePlan } = await import("@/lib/billing/free-plan");
const { stopWhatsApp } = await import("@/lib/notifications/whatsapp-opt-out");
const { EIS_ORG_ID } = await import("@/lib/org");
const { prisma } = await import("@/lib/prisma");

const stamp = Date.now();
const DAY = 86_400_000;
const NOW = new Date("2027-03-10T06:00:00Z");
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
const made: string[] = [];
let madeEagle = false;
let seq = 0;

const nextPhone = () => `07${String(stamp).slice(-6)}${String((seq += 1)).padStart(2, "0")}`;
const intl = (local: string) => `256${local.slice(1)}`;
async function person(orgId: string, data: Record<string, unknown> = {}) {
  const phone = nextPhone();
  await prisma.user.create({ data: { orgId, name: "Amina Test", email: `shop_${stamp}_${seq}@example.test`, role: "ADMIN", phone, ...data } as never });
  return phone;
}
async function shop(data: Record<string, unknown> = {}) {
  const id = `org_shop_${stamp}_${made.length}`;
  made.push(id);
  await prisma.organization.create({ data: { id, name: `Test Shop ${made.length}`, slug: id, plan: "GROWTH", billingStatus: "ACTIVE", ...data } });
  return { id, name: `Test Shop ${made.length}`, phone: await person(id) };
}
const rows = (phone: string) => prisma.outboundMessage.findMany({ where: { to: { contains: intl(phone) } }, orderBy: { createdAt: "asc" } });
const allOff = () => Promise.all(SHOP_MESSAGE_KEYS.map((key) => setShopMessage(key, false)));

beforeAll(async () => {
  if (!(await prisma.organization.findUnique({ where: { id: EIS_ORG_ID }, select: { id: true } }))) {
    await prisma.organization.create({ data: { id: EIS_ORG_ID, name: "Eagle", slug: `eagle-${stamp}` } });
    madeEagle = true;
  }
});
beforeEach(allOff);
afterAll(async () => {
  restoreProviders();
  await prisma.platformSetting.deleteMany({ where: { key: { startsWith: "shop-whatsapp:" } } });
  await prisma.outboundMessage.deleteMany({ where: { orgId: EIS_ORG_ID, type: "SHOP_NOTICE" } });
  await prisma.whatsAppOptOut.deleteMany({ where: { orgId: EIS_ORG_ID, source: "shop-notices-test" } });
  await prisma.notification.deleteMany({ where: { orgId: { in: made } } }).catch(() => {});
  await prisma.systemAuditEvent.deleteMany({ where: { orgId: { in: made } } });
  await prisma.orgModuleGrant.deleteMany({ where: { orgId: { in: made } } });
  await prisma.user.deleteMany({ where: { email: { startsWith: `shop_${stamp}_` } } });
  await prisma.organization.deleteMany({ where: { id: { in: made } } });
  if (madeEagle) await prisma.organization.delete({ where: { id: EIS_ORG_ID } }).catch(() => {});
  await prisma.$disconnect();
});

describe("the wording handed to Meta", () => {
  test("there are 14, each with its own name", () => {
    expect(SHOP_MESSAGE_KEYS).toHaveLength(14);
    expect(new Set(SHOP_MESSAGE_KEYS.map((k) => SHOP_MESSAGES[k].name)).size).toBe(14);
    expect(SHOP_MESSAGE_FOOTER.length).toBeLessThanOrEqual(60);
  });
  for (const key of SHOP_MESSAGE_KEYS) {
    test(`${key} keeps Meta's rules and the house style`, () => {
      const message = SHOP_MESSAGES[key];
      const text = shopMessageForMeta(message);
      expect(text).not.toMatch(/^\s*\{\{|\}\}\s*$/);
      expect(text).not.toMatch(/\}\}\s*\{\{/);
      expect(text.length).toBeLessThanOrEqual(1024);
      expect(text.startsWith("Duukar: ")).toBe(true);
      const blanks = shopMessageBlanks(message);
      expect(blanks[0]).toBe("person");
      expect(blanks).toContain("business");
      expect([...text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]))).toEqual(blanks.map((_, i) => i + 1));
      expect(Object.keys(message.samples).sort()).toEqual(blanks.filter((b) => b !== "person" && b !== "business").sort());
      expect(message.body.replace(/\{[a-z]+\}/g, "")).not.toMatch(/['’\-–—]/);
      expect(readFileSync("docs/whatsapp-shop-messages.md", "utf8")).toContain(text);
    });
  }
  test("a blank with no value sends nothing, and a value stays on one line", () => {
    expect(fillShopMessage(SHOP_MESSAGES.TRIAL_ENDED, { person: "A", business: "B", date: "" })).toBeNull();
    expect(fillShopMessage(SHOP_MESSAGES.READ_ONLY, { person: "A", business: "B\n  Shop" })?.values).toEqual(["A", "B Shop"]);
  });
});

describe("who is told", () => {
  test("nobody, while a message is off", async () => {
    const s = await shop();
    expect((await shopMessagesOn()).size).toBe(0);
    expect(await sendShopNotice(s.id, "ACCOUNT_READY")).toBe(0);
    expect(await rows(s.phone)).toHaveLength(0);
  });

  test("the shop's active administrators, on Eagle's line, once for a number two of them share", async () => {
    const s = await shop();
    const second = await person(s.id, { name: "Ben Two" });
    await person(s.id, { phone: `+${intl(second)}` });
    const seller = await person(s.id, { role: "FRONT_DESK" });
    const left = await person(s.id, { isActive: false });
    await setShopMessage("PAYMENT_RECEIVED", true);

    expect(await sendShopNotice(s.id, "PAYMENT_RECEIVED", { amount: "UGX 35,000", date: "15 Feb 2027" })).toBe(2);

    const [row, ...more] = await rows(s.phone);
    expect(more).toHaveLength(0);
    expect(row).toMatchObject({ orgId: EIS_ORG_ID, type: "SHOP_NOTICE", channel: "WHATSAPP", metaTemplateName: "duukar_payment_received_v1", metaTemplateLanguage: "en" });
    expect(JSON.parse(row.metaTemplateVars!)).toEqual(["Amina", "UGX 35,000", s.name, "15 Feb 2027"]);
    expect(row.body).toContain(`We received UGX 35,000 for ${s.name}`);
    expect(["SENT", "PENDING"]).toContain(row.status);
    expect(await rows(second)).toHaveLength(1);
    expect(await rows(seller)).toHaveLength(0);
    expect(await rows(left)).toHaveLength(0);
  });

  test("not someone who replied STOP, and not Eagle itself", async () => {
    const s = await shop();
    await setShopMessage("ACCOUNT_READY", true);
    await stopWhatsApp(EIS_ORG_ID, s.phone, "shop-notices-test");
    expect(await sendShopNotice(s.id, "ACCOUNT_READY")).toBe(0);
    expect(await rows(s.phone)).toHaveLength(0);
    const ours = await person(EIS_ORG_ID);
    expect(await sendShopNotice(EIS_ORG_ID, "ACCOUNT_READY")).toBe(0);
    expect(await rows(ours)).toHaveLength(0);
  });

  test("once for one order, however often Pesapal repeats itself", async () => {
    const s = await shop();
    await setShopMessage("PAYMENT_FAILED", true);
    await sendShopNotice(s.id, "PAYMENT_FAILED", {}, { once: "order-1" });
    await sendShopNotice(s.id, "PAYMENT_FAILED", {}, { once: "order-1" });
    expect(await rows(s.phone)).toHaveLength(1);
    await sendShopNotice(s.id, "PAYMENT_FAILED", {}, { once: "order-2" });
    expect(await rows(s.phone)).toHaveLength(2);
  });

  test("switched off, one still waiting stops too", async () => {
    const s = await shop();
    await setShopMessage("ACCOUNT_READY", true);
    const row = await prisma.outboundMessage.create({ data: { orgId: EIS_ORG_ID, channel: "WHATSAPP", status: "PENDING", type: "SHOP_NOTICE", to: intl(s.phone), body: "x", templateKey: "SHOP_ACCOUNT_READY", nextAttemptAt: new Date(Date.now() + DAY) } });
    await setShopMessage("ACCOUNT_READY", false);
    expect((await prisma.outboundMessage.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("DEAD");
  });

  test("a message WhatsApp refuses does not count as told", async () => {
    const s = await shop();
    await setShopMessage("ACCOUNT_READY", true);
    refuse = true;
    const told = await sendShopNotice(s.id, "ACCOUNT_READY").finally(() => { refuse = false; });
    const [row] = await rows(s.phone);
    // Outside 8 AM to 8 PM it waits for the morning instead of being tried.
    expect(told).toBe(row.status === "PENDING" ? 1 : 0);
  });

  test("a shop that does not exist breaks nothing", async () => {
    await setShopMessage("FREE_PLAN", true);
    expect(await sendShopNotice("org_not_there", "FREE_PLAN")).toBe(0);
  });
});

describe("what sets each off", () => {
  const names = async (phone: string) => (await rows(phone)).map((r) => r.metaTemplateName);

  test("the morning check: ending, due, late, trial over and reading only, each once", async () => {
    for (const key of ["TRIAL_ENDING", "PAYMENT_DUE", "PAYMENT_LATE", "TRIAL_ENDED", "READ_ONLY"] as const) await setShopMessage(key, true);
    const ending = await shop({ billingStatus: "TRIALING", trialEndsAt: at(3) });
    const due = await shop({ planRenewsAt: at(7) });
    const late = await shop({ planRenewsAt: at(-1) });
    const over = await shop({ billingStatus: "TRIALING", trialEndsAt: at(-0.5) });
    const shut = await shop({ billingStatus: "PAST_DUE", planRenewsAt: at(-7.5) });
    const longAgo = await shop({ billingStatus: "PAST_DUE", planRenewsAt: at(-60) });
    const foundLate = await shop({ planRenewsAt: at(-7.5) });
    const oldTrial = await shop({ billingStatus: "TRIALING", trialEndsAt: at(-60) });
    const free = await shop({ plan: "STARTER", billingStatus: "TRIALING", trialEndsAt: at(-0.5) });

    await runSubscriptionLifecycle(NOW);
    await runSubscriptionLifecycle(at(1));

    expect(await names(ending.phone)).toEqual(["duukar_trial_ending_v1"]);
    expect(await names(due.phone)).toEqual(["duukar_payment_due_v1"]);
    expect(await names(late.phone)).toEqual(["duukar_payment_overdue_v1"]);
    expect(JSON.parse((await rows(late.phone))[0].metaTemplateVars!).slice(2)).toEqual(["09 Mar 2027", "16 Mar 2027"]);
    // A sweep that did not run for a week does not promise days already gone.
    expect(await names(foundLate.phone)).toEqual(["duukar_read_only_v1"]);
    expect(await names(over.phone)).toEqual(["duukar_trial_ended_v1"]);
    expect(await names(shut.phone)).toEqual(["duukar_read_only_v1"]);
    for (const quiet of [longAgo, oldTrial, free]) expect(await names(quiet.phone)).toEqual([]);
  });

  test("moving to the free plan, once it is saved", async () => {
    await setShopMessage("FREE_PLAN", true);
    const s = await shop({ planRenewsAt: at(-30), billingStatus: "PAST_DUE" });
    expect((await moveToFreePlan(s.id, null, { now: NOW })).status).toBe("APPLIED");
    for (let i = 0; i < 40 && (await rows(s.phone)).length === 0; i += 1) await Bun.sleep(50);
    expect(await names(s.phone)).toEqual(["duukar_free_plan_v1"]);
  });

  test("every message is sent from somewhere", () => {
    const source = [
      "app/(onboarding)/onboarding/actions.ts", "lib/billing/subscription-lifecycle.ts", "app/api/billing/callback/route.ts",
      "app/api/webhooks/pesapal/route.ts", "app/(app)/settings/billing/page.tsx", "lib/billing/free-plan.ts",
      "app/(platform)/platform/actions.ts", "lib/notifications/shop-notices.ts",
    ].map((file) => readFileSync(file, "utf8")).join("\n");
    for (const key of SHOP_MESSAGE_KEYS) expect(source).toContain(`"${key}"`);
  });

  test("planned work reaches open shops, and is refused when it would arrive too late", async () => {
    await setShopMessage("PLANNED_WORK", true);
    const s = await shop();
    const closed = await shop({ isActive: false });
    const noon = new Date("2027-01-16T09:00:00Z");
    const words = plannedWorkWords({ day: "2027-01-17", from: "22:00", to: "23:30" }, noon);
    expect(words).toEqual({ ok: true, values: { day: "Sunday 17 January", from: "10 PM", to: "11:30 PM" } });
    if (words.ok) {
      expect((await sendPlannedWork(words.values)).told).toBeGreaterThanOrEqual(1);
      // Pressed twice, sent once.
      expect(await sendPlannedWork(words.values)).toEqual({ told: 0, failed: 0 });
    }
    expect(await names(s.phone)).toEqual(["duukar_planned_work_v1"]);
    expect(await names(closed.phone)).toEqual([]);

    const night = new Date("2027-01-16T19:00:00Z");
    expect(plannedWorkWords({ day: "2027-01-16", from: "23:00", to: "23:30" }, night).ok).toBe(false);
    expect(plannedWorkWords({ day: "2027-01-17", from: "11:00", to: "10:00" }, noon).ok).toBe(false);
    expect(plannedWorkWords({ day: "", from: "", to: "" }, noon).ok).toBe(false);
    const reach = await shopMessageReach();
    expect(reach.withNumber).toBeLessThanOrEqual(reach.businesses);
  });
});

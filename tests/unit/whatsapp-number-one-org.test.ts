/**
 * A Meta WhatsApp phone number id belongs to one organisation: inbound
 * messages are routed by it.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";

import { EIS_ORG_ID } from "@/lib/org";
import { getWhatsAppConfigForOrg } from "@/lib/notifications/whatsapp";
import { findOrgIdByWhatsAppPhoneNumberId, getOrgWhatsAppConfig, saveOrgWhatsAppConfig, setOrgAtSenderId, WhatsAppNumberTaken } from "@/lib/org-whatsapp-config";
import { setupTestDb, teardownTestDb, createOrg } from "./helpers";

let first: string;
let second: string;
let third: string;
const number = `pn-${Date.now()}`;
const config = (phoneNumberId: string) => ({
  businessNumber: "256700000000",
  phoneNumberId,
  accessToken: "test-token",
  businessAccountId: "",
  provider: "meta",
  atApiKey: null,
  atUsername: null,
  atSenderId: null,
  smsFallback: false,
});

beforeAll(async () => {
  // Keys are sealed on save (lib/crypto/secret-box.ts), which needs the server's secret.
  process.env.BETTER_AUTH_SECRET ??= "test-only-secret-for-sealed-keys-0123456789";
  const db = await setupTestDb();
  first = (await createOrg(db, "wa-one")).id;
  second = (await createOrg(db, "wa-two")).id;
  third = (await createOrg(db, "wa-three")).id;
});
afterAll(teardownTestDb);

test("an organisation's number routes inbound messages to it", async () => {
  await saveOrgWhatsAppConfig(first, config(number));
  expect(await findOrgIdByWhatsAppPhoneNumberId(number)).toBe(first);
  // Saving its own settings again is not a clash.
  await saveOrgWhatsAppConfig(first, config(number));
});

test("a second organisation cannot register the same number", async () => {
  await expect(saveOrgWhatsAppConfig(second, config(number))).rejects.toBeInstanceOf(WhatsAppNumberTaken);
  expect(await getOrgWhatsAppConfig(second)).toBeNull();
  expect(await findOrgIdByWhatsAppPhoneNumberId(number)).toBe(first);
});

test("organisations without a Meta number do not clash with each other", async () => {
  await setOrgAtSenderId(second, "SENDER2");
  await setOrgAtSenderId(third, "SENDER3");
  await saveOrgWhatsAppConfig(third, { ...config(""), atSenderId: "SENDER3", smsFallback: true });

  expect((await getOrgWhatsAppConfig(second))?.phoneNumberId).toBe("");
  expect((await getOrgWhatsAppConfig(third))?.phoneNumberId).toBe("");
  expect(await findOrgIdByWhatsAppPhoneNumberId("")).toBeNull();
});

test("the access token and SMS key are stored sealed and read back as typed (owner, 2026-12-21)", async () => {
  process.env.BETTER_AUTH_SECRET ??= "test-only-secret-for-sealed-keys-0123456789";
  const { prisma } = await import("@/lib/prisma");
  await saveOrgWhatsAppConfig(third, { ...config(""), accessToken: "EAAG-plain-token", atApiKey: "atsk_plain_key", smsFallback: true });
  const raw = await prisma.orgWhatsAppConfig.findUnique({ where: { orgId: third }, select: { accessToken: true, atApiKey: true } });
  expect(raw?.accessToken.startsWith("enc:v1:")).toBe(true);
  expect(raw?.atApiKey?.startsWith("enc:v1:")).toBe(true);
  expect(raw?.accessToken).not.toContain("EAAG");
  const read = await getOrgWhatsAppConfig(third);
  expect(read?.accessToken).toBe("EAAG-plain-token");
  expect(read?.atApiKey).toBe("atsk_plain_key");
});

test("keys saved plain before encryption are sealed by the startup pass", async () => {
  const { prisma } = await import("@/lib/prisma");
  const { sealStoredProviderKeys } = await import("@/lib/org-whatsapp-config");
  await prisma.orgWhatsAppConfig.update({ where: { orgId: second }, data: { accessToken: "old-plain-token", atApiKey: "old-plain-key" } });
  expect((await getOrgWhatsAppConfig(second))?.accessToken).toBe("old-plain-token");
  await sealStoredProviderKeys();
  const raw = await prisma.orgWhatsAppConfig.findUnique({ where: { orgId: second }, select: { accessToken: true, atApiKey: true } });
  expect(raw?.accessToken.startsWith("enc:v1:")).toBe(true);
  expect(raw?.atApiKey?.startsWith("enc:v1:")).toBe(true);
  expect((await getOrgWhatsAppConfig(second))?.atApiKey).toBe("old-plain-key");
});

test("a sealed key that cannot be opened is kept, not erased, when settings are saved again", async () => {
  const { keepUnreadable } = await import("@/lib/org-whatsapp-config");
  const { seal } = await import("@/lib/crypto/secret-box");
  const saved = process.env.BETTER_AUTH_SECRET;
  const sealedWithOldKey = seal("token-under-old-key");
  process.env.BETTER_AUTH_SECRET = "a-different-secret-entirely-0123456789";
  try {
    expect(keepUnreadable(sealedWithOldKey, "")).toBe(sealedWithOldKey);
    expect(keepUnreadable(sealedWithOldKey, null)).toBe(sealedWithOldKey);
    expect(keepUnreadable(sealedWithOldKey, "enc:v1:new")).toBe("enc:v1:new");
    expect(keepUnreadable("plain-old", "")).toBe("");
  } finally {
    process.env.BETTER_AUTH_SECRET = saved;
  }
});

test("Eagle's own number sends for Eagle only: a shop without one has no line, and cannot take it (owner, 2026-12-26)", async () => {
  const saved = { ...process.env };
  Object.assign(process.env, { WHATSAPP_BUSINESS_NUMBER: "+256700000000", WHATSAPP_ACCESS_TOKEN: "EAAG-eagle-token-value", WHATSAPP_PHONE_NUMBER_ID: "990000000000001" });
  try {
    // From either site: the scheduler sends for every shop from care's process.
    for (const url of ["https://care.eagleinfosolutions.com", "https://duukar.com"]) {
      process.env.BETTER_AUTH_URL = process.env.NEXT_PUBLIC_APP_URL = url;
      expect(await getWhatsAppConfigForOrg(second)).toBeNull();
      expect(await getWhatsAppConfigForOrg(undefined)).toBeNull();
      expect((await getWhatsAppConfigForOrg(EIS_ORG_ID))?.phoneNumberId).toBe("990000000000001");
    }
    await expect(saveOrgWhatsAppConfig(second, config("990000000000001"))).rejects.toBeInstanceOf(WhatsAppNumberTaken);
  } finally {
    for (const key of ["WHATSAPP_BUSINESS_NUMBER", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "BETTER_AUTH_URL", "NEXT_PUBLIC_APP_URL"]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});

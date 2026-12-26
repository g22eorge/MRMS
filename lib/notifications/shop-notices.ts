/**
 * Sends Duukar's own WhatsApp messages (shop-messages.ts) to the
 * administrators of a business that uses Duukar, from Eagle Info Solutions'
 * number. The rows sit in Eagle's outbox, so its number, its retries and its
 * list of people who replied STOP are the ones used.
 *
 * Every message is off until a platform administrator switches it on, which
 * waits for Meta's approval. Email and the bell go as before whatever this does.
 */
import { askedToStop } from "@/lib/notifications/whatsapp-opt-out";
import { automaticSendAt, nextInWindow } from "@/lib/notifications/client-send-window";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { SHOP_MESSAGES, SHOP_MESSAGE_KEYS, fillShopMessage, type ShopMessageKey } from "@/lib/notifications/shop-messages";
import { whatsappKey } from "@/lib/campaigns/rules";
import { eatDayStart } from "@/lib/date-eat";
import { EIS_ORG_ID } from "@/lib/org";
import { getPlatformSettings, setPlatformSetting } from "@/lib/platform-settings";
import { prisma } from "@/lib/prisma";

const EAT_ZONE = "Africa/Kampala";
const settingKey = (key: ShopMessageKey) => `shop-whatsapp:${key}`;

/** Which messages are switched on. None is, until someone does it. */
export async function shopMessagesOn(): Promise<Set<ShopMessageKey>> {
  const stored = await getPlatformSettings(SHOP_MESSAGE_KEYS.map(settingKey));
  return new Set(SHOP_MESSAGE_KEYS.filter((key) => stored[settingKey(key)] === "on"));
}

export async function setShopMessage(key: ShopMessageKey, on: boolean): Promise<void> {
  await setPlatformSetting(settingKey(key), on ? "on" : "off");
  // Off means off: one waiting for the morning or for another try stops too.
  if (!on) {
    await prisma.outboundMessage.updateMany({
      where: { orgId: EIS_ORG_ID, templateKey: `SHOP_${key}`, status: { in: ["PENDING", "FAILED"] } },
      data: { status: "DEAD", lastError: "This message was switched off before it went." },
    });
  }
}

/**
 * Tell a business's administrators. Returns how many messages went or wait to
 * go. Never throws: a payment or a cancellation must not fail over a message.
 */
export async function sendShopNotice(...args: Parameters<typeof tell>): Promise<number> {
  return (await tell(...args)).told;
}

const NOBODY = { told: 0, failed: 0 };

async function tell(
  orgId: string,
  key: ShopMessageKey,
  values: Record<string, string | null | undefined> = {},
  /** `once`: what this is about, such as an order. A repeat for it is not sent. */
  options: { once?: string } = {},
): Promise<{ told: number; failed: number }> {
  // Eagle is not a customer of its own.
  if (orgId === EIS_ORG_ID) return NOBODY;
  try {
    if (!(await shopMessagesOn()).has(key)) return NOBODY;
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { name: true, users: { where: { role: "ADMIN", isActive: true, phone: { not: null } }, select: { name: true, phone: true }, orderBy: { createdAt: "asc" } } },
    });
    if (!org) return NOBODY;
    const message = SHOP_MESSAGES[key];
    // The outbox is the record: a repeat finds the row the first one wrote.
    const templateVars = JSON.stringify({ shop: orgId, ...(options.once ? { once: options.once } : {}) });
    if (options.once && (await prisma.outboundMessage.findFirst({ where: { orgId: EIS_ORG_ID, templateKey: `SHOP_${key}`, templateVars }, select: { id: true } }))) return NOBODY;
    const sendAt = await automaticSendAt(EIS_ORG_ID);
    const seen = new Set<string>();
    let told = 0;
    let failed = 0;
    for (const admin of org.users) {
      const number = whatsappKey(admin.phone);
      if (!number || seen.has(number)) continue;
      seen.add(number);
      const filled = fillShopMessage(message, { ...values, person: admin.name.trim().split(/\s+/)[0] || "there", business: org.name });
      if (!filled) {
        console.error(`[shop-notices] ${key} for ${orgId} has an empty blank, not sent`);
        return NOBODY;
      }
      if (await askedToStop(EIS_ORG_ID, number)) continue;
      const result = await sendMessage({
        channel: "WHATSAPP",
        orgId: EIS_ORG_ID,
        type: "SHOP_NOTICE",
        to: number,
        body: filled.body,
        templateKey: `SHOP_${key}`,
        templateVars,
        metaTemplateName: message.name,
        metaTemplateLanguage: "en",
        metaTemplateVars: JSON.stringify(filled.values),
        sendAt,
      });
      if (result.status === "FAILED") failed += 1;
      else told += 1;
    }
    return { told, failed };
  } catch (error) {
    console.error(`[shop-notices] ${key} for ${orgId}:`, error instanceof Error ? error.message : error);
    return NOBODY;
  }
}

/**
 * Planned work, to every business that is open, once for the same work:
 * pressing Send again reaches only those not told yet. Returns the businesses
 * told, and those where every message failed.
 */
export async function sendPlannedWork(values: { day: string; from: string; to: string }): Promise<{ told: number; failed: number }> {
  const orgs = await prisma.organization.findMany({ where: { isActive: true, id: { not: EIS_ORG_ID } }, select: { id: true } });
  const businesses = { told: 0, failed: 0 };
  for (const org of orgs) {
    const result = await tell(org.id, "PLANNED_WORK", values, { once: JSON.stringify(values) });
    if (result.told > 0) businesses.told += 1;
    else if (result.failed > 0) businesses.failed += 1;
  }
  return businesses;
}

/** How many open businesses have an administrator with a number to write to. */
export async function shopMessageReach(): Promise<{ businesses: number; withNumber: number }> {
  const open = { isActive: true, id: { not: EIS_ORG_ID } };
  const [businesses, withNumber] = await Promise.all([
    prisma.organization.count({ where: open }),
    prisma.organization.count({ where: { ...open, users: { some: { role: "ADMIN", isActive: true, phone: { not: null } } } } }),
  ]);
  return { businesses, withNumber };
}

const clock = (hour: number, minute: number) => `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, "0")}` : ""} ${hour < 12 ? "AM" : "PM"}`;

/**
 * The words for planned work from the form's day and times, in Kampala time.
 * Refuses work that is over before it starts, or that starts before the
 * message can go: one raised at night waits for the morning.
 */
export function plannedWorkWords(input: { day: string; from: string; to: string }, now = new Date()): { ok: true; values: { day: string; from: string; to: string } } | { ok: false; problem: string } {
  const start = eatDayStart(input.day);
  const time = /^([01]\d|2[0-3]):([0-5]\d)$/;
  const from = time.exec(input.from);
  const to = time.exec(input.to);
  if (!start || !from || !to) return { ok: false, problem: "Choose the day and both times." };
  const minutes = (m: RegExpExecArray) => Number(m[1]) * 60 + Number(m[2]);
  if (minutes(to) <= minutes(from)) return { ok: false, problem: "The end time must be after the start time." };
  const begins = new Date(start.getTime() + minutes(from) * 60_000);
  if (begins <= nextInWindow(now, EAT_ZONE)) return { ok: false, problem: "The message would arrive after the work starts. Messages go out between 8 AM and 8 PM." };
  return {
    ok: true,
    values: {
      day: new Intl.DateTimeFormat("en-GB", { timeZone: EAT_ZONE, weekday: "long", day: "numeric", month: "long" }).format(begins).replace(",", ""),
      from: clock(Number(from[1]), Number(from[2])),
      to: clock(Number(to[1]), Number(to[2])),
    },
  };
}

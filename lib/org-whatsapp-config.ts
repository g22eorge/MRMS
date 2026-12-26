import { EIS_ORG_ID } from "@/lib/org";
import { Prisma } from "@prisma/client";

import { isSealed, isSealedWithCurrentKey, reseal, seal, unseal } from "@/lib/crypto/secret-box";
import { prisma } from "@/lib/prisma";

/**
 * Per-organisation WhatsApp / SMS provider credentials.
 *
 * `OrgWhatsAppConfig` is now a real model. This module previously created the
 * table on every call and then patched in the Africa's Talking columns with
 * `PRAGMA table_info` plus conditional `ALTER TABLE` — the whole apparatus is
 * replaced by migrations.
 *
 * The WhatsApp access token and the Africa's Talking API key are stored sealed
 * (lib/crypto/secret-box.ts): this module seals them on save and opens them on
 * read, so every caller still sees the plain key and nothing else changes.
 */

export interface OrgWhatsAppConfig {
  orgId: string;
  businessNumber: string;
  phoneNumberId: string;
  accessToken: string;
  businessAccountId: string;
  provider: string;
  // Africa's Talking SMS
  atApiKey: string | null;
  atUsername: string | null;
  atSenderId: string | null;
  smsFallback: boolean;
}

type ConfigRow = {
  orgId: string;
  businessNumber: string;
  phoneNumberId: string | null;
  accessToken: string;
  businessAccountId: string | null;
  provider: string;
  atApiKey: string | null;
  atUsername: string | null;
  atSenderId: string | null;
  smsFallback: boolean;
};

/** Open a stored key. One that cannot be opened reads as missing, so nothing is sent with it. */
function openKey(orgId: string, field: string, stored: string | null): string | null {
  try {
    return unseal(stored);
  } catch (error) {
    console.error(`[org-keys] could not open ${field} for org ${orgId}:`, error instanceof Error ? error.message : error);
    return stored === null ? null : "";
  }
}

/** The stored value when it is sealed but cannot be opened and nothing new was typed; otherwise the new one. */
export function keepUnreadable(stored: string | null, next: string | null): string | null {
  if (next) return next;
  if (!stored || !isSealed(stored)) return next;
  try {
    unseal(stored);
    return next;
  } catch {
    return stored;
  }
}

function toConfig(row: ConfigRow): OrgWhatsAppConfig {
  return {
    orgId: row.orgId,
    businessNumber: row.businessNumber,
    // Stored as null when there is no Meta number; callers get "".
    phoneNumberId: row.phoneNumberId ?? "",
    accessToken: openKey(row.orgId, "accessToken", row.accessToken) ?? "",
    // Callers treat this as a plain string; keep the empty-string contract.
    businessAccountId: row.businessAccountId ?? "",
    provider: row.provider,
    atApiKey: openKey(row.orgId, "atApiKey", row.atApiKey),
    atUsername: row.atUsername,
    atSenderId: row.atSenderId,
    smsFallback: row.smsFallback,
  };
}

export async function getOrgWhatsAppConfig(orgId: string): Promise<OrgWhatsAppConfig | null> {
  try {
    const row = await prisma.orgWhatsAppConfig.findUnique({ where: { orgId } });
    return row ? toConfig(row) : null;
  } catch {
    return null;
  }
}

/**
 * Which tenant owns the WhatsApp business number a webhook arrived on.
 *
 * Meta sends `metadata.phone_number_id` on every inbound message, and each org
 * registers its own, so this is the only reliable way to tell whose customer is
 * writing in. Without it the webhook matched clients by phone number across the
 * whole database.
 */
export async function findOrgIdByWhatsAppPhoneNumberId(phoneNumberId: string): Promise<string | null> {
  if (!phoneNumberId) return null;
  try {
    const row = await prisma.orgWhatsAppConfig.findUnique({
      where: { phoneNumberId },
      select: { orgId: true },
    });
    if (row) return row.orgId;
    // Eagle Info sends from the number in the server's settings, not a saved
    // configuration (lib/notifications/whatsapp.ts), so its replies, receipts
    // and STOPs arrive on that number and must come back to Eagle.
    const envNumber = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    return envNumber && envNumber === phoneNumberId ? EIS_ORG_ID : null;
  } catch {
    return null;
  }
}

/** The number is registered to another organisation. `message` is fit to show. */
export class WhatsAppNumberTaken extends Error {
  constructor() {
    super("That WhatsApp Phone Number ID is already registered to another organisation. Check the ID in Meta Business settings.");
    this.name = "WhatsAppNumberTaken";
  }
}

/**
 * Save an organisation's settings. A Meta phone number id belongs to one
 * organisation: inbound messages are routed by it, so a second organisation
 * claiming the same id is refused with `WhatsAppNumberTaken`.
 */
export async function saveOrgWhatsAppConfig(
  orgId: string,
  config: Omit<OrgWhatsAppConfig, "orgId">,
): Promise<void> {
  const phoneNumberId = config.phoneNumberId.trim() || null;
  if (phoneNumberId) {
    // Eagle's number may be in the server's settings only, where the lookup below does not see it.
    if (orgId !== EIS_ORG_ID && phoneNumberId === process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()) throw new WhatsAppNumberTaken();
    const holder = await prisma.orgWhatsAppConfig.findUnique({ where: { phoneNumberId }, select: { orgId: true } });
    if (holder && holder.orgId !== orgId) throw new WhatsAppNumberTaken();
  }
  // A stored key that cannot be opened (the server's key changed) reads as
  // empty, and the settings pages save back what they read. Saving that empty
  // value would erase the sealed key for good, so it is kept instead: it opens
  // again once the right key is back, and a newly typed key still replaces it.
  const stored = await prisma.orgWhatsAppConfig.findUnique({ where: { orgId }, select: { accessToken: true, atApiKey: true } });
  const data = {
    businessNumber: config.businessNumber,
    phoneNumberId,
    accessToken: keepUnreadable(stored?.accessToken ?? null, seal(config.accessToken)) ?? "",
    businessAccountId: config.businessAccountId || null,
    provider: config.provider,
    atApiKey: keepUnreadable(stored?.atApiKey ?? null, seal(config.atApiKey ?? null)),
    atUsername: config.atUsername ?? null,
    atSenderId: config.atSenderId ?? null,
    smsFallback: config.smsFallback,
  };

  try {
    await prisma.orgWhatsAppConfig.upsert({
      where: { orgId },
      create: { orgId, ...data },
      update: data,
    });
  } catch (error) {
    // Two organisations saving the same id at once: the unique index decides.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new WhatsAppNumberTaken();
    throw error;
  }
}

export async function setOrgAtSenderId(orgId: string, senderId: string | null): Promise<void> {
  // Creates a stub row when the org has no WhatsApp config yet, so an SMS
  // sender id can be set independently of the Meta credentials.
  await prisma.orgWhatsAppConfig.upsert({
    where: { orgId },
    create: {
      orgId,
      businessNumber: "",
      phoneNumberId: null,
      accessToken: "",
      businessAccountId: null,
      provider: "meta",
      atSenderId: senderId,
    },
    update: { atSenderId: senderId },
  });
}

export async function deleteOrgWhatsAppConfig(orgId: string): Promise<void> {
  await prisma.orgWhatsAppConfig.deleteMany({ where: { orgId } });
}

/**
 * Seal every stored key that is still plain, or sealed with an older key.
 * Runs once when the server starts (instrumentation.ts) and can run again at
 * any time: a key already sealed with the current key is left alone. Each row
 * is written only if its keys have not changed since they were read, so a
 * business saving its settings at the same moment keeps its own save.
 */
export async function sealStoredProviderKeys(): Promise<{ sealed: number; failed: number }> {
  const rows = await prisma.orgWhatsAppConfig.findMany({ select: { orgId: true, accessToken: true, atApiKey: true } });
  let sealed = 0;
  let failed = 0;
  for (const row of rows) {
    const tokenDone = !row.accessToken || isSealedWithCurrentKey(row.accessToken);
    const keyDone = !row.atApiKey || isSealedWithCurrentKey(row.atApiKey);
    if (tokenDone && keyDone) continue;
    try {
      const { count } = await prisma.orgWhatsAppConfig.updateMany({
        where: { orgId: row.orgId, accessToken: row.accessToken, atApiKey: row.atApiKey },
        data: { accessToken: reseal(row.accessToken) ?? "", atApiKey: reseal(row.atApiKey) },
      });
      sealed += count;
    } catch (error) {
      failed += 1;
      console.error(`[org-keys] could not seal keys for org ${row.orgId}:`, error instanceof Error ? error.message : error);
    }
  }
  return { sealed, failed };
}

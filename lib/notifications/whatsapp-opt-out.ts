/**
 * The numbers that asked for no automatic WhatsApp from a business. Kept by
 * number rather than on the client, so it also covers someone who is not a
 * client yet and an opt-out list brought in from elsewhere. The outbox asks
 * askedToStop before it delivers (lib/notifications/whatsapp-outbox).
 */
import { phoneSpellings, whatsappKey } from "@/lib/campaigns/rules";
import { prisma } from "@/lib/prisma";

export async function askedToStop(orgId: string, phone: string | null | undefined): Promise<boolean> {
  const key = whatsappKey(phone);
  if (!key) return false;
  const row = await prisma.whatsAppOptOut.findFirst({ where: { orgId, phone: key, resumedAt: null }, select: { id: true } });
  return row !== null;
}

export async function stopWhatsApp(orgId: string, phone: string, source: string, at = new Date()): Promise<boolean> {
  const key = whatsappKey(phone);
  if (!key) return false;
  await prisma.whatsAppOptOut.upsert({
    where: { orgId_phone: { orgId, phone: key } },
    create: { orgId, phone: key, source, stoppedAt: at },
    update: { source, stoppedAt: at, resumedAt: null },
  });
  return true;
}

export async function resumeWhatsApp(orgId: string, phone: string, at = new Date()): Promise<void> {
  const key = whatsappKey(phone);
  if (!key) return;
  await prisma.whatsAppOptOut.updateMany({ where: { orgId, phone: key, resumedAt: null }, data: { resumedAt: at } });
}

/**
 * Bring in a list of numbers that opted out elsewhere, such as the log kept
 * with a broadcast list. Their offers are switched off too. A number already
 * on the list is left as it is, so one that later sent START stays on.
 */
export async function importOptOuts(orgId: string, phones: string[], source: string): Promise<{ added: number; known: number; unreadable: number }> {
  const result = { added: 0, known: 0, unreadable: 0 };
  const keys = new Set<string>();
  for (const phone of phones) {
    const key = whatsappKey(phone);
    // Shorter than any number with its country code, so not a number to keep.
    if (!key || key.length < 10 || key.length > 15) result.unreadable += 1;
    else keys.add(key);
  }
  const now = new Date();
  for (const key of keys) {
    const existing = await prisma.whatsAppOptOut.findFirst({ where: { orgId, phone: key }, select: { id: true } });
    if (existing) { result.known += 1; continue; }
    await stopWhatsApp(orgId, key, source, now);
    const phones = phoneSpellings(key);
    await prisma.client.updateMany({ where: { orgId, phone: { in: phones }, campaignOptOutAt: null }, data: { campaignOptOutAt: now } });
    await prisma.lead.updateMany({ where: { orgId, phone: { in: phones }, campaignOptOutAt: null }, data: { campaignOptOutAt: now } });
    result.added += 1;
  }
  return result;
}

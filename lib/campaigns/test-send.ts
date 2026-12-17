/**
 * Send one campaign message to a number or address the sender types, so they
 * can read it on a real phone or inbox before it goes to customers. It is the
 * message a contact would get, by the same route, and it is written to the
 * outbox like any other. It adds nobody to the campaign.
 */
import { prisma } from "@/lib/prisma";
import { phoneLookupVariants } from "@/lib/phone";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { campaignMessage } from "@/lib/campaigns/message";
import { insideReplyWindow, replyWindowStart, whatsappKey } from "@/lib/campaigns/rules";

export type TestSendResult = { ok: true; sentTo: string } | { ok: false; error: string };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** The address or number as it will be used, or what is wrong with it. */
export function testRecipient(type: "EMAIL" | "SMS" | "WHATSAPP", typed: string): { to: string } | { error: string } {
  const value = typed.trim();
  if (type === "EMAIL") {
    return EMAIL.test(value) ? { to: value } : { error: "Type the email address to send the test to." };
  }
  const digits = value.replace(/\D+/g, "");
  if (digits.length < 9 || digits.length > 15 || /[a-z@]/i.test(value)) {
    return { error: "Type the phone number to send the test to, for example 0772 123456." };
  }
  return { to: value };
}

export async function sendCampaignTest(
  orgId: string,
  campaignId: string,
  typed: string,
  senderName: string | null | undefined,
  now = new Date(),
): Promise<TestSendResult> {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, orgId },
    select: { name: true, type: true, subject: true, body: true },
  });
  if (!campaign) return { ok: false, error: "Campaign not found." };
  if (campaign.type === "CALL") return { ok: false, error: "A call campaign is a list to phone. There is no message to test." };

  const recipient = testRecipient(campaign.type, typed);
  if ("error" in recipient) return { ok: false, error: recipient.error };
  const to = recipient.to;

  // Someone who replied STOP gets no campaign, a test one included (AN3).
  const match = campaign.type === "EMAIL"
    ? { email: { equals: to, mode: "insensitive" as const } }
    : { phone: { in: phoneLookupVariants(to) } };
  const [optedClient, optedLead] = await Promise.all([
    prisma.client.findFirst({ where: { orgId, campaignOptOutAt: { not: null }, ...match }, select: { id: true } }),
    prisma.lead.findFirst({ where: { orgId, campaignOptOutAt: { not: null }, ...match }, select: { id: true } }),
  ]);
  if (optedClient || optedLead) return { ok: false, error: `Not sent: ${to} asked not to get offers.` };

  let wroteRecently = false;
  let template: { name: string; language: string } | null = null;
  if (campaign.type === "WHATSAPP") {
    const key = whatsappKey(to);
    const [recent, org] = await Promise.all([
      key
        ? prisma.inboundMessage.findFirst({
            where: { orgId, from: key, timestamp: { gte: replyWindowStart(now) } },
            orderBy: { timestamp: "desc" },
            select: { timestamp: true },
          })
        : null,
      prisma.organization.findUnique({
        where: { id: orgId },
        select: { campaignWhatsAppTemplate: true, campaignWhatsAppTemplateLanguage: true },
      }),
    ]);
    wroteRecently = insideReplyWindow(recent?.timestamp, now);
    const name = org?.campaignWhatsAppTemplate?.trim();
    template = name ? { name, language: org?.campaignWhatsAppTemplateLanguage?.trim() || "en" } : null;
  }

  const message = campaignMessage(orgId, campaign, { fullName: senderName, to }, { wroteRecently, template });
  if ("skip" in message) return { ok: false, error: `Not sent: ${to} ${message.skip}.` };

  try {
    const result = await sendMessage(message);
    if (result.status === "FAILED") return { ok: false, error: `Not sent: ${result.error ?? "the provider refused it"}` };
    return { ok: true, sentTo: to };
  } catch (err) {
    return { ok: false, error: `Not sent: ${err instanceof Error ? err.message : String(err)}` };
  }
}

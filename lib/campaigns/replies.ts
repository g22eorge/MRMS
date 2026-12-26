/**
 * What an inbound WhatsApp message means for campaigns.
 *
 * STOP in answer to an offer stops the offers; STOP in answer to a repair or
 * payment message, or STOP ALL, stops everything the system sends by itself
 * on WhatsApp (lib/notifications/whatsapp-opt-out-rules). START undoes both.
 * It is kept by number, so it holds for someone who is no client yet. Any other
 * reply within a week of a campaign message marks that contact as having
 * replied, which staff used to tick by hand.
 */
import { prisma } from "@/lib/prisma";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { resumeWhatsApp, stopWhatsApp } from "@/lib/notifications/whatsapp-opt-out";
import { STOP_ANSWER_KEY, stopMeansEverything } from "@/lib/notifications/whatsapp-opt-out-rules";
import { OPT_IN_CONFIRMATION, OPT_OUT_CONFIRMATION, STOP_ALL_CONFIRMATION, campaignKeyword, phoneSpellings } from "@/lib/campaigns/rules";

const REPLY_COUNTS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

export type CampaignReplyOutcome = "opted-out" | "stopped" | "opted-in" | "replied" | "none";

export async function campaignReplyReceived(input: { orgId: string; from: string; body: string | null; at: Date }): Promise<CampaignReplyOutcome> {
  const { orgId, from, body, at } = input;
  const phones = phoneSpellings(from);
  const [clients, leads] = await Promise.all([
    prisma.client.findMany({ where: { orgId, phone: { in: phones } }, select: { id: true, campaignOptOutAt: true } }),
    prisma.lead.findMany({ where: { orgId, phone: { in: phones } }, select: { id: true, campaignOptOutAt: true } }),
  ]);
  const keyword = campaignKeyword(body);
  if (!keyword && clients.length === 0 && leads.length === 0) return "none";
  const clientIds = clients.map((c) => c.id);
  const leadIds = leads.map((l) => l.id);
  const theirs = { orgId, OR: [{ clientId: { in: clientIds } }, { leadId: { in: leadIds } }] };

  if (keyword) {
    const optOut = keyword === "START" ? null : at;
    const everything = keyword !== "START" && stopMeansEverything({
      word: keyword,
      lastMessageType: await lastMessageType(orgId, phones),
      offersAlreadyOff: [...clients, ...leads].some((p) => p.campaignOptOutAt !== null),
    });
    if (everything) await stopWhatsApp(orgId, from, "Replied STOP", at);
    if (keyword === "START") await resumeWhatsApp(orgId, from, at);
    await prisma.$transaction([
      prisma.client.updateMany({ where: { orgId, id: { in: clientIds } }, data: { campaignOptOutAt: optOut } }),
      prisma.lead.updateMany({ where: { orgId, id: { in: leadIds } }, data: { campaignOptOutAt: optOut } }),
      ...(optOut
        ? [prisma.campaignContact.updateMany({ where: { ...theirs, status: { in: ["PENDING", "SENT", "OPENED"] } }, data: { status: "OPTED_OUT" } })]
        : []),
    ]);
    // They have just written, so free text is allowed. A failure to confirm
    // must not undo the opt-out, which is already saved.
    await sendMessage({
      channel: "WHATSAPP",
      orgId,
      to: from,
      body: keyword === "START" ? OPT_IN_CONFIRMATION : everything ? STOP_ALL_CONFIRMATION : OPT_OUT_CONFIRMATION,
      type: "CAMPAIGN_MESSAGE",
      templateKey: STOP_ANSWER_KEY,
      clientId: clientIds[0],
      onFailure: "dead",
    }).catch(() => null);
    return keyword === "START" ? "opted-in" : everything ? "stopped" : "opted-out";
  }

  const marked = await prisma.campaignContact.updateMany({
    where: { ...theirs, status: { in: ["SENT", "OPENED"] }, sentAt: { gte: new Date(at.getTime() - REPLY_COUNTS_FOR_MS) } },
    data: { status: "RESPONDED", repliedAt: at },
  });
  return marked.count > 0 ? "replied" : "none";
}

/** What the last WhatsApp we sent this number was, which a STOP answers. */
async function lastMessageType(orgId: string, phones: string[]): Promise<string | null> {
  const last = await prisma.outboundMessage.findFirst({
    where: {
      orgId, channel: "WHATSAPP", status: "SENT", to: { in: phones },
      OR: [{ templateKey: null }, { templateKey: { not: STOP_ANSWER_KEY } }],
    },
    orderBy: { sentAt: "desc" },
    select: { type: true },
  });
  return last?.type ?? null;
}

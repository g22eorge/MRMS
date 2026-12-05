/**
 * What an inbound WhatsApp message means for campaigns.
 *
 * STOP opts the person out of campaigns (and only campaigns: repair updates,
 * invoices and receipts still reach them); START opts them back in. Any other
 * reply within a week of a campaign message marks that contact as having
 * replied, which staff used to tick by hand.
 */
import { prisma } from "@/lib/prisma";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { OPT_IN_CONFIRMATION, OPT_OUT_CONFIRMATION, campaignKeyword, phoneSpellings } from "@/lib/campaigns/rules";

const REPLY_COUNTS_FOR_MS = 7 * 24 * 60 * 60 * 1000;

export type CampaignReplyOutcome = "opted-out" | "opted-in" | "replied" | "none";

export async function campaignReplyReceived(input: { orgId: string; from: string; body: string | null; at: Date }): Promise<CampaignReplyOutcome> {
  const { orgId, from, body, at } = input;
  const phones = phoneSpellings(from);
  const [clients, leads] = await Promise.all([
    prisma.client.findMany({ where: { orgId, phone: { in: phones } }, select: { id: true } }),
    prisma.lead.findMany({ where: { orgId, phone: { in: phones } }, select: { id: true } }),
  ]);
  if (clients.length === 0 && leads.length === 0) return "none";
  const clientIds = clients.map((c) => c.id);
  const leadIds = leads.map((l) => l.id);
  const theirs = { orgId, OR: [{ clientId: { in: clientIds } }, { leadId: { in: leadIds } }] };

  const keyword = campaignKeyword(body);
  if (keyword) {
    const optOut = keyword === "STOP" ? at : null;
    await prisma.$transaction([
      prisma.client.updateMany({ where: { orgId, id: { in: clientIds } }, data: { campaignOptOutAt: optOut } }),
      prisma.lead.updateMany({ where: { orgId, id: { in: leadIds } }, data: { campaignOptOutAt: optOut } }),
      ...(keyword === "STOP"
        ? [prisma.campaignContact.updateMany({ where: { ...theirs, status: { in: ["PENDING", "SENT", "OPENED"] } }, data: { status: "OPTED_OUT" } })]
        : []),
    ]);
    // They have just written, so free text is allowed. A failure to confirm
    // must not undo the opt-out, which is already saved.
    await sendMessage({
      channel: "WHATSAPP",
      orgId,
      to: from,
      body: keyword === "STOP" ? OPT_OUT_CONFIRMATION : OPT_IN_CONFIRMATION,
      type: "CAMPAIGN_MESSAGE",
      clientId: clientIds[0],
      onFailure: "dead",
    }).catch(() => null);
    return keyword === "STOP" ? "opted-out" : "opted-in";
  }

  const marked = await prisma.campaignContact.updateMany({
    where: { ...theirs, status: { in: ["SENT", "OPENED"] }, sentAt: { gte: new Date(at.getTime() - REPLY_COUNTS_FOR_MS) } },
    data: { status: "RESPONDED", repliedAt: at },
  });
  return marked.count > 0 ? "replied" : "none";
}

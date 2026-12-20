/**
 * Send a campaign to the next slice of its pending contacts.
 *
 * One function for the Send button and the schedule, so both obey the same
 * rules: a person who opted out is never messaged, every attempt is written to
 * the outbox before it is delivered, and a contact is claimed before it is
 * messaged so two senders cannot both reach the same person.
 *
 * WhatsApp accepts free text only to someone who wrote in the last 24 hours.
 * Everyone else gets the organisation's approved template; without one they
 * are left pending and named, never marked sent.
 */
import { campaignEmailLimitNote, campaignEmailsLeftToday } from "@/lib/campaigns/allowance";
import { getOrgAccess } from "@/lib/billing-access";
import { orgsWithModule } from "@/lib/module-where";
import type { CampaignType, Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { campaignMessage } from "@/lib/campaigns/message";
import { insideReplyWindow, replyWindowStart, whatsappKey } from "@/lib/campaigns/rules";

export type CampaignSendResult = {
  sent: number;
  skipped: number;
  failed: number;
  remaining: boolean;
  errors: string[];
};

export const PAUSED_MESSAGE = "This campaign is paused. Resume it to send.";

const BATCH_SIZE = 200;
const CHUNK_SIZE = 10;

type Outcome = { outcome: "sent" | "taken" } | { outcome: "skipped" | "failed"; note: string };

export async function sendCampaignBatch(orgId: string, campaignId: string, now = new Date()): Promise<CampaignSendResult | { error: string; status: number }> {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, orgId },
    select: { id: true, name: true, type: true, subject: true, body: true, status: true },
  });
  if (!campaign) return { error: "Campaign not found", status: 404 };
  if (campaign.status === "CANCELLED" || campaign.status === "COMPLETED") {
    return { error: `This campaign is ${campaign.status.toLowerCase()}`, status: 400 };
  }
  // Paused means nothing goes out, by the button or by the schedule.
  if (campaign.status === "PAUSED") return { error: PAUSED_MESSAGE, status: 400 };

  const person = { fullName: true, phone: true, email: true, campaignOptOutAt: true } as const;
  const contacts = await prisma.campaignContact.findMany({
    where: { campaignId: campaign.id, orgId, status: "PENDING" },
    select: { id: true, clientId: true, leadId: true, lead: { select: person }, client: { select: person } },
    orderBy: { createdAt: "asc" },
    take: BATCH_SIZE + 1,
  });
  if (contacts.length === 0) return { sent: 0, skipped: 0, failed: 0, remaining: false, errors: ["Nothing pending"] };
  let batch = contacts.slice(0, BATCH_SIZE);
  let remaining = contacts.length > BATCH_SIZE;
  const capNotes: string[] = [];

  // Email goes from a shared address, so each business has a day's allowance
  // (lib/campaigns/allowance.ts). Past it, the rest wait for tomorrow.
  if (campaign.type === "EMAIL") {
    const allowance = await campaignEmailsLeftToday(orgId, now);
    if (allowance.left <= 0) {
      return { sent: 0, skipped: 0, failed: 0, remaining: true, errors: [campaignEmailLimitNote(allowance.limit)] };
    }
    if (batch.length > allowance.left) {
      batch = batch.slice(0, allowance.left);
      remaining = true;
      capNotes.push(campaignEmailLimitNote(allowance.limit));
    }
  }

  if (campaign.type === "CALL") {
    return { sent: 0, skipped: batch.length, failed: 0, remaining, errors: ["A call campaign is a list to phone: work it by hand and mark each contact."] };
  }

  const type: CampaignType = campaign.type;
  const subject = campaign.subject || campaign.name;

  // Who may still be sent free text on WhatsApp, in one query for the batch.
  let wroteRecently = new Set<string>();
  let template: { name: string; language: string } | null = null;
  if (type === "WHATSAPP") {
    const keys = batch.map((c) => whatsappKey((c.client ?? c.lead)?.phone)).filter((k): k is string => Boolean(k));
    const [recent, org] = await Promise.all([
      keys.length === 0
        ? []
        : prisma.inboundMessage.findMany({
            where: { orgId, from: { in: keys }, timestamp: { gte: replyWindowStart(now) } },
            select: { from: true, timestamp: true },
          }),
      prisma.organization.findUnique({
        where: { id: orgId },
        select: { campaignWhatsAppTemplate: true, campaignWhatsAppTemplateLanguage: true },
      }),
    ]);
    wroteRecently = new Set(recent.filter((m) => insideReplyWindow(m.timestamp, now)).map((m) => m.from));
    const name = org?.campaignWhatsAppTemplate?.trim();
    template = name ? { name, language: org?.campaignWhatsAppTemplateLanguage?.trim() || "en" } : null;
  }

  async function sendOne(contact: (typeof batch)[number]): Promise<Outcome> {
    const who = contact.client ?? contact.lead;
    const name = who?.fullName ?? "there";

    if (who?.campaignOptOutAt) {
      await prisma.campaignContact.updateMany({ where: { id: contact.id, orgId, status: "PENDING" }, data: { status: "OPTED_OUT" } });
      return { outcome: "skipped", note: `${name}: asked not to get offers` };
    }

    const to = type === "EMAIL" ? who?.email : who?.phone;
    if (!to) return { outcome: "skipped", note: `${name}: no ${type === "EMAIL" ? "email address" : "phone number"} on record` };

    const message = campaignMessage(
      orgId,
      { name: campaign!.name, type, subject, body: campaign!.body },
      { fullName: who?.fullName, to, clientId: contact.clientId, leadId: contact.client ? null : contact.leadId },
      { wroteRecently: wroteRecently.has(whatsappKey(to) ?? ""), template },
    );
    if ("skip" in message) return { outcome: "skipped", note: `${name}: ${message.skip}` };

    // Claim the contact before sending. Two sends (two tabs, a second click,
    // the schedule and a person) read the same pending list; only the one
    // whose claim lands goes on to message the customer.
    const claimed = await prisma.campaignContact.updateMany({
      where: { id: contact.id, orgId, status: "PENDING" },
      data: { status: "SENT", sentAt: new Date() },
    });
    if (claimed.count === 0) return { outcome: "taken" };
    const unclaim = () =>
      prisma.campaignContact
        .updateMany({ where: { id: contact.id, orgId, status: "SENT" }, data: { status: "PENDING", sentAt: null } })
        .catch(() => null);

    try {
      // Not sent: the contact goes back to pending so the next send tries
      // again. onFailure "dead" closes the outbox row, keeping its error
      // visible, so the retry sweep cannot also deliver it and message the
      // customer twice.
      const result = await sendMessage(message);
      if (result.status === "FAILED") {
        await unclaim();
        return { outcome: "failed", note: `${name}: ${result.error ?? "Send failed"}` };
      }
      return { outcome: "sent" };
    } catch (err) {
      await unclaim();
      // One unreachable contact must not abandon the rest of the list.
      return { outcome: "failed", note: `${name}: ${err instanceof Error ? err.message : String(err)}` };
    }
  }

  let sent = 0, skipped = 0, failed = 0;
  const errors: string[] = [...capNotes];
  const note = (msg: string) => { if (errors.length < 5) errors.push(msg); };

  let stopped = false;
  for (let i = 0; i < batch.length; i += CHUNK_SIZE) {
    // Paused or cancelled while this batch runs: the rest wait (AN2).
    if (i > 0) {
      const current = await prisma.campaign.findFirst({ where: { id: campaign.id, orgId }, select: { status: true } });
      if (!current || current.status === "PAUSED" || current.status === "CANCELLED" || current.status === "COMPLETED") { stopped = true; break; }
    }
    const results = await Promise.allSettled(batch.slice(i, i + CHUNK_SIZE).map(sendOne));
    for (const r of results) {
      if (r.status === "rejected") {
        failed += 1;
        note(r.reason instanceof Error ? r.reason.message : String(r.reason));
      } else if (r.value.outcome === "sent") sent += 1;
      else if (r.value.outcome === "skipped") { skipped += 1; note(r.value.note); }
      else if (r.value.outcome === "failed") { failed += 1; note(r.value.note); }
      // "taken": another send is handling it.
    }
  }

  // Only from draft: a pause or cancel made while this batch ran stands (AN2).
  if (sent > 0 && campaign.status === "DRAFT") {
    await prisma.campaign.updateMany({ where: { id: campaign.id, orgId, status: "DRAFT" }, data: { status: "ACTIVE", startedAt: new Date() } });
  }

  return { sent, skipped, failed, remaining: remaining || stopped, errors };
}

/**
 * Which campaigns the schedule should send now: those whose send time has
 * come and that the schedule has not sent yet.
 *
 * A draft is due as soon as its time comes. An active campaign is due when
 * it was made active before its send time (marked Active by hand, or partly
 * sent with the Send button): its start is then earlier than its send time.
 * The schedule moves the start to the moment it sends, which is at or after
 * the send time, so the same campaign is not due a second time. Paused,
 * completed and cancelled campaigns are never due.
 */
/** How late the schedule may be and still send a campaign made active by hand. */
const ACTIVE_CATCH_UP_MS = 24 * 60 * 60 * 1000;

export function dueCampaignsWhere(now: Date) {
  return {
    scheduledAt: { lte: now },
    // Not for a business switched off by the platform (owner, 2026-12-20).
    org: { ...orgsWithModule("SALES"), isActive: true },
    type: { not: "CALL" },
    OR: [
      // Never one that has already sent (AN1).
      { status: "DRAFT", startedAt: null },
      // Only a send time in the last day. Without the limit, the first run
      // after this rule shipped would send every old active campaign whose
      // time passed long ago; those wait for the Send button instead.
      {
        status: "ACTIVE",
        scheduledAt: { lte: now, gte: new Date(now.getTime() - ACTIVE_CATCH_UP_MS) },
        OR: [{ startedAt: null }, { startedAt: { lt: prisma.campaign.fields.scheduledAt } }],
      },
    ],
  } satisfies Prisma.CampaignWhereInput;
}

/**
 * Send every campaign whose scheduled time has come. A campaign is tried
 * once: it is marked as started by the schedule whether or not anything
 * went, so a campaign that cannot send (WhatsApp not connected, say) is not
 * retried every few minutes with a fresh pile of failed messages. Staff
 * press Send for whatever is left.
 */
export async function sendDueCampaigns(now = new Date()): Promise<{ campaigns: number; sent: number; skipped: number; failed: number }> {
  const due = await prisma.campaign.findMany({
    where: dueCampaignsWhere(now),
    select: { id: true, orgId: true },
    orderBy: { scheduledAt: "asc" },
    take: 20,
  });
  const total = { campaigns: 0, sent: 0, skipped: 0, failed: 0 };
  for (const campaign of due) {
    // A business whose trial ended or whose plan lapsed cannot press Send, so
    // the schedule does not send for it either (owner, 2026-12-20).
    const org = await prisma.organization.findUnique({
      where: { id: campaign.orgId },
      select: { plan: true, billingStatus: true, trialEndsAt: true, planRenewsAt: true, planCancelledAt: true, isActive: true },
    });
    if (getOrgAccess(org).isSuspended) continue;
    // The claim: the campaign is active and started now, so it is no longer
    // due and a second scheduler tick finds nothing.
    const claimed = await prisma.campaign.updateMany({
      where: { id: campaign.id, orgId: campaign.orgId, ...dueCampaignsWhere(now) },
      data: { status: "ACTIVE", startedAt: now },
    });
    if (claimed.count === 0) continue;
    total.campaigns += 1;
    try {
      for (let round = 0; round < 10; round += 1) {
        const result = await sendCampaignBatch(campaign.orgId, campaign.id, now);
        if ("error" in result) break;
        total.sent += result.sent;
        total.skipped += result.skipped;
        total.failed += result.failed;
        // Stop when the slice made no progress: what is left needs a person.
        if (!result.remaining || result.sent === 0) break;
      }
    } catch (err) {
      console.error(`[campaigns] scheduled send of ${campaign.id} failed:`, err);
    }
  }
  return total;
}

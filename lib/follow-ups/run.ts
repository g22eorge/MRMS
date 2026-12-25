/**
 * The daily follow-ups: "is it working well?" a week after a repair or sale,
 * and an offer to check it at six months.
 *
 * A client gets at most one in 30 days, whatever they brought in or bought.
 * Nobody is asked while they have a repair open or a complaint unresolved,
 * nobody who asked for no offers is messaged, and the six-month one is only
 * for a client who has not been back since.
 *
 * WhatsApp delivers a business's first message only as wording Meta approved.
 * Without that, a client who has not just written gets an email, or nothing.
 */
import { getOrgAccess } from "@/lib/billing-access";
import { OPEN_JOB_STATUSES } from "@/lib/ai/business-metrics";
import { insideReplyWindow, replyWindowStart, whatsappKey } from "@/lib/campaigns/rules";
import { unsubscribeUrl, withUnsubscribeFooter } from "@/lib/campaigns/unsubscribe";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import {
  FOLLOW_UP_LANGUAGE,
  dueBetween,
  emailText,
  followUpTemplate,
  namesGoods,
  shortItemName,
  templateParams,
  whatsAppText,
  worthAsking,
  type FollowUpSource,
  type FollowUpStage,
} from "@/lib/follow-ups/messages";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { automaticSendAt } from "@/lib/notifications/client-send-window";
import { businessNameFor } from "@/lib/notifications/client-words";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { callableNumbers } from "@/lib/phone";
import { prisma } from "@/lib/prisma";
import { clientWordsFor } from "@/lib/trades/client-words";
import { loadOrgTrade } from "@/lib/trades/org-trade";

const GAP_MS = 30 * 86_400_000;

type Due = { stage: FollowUpStage; source: FollowUpSource; sourceId: string; clientId: string; item: string; at: Date; jobId?: string; invoiceId?: string };
export type FollowUpSummary = { queued: number; preview: number; failed: number; skipped: number; unreachable: number };

async function dueRepairs(orgId: string, stage: FollowUpStage, now: Date): Promise<Due[]> {
  const { from, to } = dueBetween(stage, now);
  const range = { gt: from, lte: to };
  const [trade, jobs] = await Promise.all([
    loadOrgTrade(orgId),
    prisma.job.findMany({
      where: {
        orgId,
        status: { in: ["DELIVERED", "COMPLETED", "CLOSED"] },
        completedAt: { not: null },
        OR: [{ deliveredAt: range }, { deliveredAt: null, completedAt: range }],
        // Returned unrepaired, or turned down: there is no work to ask about.
        AND: [
          { OR: [{ recommendationOption: null }, { recommendationOption: "PROCEED_REPAIR" }] },
          { OR: [{ clientApproved: null }, { clientApproved: true }] },
        ],
      },
      select: { id: true, clientId: true, brand: true, model: true, deliveredAt: true, completedAt: true },
    }),
  ]);
  // Another trade has its own service reminder (lib/trades/reminders).
  if (stage === "SIX_MONTHS" && trade.stages) return [];
  const { item } = clientWordsFor(trade.template);
  return jobs.map((j) => ({
    stage, source: "REPAIR", sourceId: j.id, jobId: j.id, clientId: j.clientId,
    item: (trade.stages ? "" : shownDeviceName(j.brand, j.model)) || item,
    at: (j.deliveredAt ?? j.completedAt)!,
  }));
}

async function dueSales(orgId: string, stage: FollowUpStage, now: Date, minAmount: number): Promise<Due[]> {
  const { from, to } = dueBetween(stage, now);
  const range = { gt: from, lte: to };
  const [sales, invoices] = await Promise.all([
    prisma.sale.findMany({
      where: { orgId, status: "PAID", clientId: { not: null }, createdAt: range },
      select: {
        id: true, clientId: true, createdAt: true, totalAmount: true, exchangeRateToBase: true,
        items: { select: { description: true, lineTotal: true, partId: true } },
      },
    }),
    prisma.invoice.findMany({
      where: { orgId, status: "PAID", jobId: null, clientId: { not: null }, issuedAt: range },
      select: {
        id: true, clientId: true, issuedAt: true, invoiceType: true, totalAmount: true, exchangeRateToBase: true,
        lines: { select: { description: true, lineTotal: true, sourceType: true } },
      },
    }),
  ]);
  const rows = [
    ...sales.map((s) => ({ ...s, lines: s.items.map((l) => ({ ...l, goods: l.partId !== null || namesGoods(l.description) })), at: s.createdAt, invoiceId: undefined })),
    ...invoices.map((i) => ({
      ...i,
      // Goods from stock, or typed by name. Labour is not something they bought.
      lines: i.lines.map((l) => ({ ...l, goods: l.sourceType === "Part" || (i.invoiceType !== "CONTRACT" && namesGoods(l.description)) })),
      at: i.issuedAt, invoiceId: i.id,
    })),
  ];
  return rows.flatMap((r) => {
    if (Number(r.totalAmount) * Number(r.exchangeRateToBase ?? 1) < minAmount) return [];
    // What they mainly came for. A laptop we cannot name is not swapped for its mouse.
    const main = [...r.lines].sort((a, b) => Number(b.lineTotal) - Number(a.lineTotal))[0];
    const item = main?.goods && worthAsking(main.description) ? shortItemName(main.description) : "";
    return item && r.clientId ? [{ stage, source: "SALE" as const, sourceId: r.id, invoiceId: r.invoiceId, clientId: r.clientId, item, at: r.at }] : [];
  });
}

/** Clients who came in or bought something after the visit being followed up. */
async function cameBackSince(orgId: string, due: Due): Promise<boolean> {
  const after = { gt: due.at };
  const clientId = due.clientId;
  const [job, sale, invoice] = await Promise.all([
    prisma.job.findFirst({ where: { orgId, clientId, receivedAt: after }, select: { id: true } }),
    prisma.sale.findFirst({ where: { orgId, clientId, createdAt: after, status: { not: "VOID" } }, select: { id: true } }),
    prisma.invoice.findFirst({ where: { orgId, clientId, jobId: null, issuedAt: after, status: { in: ["ISSUED", "PAID"] }, ...(due.invoiceId ? { id: { not: due.invoiceId } } : {}) }, select: { id: true } }),
  ]);
  return Boolean(job || sale || invoice);
}

export async function runFollowUps(orgId: string, now = new Date()): Promise<FollowUpSummary> {
  const summary: FollowUpSummary = { queued: 0, preview: 0, failed: 0, skipped: 0, unreachable: 0 };
  const settings = await prisma.followUpSettings.findUnique({ where: { orgId } });
  if (!settings?.enabled) return summary;
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { plan: true, billingStatus: true, trialEndsAt: true, planRenewsAt: true, planCancelledAt: true, isActive: true },
  });
  if (!org?.isActive || getOrgAccess(org).isSuspended) return summary;

  // The week's question first: it matters more than the offer.
  const due = (await Promise.all([
    dueRepairs(orgId, "WEEK", now),
    dueSales(orgId, "WEEK", now, settings.minSaleAmount),
    dueRepairs(orgId, "SIX_MONTHS", now),
    dueSales(orgId, "SIX_MONTHS", now, settings.minSaleAmount),
  ])).flat();
  // One per client: several devices collected together are one conversation.
  const perClient = new Map<string, Due>();
  for (const d of due) {
    const held = perClient.get(d.clientId);
    if (!held || (held.stage === d.stage && d.at > held.at)) perClient.set(d.clientId, d);
  }
  if (perClient.size === 0) return summary;

  const [business, branding] = await Promise.all([businessNameFor(orgId), getDocumentBrandingSettings(orgId)]);
  const phone = callableNumbers(branding.companyContacts)[0]?.display ?? null;

  for (const d of perClient.values()) {
    try {
      const outcome = await followUpOne(orgId, d, { settings, business, phone, now });
      summary[outcome] += 1;
    } catch (error) {
      // One client's bad record must not stop the rest.
      console.error("[follow-ups] one client failed", { orgId, sourceId: d.sourceId, error });
      summary.failed += 1;
    }
  }
  return summary;
}

async function followUpOne(
  orgId: string,
  d: Due,
  ctx: { settings: { dryRun: boolean; whatsAppApproved: boolean }; business: string; phone: string | null; now: Date },
): Promise<keyof FollowUpSummary> {
  const { now } = ctx;
  const { dryRun, whatsAppApproved } = ctx.settings;
  const client = await prisma.client.findFirst({
    where: { id: d.clientId, orgId },
    select: { fullName: true, phone: true, email: true, campaignOptOutAt: true },
  });
  if (!client || client.campaignOptOutAt) return "skipped";

  const [recent, openJob, complaint] = await Promise.all([
    // A preview never counts as the message, but is not written twice.
    prisma.outboundMessage.findFirst({
      where: {
        orgId, clientId: d.clientId, type: "CLIENT_FOLLOW_UP", createdAt: { gte: new Date(now.getTime() - GAP_MS) },
        ...(dryRun ? {} : { status: { not: "PREVIEW" } }),
      },
      select: { id: true },
    }),
    prisma.job.findFirst({ where: { orgId, clientId: d.clientId, status: { in: [...OPEN_JOB_STATUSES] } }, select: { id: true } }),
    prisma.complaint.findFirst({ where: { orgId, clientId: d.clientId, status: { notIn: ["RESOLVED", "CLOSED"] } }, select: { id: true } }),
  ]);
  if (recent || openJob || complaint) return "skipped";
  if (d.stage === "SIX_MONTHS" && (await cameBackSince(orgId, d))) return "skipped";

  const template = followUpTemplate(d.stage, d.source);
  const values = { client: client.fullName, item: d.item, business: ctx.business };
  const common = {
    orgId, clientId: d.clientId, jobId: d.jobId, invoiceId: d.invoiceId, type: "CLIENT_FOLLOW_UP" as const,
    // Not reminderStage: that is the payment ladder's key on an invoice.
    templateKey: template.name, preview: dryRun, sendAt: dryRun ? undefined : await automaticSendAt(orgId, now, now),
  };

  const key = whatsappKey(client.phone);
  const wrote = key && !whatsAppApproved
    ? await prisma.inboundMessage.findFirst({
        where: { orgId, from: key, timestamp: { gte: replyWindowStart(now) } },
        select: { timestamp: true }, orderBy: { timestamp: "desc" },
      })
    : null;

  let result;
  if (key && client.phone && (whatsAppApproved || insideReplyWindow(wrote?.timestamp, now))) {
    result = await sendMessage({
      ...common, channel: "WHATSAPP", to: client.phone, body: whatsAppText(template, values), provider: "meta",
      ...(whatsAppApproved
        ? { metaTemplateName: template.name, metaTemplateLanguage: FOLLOW_UP_LANGUAGE, metaTemplateVars: JSON.stringify(templateParams(values)) }
        : {}),
    });
  } else if (client.email) {
    const mail = emailText(template, values, ctx.phone);
    result = await sendMessage({
      ...common, channel: "EMAIL", to: client.email, subject: mail.subject,
      body: withUnsubscribeFooter(mail.body, unsubscribeUrl(orgId, { clientId: d.clientId })),
    });
  } else {
    return "unreachable";
  }
  return result.status === "PREVIEW" ? "preview" : result.status === "FAILED" ? "failed" : "queued";
}

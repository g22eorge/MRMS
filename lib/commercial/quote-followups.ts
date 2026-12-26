import { OutboundMessageType, type Role } from "@prisma/client";

import { businessNameFor, signedBy } from "@/lib/notifications/client-words";
import { formatMoney } from "@/lib/currency";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import {
  customerPortalLink,
  resolveLinkedDocumentRecipient,
  type DocumentRecipient,
} from "@/lib/notifications/share-document";
import { approvedWording } from "@/lib/notifications/templates";
import { askedToStop } from "@/lib/notifications/whatsapp-opt-out";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { startOfDayIn } from "@/lib/date-ranges";
import { loadOrgZone } from "@/lib/org-zone";

export const DEFAULT_DRAFT_STALE_DAYS = 30;

/** Asked by the actions and by the menu that offers them, so neither shows what the other refuses. */
export function canSendQuoteFollowUps(user: { role: Role; permissions?: string[] }) {
  return canExpireQuotationDrafts(user) || can.approveQuotations(user);
}

export function canExpireQuotationDrafts(user: { role: Role; permissions?: string[] }) {
  return ["ADMIN", "OPS"].includes(user.role) || can.createQuotations(user);
}

export type QuoteFollowUpResult =
  | { ok: true; channel: "whatsapp" | "email"; quoteNumber: string; targetType: "job" | "quotation"; targetId: string }
  | { ok: false; quoteNumber?: string; targetType: "job" | "quotation"; targetId: string; error: string };

export type QuoteFollowUpBulkSummary = {
  sent: number;
  skipped: number;
  failed: number;
  errors: string[];
};

export type DraftExpirySummary = {
  expired: number;
  quoteNumbers: string[];
};

type QuotationDraftRow = {
  id: string;
  quoteNumber: string;
  status: string;
  createdAt: Date;
  validUntil: Date | null;
};

export function computeQuoteDaysPending(args: { anchor: Date; now?: Date }): number {
  const now = args.now ?? new Date();
  return Math.max(0, Math.floor((now.getTime() - args.anchor.getTime()) / 86400000));
}

export function shouldExpireQuotationDraft(
  quotation: Pick<QuotationDraftRow, "status" | "createdAt" | "validUntil">,
  options?: { staleDays?: number; now?: Date; /** Start of the business's day: a draft is good through its last valid day. */ today?: Date },
): boolean {
  if (quotation.status !== "DRAFT") return false;
  const now = options?.now ?? new Date();
  const staleDays = options?.staleDays ?? DEFAULT_DRAFT_STALE_DAYS;
  if (quotation.validUntil && quotation.validUntil.getTime() < (options?.today ?? now).getTime()) return true;
  const ageDays = computeQuoteDaysPending({ anchor: quotation.createdAt, now });
  return ageDays >= staleDays;
}

export function buildQuoteFollowUpMessages(args: {
  recipientName: string;
  quoteNumber: string;
  totalAmount?: number | null;
  currency: string;
  daysPending: number;
  /** The customer's portal, when they have an account; otherwise no link. */
  portalUrl?: string | null;
  /** How the quote is named when it has no number of its own yet. */
  quoteLabel?: string;
}): { whatsappBody: string; emailSubject: string; emailBody: string } {
  const quote = args.quoteLabel ?? `quotation ${args.quoteNumber}`;
  const amountLine =
    typeof args.totalAmount === "number"
      ? `Amount: ${formatMoney(args.totalAmount, args.currency)}`
      : null;
  const pendingLine = `${args.daysPending} day${args.daysPending === 1 ? "" : "s"} since we shared your quote`;
  const detailLines = [amountLine, args.portalUrl ? `View it in your portal: ${args.portalUrl}` : null].filter(Boolean).join("\n");

  return {
    whatsappBody:
      `Hi ${args.recipientName}, following up on ${quote} (${pendingLine}).\n` +
      `${detailLines}\n\nPlease let us know if you would like to proceed.`,
    emailSubject: args.quoteLabel ? "Following up on your quote" : `Following up on quotation ${args.quoteNumber}`,
    emailBody:
      `Hi ${args.recipientName},\n\nWe are following up on ${quote} (${pendingLine}).\n\n` +
      `${detailLines}\n\nPlease reply if you would like to proceed or have any questions.`,
  };
}

async function dispatchQuoteFollowUp(params: {
  orgId: string;
  actorUserId?: string;
  jobId?: string | null;
  quotationId?: string | null;
  quoteNumber: string;
  quoteLabel?: string;
  recipient: DocumentRecipient;
  totalAmount?: number | null;
  currency: string;
  daysPending: number;
  targetType: "job" | "quotation";
  targetId: string;
}): Promise<QuoteFollowUpResult> {
  // Not the /api/... PDF: that only opens for someone signed in as staff.
  const portalUrl = await customerPortalLink(params.orgId, params.recipient);
  const copy = buildQuoteFollowUpMessages({
    recipientName: params.recipient.fullName,
    quoteNumber: params.quoteNumber,
    totalAmount: params.totalAmount,
    currency: params.currency,
    daysPending: params.daysPending,
    portalUrl,
    quoteLabel: params.quoteLabel,
  });
  const companyName = await businessNameFor(params.orgId);

  // Someone who replied STOP on WhatsApp is followed up by email, or not at all.
  const stopped = await askedToStop(params.orgId, params.recipient.phone);
  let channel: "whatsapp" | "email" | null = null;
  if (params.recipient.phone && !stopped) {
    await sendMessage({
      channel: "WHATSAPP",
      orgId: params.orgId,
      jobId: params.jobId ?? undefined,
      to: params.recipient.phone,
      type: OutboundMessageType.JOB_STATUS_UPDATE,
      body: signedBy(copy.whatsappBody, companyName),
      // The approved message names the amount, so a quote without one goes as text.
      ...(typeof params.totalAmount === "number"
        ? await approvedWording(params.orgId, "QUOTATION_FOLLOW_UP", {
            customerName: params.recipient.fullName,
            quote: params.quoteLabel ?? `quotation ${params.quoteNumber}`,
            amount: formatMoney(params.totalAmount, params.currency),
          })
        : null),
    });
    channel = "whatsapp";
  } else if (params.recipient.email) {
    await sendMessage({
      channel: "EMAIL",
      orgId: params.orgId,
      jobId: params.jobId ?? undefined,
      to: params.recipient.email,
      subject: copy.emailSubject,
      body: signedBy(copy.emailBody, companyName),
      type: OutboundMessageType.JOB_STATUS_UPDATE,
    });
    channel = "email";
  } else {
    return {
      ok: false,
      targetType: params.targetType,
      targetId: params.targetId,
      quoteNumber: params.quoteNumber,
      error: stopped ? "The client replied STOP on WhatsApp and has no email. Call them." : "No phone or email for recipient",
    };
  }

  await writeSystemAuditEvent({
    orgId: params.orgId,
    actorUserId: params.actorUserId ?? null,
    entityType: "Quotation",
    entityId: params.quotationId ?? params.targetId,
    action: "QUOTE_FOLLOWUP_SENT",
    summary: `Quote follow-up sent for ${params.quoteNumber} via ${channel}`,
    after: { channel, daysPending: params.daysPending, targetType: params.targetType },
  }).catch(() => null);

  return {
    ok: true,
    channel,
    quoteNumber: params.quoteNumber,
    targetType: params.targetType,
    targetId: params.targetId,
  };
}

export async function sendQuoteFollowUpForJob(params: {
  orgId: string;
  jobId: string;
  actorUserId?: string;
}): Promise<QuoteFollowUpResult> {
  const job = await prisma.job.findFirst({
    where: { id: params.jobId, orgId: params.orgId },
    select: {
      id: true,
      jobNumber: true,
      status: true,
      clientApproved: true,
      clientBill: true,
      quotedAt: true,
      updatedAt: true,
      client: { select: { fullName: true, phone: true, email: true, organization: true } },
      quotations: {
        where: { status: { in: ["DRAFT", "SENT"] } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, quoteNumber: true, status: true, totalAmount: true, currency: true, sentAt: true, createdAt: true },
      },
    },
  });

  if (!job) {
    return { ok: false, targetType: "job", targetId: params.jobId, error: "Job not found" };
  }

  const awaitingDecision =
    job.status === "AWAITING_APPROVAL" && job.clientApproved === null;
  const persistedQuote = job.quotations[0];
  const sentQuote = persistedQuote?.status === "SENT";

  if (!awaitingDecision && !sentQuote) {
    return {
      ok: false,
      targetType: "job",
      targetId: job.id,
      error: "Job is not awaiting a quote decision",
    };
  }

  const recipient = job.client;
  if (!recipient) {
    return { ok: false, targetType: "job", targetId: job.id, error: "No client on job" };
  }

  // A job quoted without a quotation document has no number: name the job.
  const quoteNumber = persistedQuote?.quoteNumber ?? job.jobNumber;
  const quoteLabel = persistedQuote ? undefined : `the quote for job ${job.jobNumber}`;
  const anchor = persistedQuote?.sentAt ?? job.quotedAt ?? job.updatedAt;
  const daysPending = computeQuoteDaysPending({ anchor });

  return dispatchQuoteFollowUp({
    orgId: params.orgId,
    actorUserId: params.actorUserId,
    jobId: job.id,
    quotationId: persistedQuote?.id ?? null,
    quoteNumber,
    quoteLabel,
    recipient,
    totalAmount: persistedQuote?.totalAmount ?? job.clientBill,
    currency: persistedQuote?.currency ?? "UGX",
    daysPending,
    targetType: "job",
    targetId: job.id,
  });
}

export async function sendQuoteFollowUpForQuotation(params: {
  orgId: string;
  quotationId: string;
  actorUserId?: string;
}): Promise<QuoteFollowUpResult> {
  const quotation = await prisma.quotation.findFirst({
    where: { id: params.quotationId, orgId: params.orgId, status: "SENT", convertedToInvoiceId: null, ...(await stillValid(params.orgId)) },
    select: {
      id: true,
      quoteNumber: true,
      totalAmount: true,
      currency: true,
      sentAt: true,
      createdAt: true,
      jobId: true,
      client: { select: { fullName: true, phone: true, email: true, organization: true } },
      lead: { select: { fullName: true, phone: true, email: true } },
    },
  });

  if (!quotation) {
    return {
      ok: false,
      targetType: "quotation",
      targetId: params.quotationId,
      error: "Sent quotation not found, or its price has run out. Renew it before following up.",
    };
  }

  const recipient = resolveLinkedDocumentRecipient({
    invoiceClient: quotation.client,
    jobClient: quotation.lead
      ? {
          fullName: quotation.lead.fullName,
          phone: quotation.lead.phone,
          email: quotation.lead.email,
        }
      : null,
  });

  if (!recipient) {
    return {
      ok: false,
      targetType: "quotation",
      targetId: quotation.id,
      quoteNumber: quotation.quoteNumber,
      error: "No client or lead contact on quotation",
    };
  }

  const anchor = quotation.sentAt ?? quotation.createdAt;

  return dispatchQuoteFollowUp({
    orgId: params.orgId,
    actorUserId: params.actorUserId,
    jobId: quotation.jobId,
    quotationId: quotation.id,
    quoteNumber: quotation.quoteNumber,
    recipient,
    totalAmount: quotation.totalAmount,
    currency: quotation.currency,
    daysPending: computeQuoteDaysPending({ anchor }),
    targetType: "quotation",
    targetId: quotation.id,
  });
}

export type BulkQuoteScope = {
  orgId: string;
  /** Only this branch (ADR-012): the person's own, or the one picked on the list. */
  branchId?: string | null;
  /** Only records this person raised: set when they see only their own documents. */
  createdById?: string | null;
};

/**
 * A quotation whose valid-until day has passed is not chased: the client would
 * be asked to proceed on a price the till then refuses (finding 63).
 */
async function stillValid(orgId: string) {
  const today = startOfDayIn(new Date(), await loadOrgZone(orgId));
  return { OR: [{ validUntil: null }, { validUntil: { gte: today } }] };
}

function scopeWhere(scope: BulkQuoteScope) {
  return {
    orgId: scope.orgId,
    ...(scope.branchId ? { branchId: scope.branchId } : {}),
    ...(scope.createdById ? { createdById: scope.createdById } : {}),
  };
}

/**
 * The jobs awaiting a quote decision and the sent quotations a bulk follow-up
 * reaches. A job whose sent quotation is already among those quotations is
 * left out, so its client gets one message, not two.
 */
async function followUpTargets(scope: BulkQuoteScope) {
  const [awaitingJobs, quotations] = await Promise.all([
    prisma.job.findMany({
      where: { ...scopeWhere(scope), status: "AWAITING_APPROVAL", clientApproved: null },
      select: { id: true },
      take: 50,
    }),
    prisma.quotation.findMany({
      // A quotation already invoiced is settled, whatever its status says.
      where: { ...scopeWhere(scope), status: "SENT", convertedToInvoiceId: null, ...(await stillValid(scope.orgId)) },
      select: { id: true, jobId: true },
      take: 50,
    }),
  ]);
  const coveredJobs = new Set(quotations.map((q) => q.jobId).filter((id): id is string => Boolean(id)));
  const jobs = awaitingJobs.filter((job) => !coveredJobs.has(job.id));
  return { jobs, quotations };
}

/**
 * How many records the follow-up button would reach, for its button: the same
 * query, branch, own-documents rule and caps as sendQuoteFollowUpsBulk.
 */
export async function countQuoteFollowUpTargets(scope: BulkQuoteScope): Promise<{ jobs: number; quotations: number }> {
  const { jobs, quotations } = await followUpTargets(scope);
  return { jobs: jobs.length, quotations: quotations.length };
}

export async function sendQuoteFollowUpsBulk(params: BulkQuoteScope & {
  actorUserId?: string;
}): Promise<QuoteFollowUpBulkSummary> {
  const summary: QuoteFollowUpBulkSummary = { sent: 0, skipped: 0, failed: 0, errors: [] };

  const { jobs, quotations } = await followUpTargets(params);

  for (const job of jobs) {
    const result = await sendQuoteFollowUpForJob({
      orgId: params.orgId,
      jobId: job.id,
      actorUserId: params.actorUserId,
    });
    if (result.ok) summary.sent += 1;
    else if (result.error.includes("not awaiting")) summary.skipped += 1;
    else {
      summary.failed += 1;
      summary.errors.push(result.error);
    }
  }

  for (const quotation of quotations) {
    const result = await sendQuoteFollowUpForQuotation({
      orgId: params.orgId,
      quotationId: quotation.id,
      actorUserId: params.actorUserId,
    });
    if (result.ok) summary.sent += 1;
    else {
      summary.failed += 1;
      summary.errors.push(result.error);
    }
  }

  return summary;
}

type DraftExpiryScope = BulkQuoteScope & { staleDays?: number; now?: Date };

/** The drafts an expiry run would expire, capped as the run is. */
async function staleDrafts(scope: DraftExpiryScope) {
  const now = scope.now ?? new Date();
  const staleDays = scope.staleDays ?? DEFAULT_DRAFT_STALE_DAYS;
  const drafts = await prisma.quotation.findMany({
    where: { ...scopeWhere(scope), status: "DRAFT", convertedToInvoiceId: null },
    select: { id: true, quoteNumber: true, status: true, createdAt: true, validUntil: true },
    take: 200,
  });
  const today = startOfDayIn(now, await loadOrgZone(scope.orgId));
  return drafts.filter((row) => shouldExpireQuotationDraft(row, { staleDays, now, today }));
}

/**
 * How many drafts the expire button would expire, for its button: the same
 * query, branch, own-documents rule, staleness rule and cap as the run.
 */
export async function countStaleQuotationDrafts(scope: DraftExpiryScope): Promise<number> {
  return (await staleDrafts(scope)).length;
}

export async function expireStaleQuotationDrafts(params: DraftExpiryScope & {
  actorUserId?: string;
}): Promise<DraftExpirySummary> {
  const staleDays = params.staleDays ?? DEFAULT_DRAFT_STALE_DAYS;
  const toExpire = await staleDrafts(params);
  if (toExpire.length === 0) {
    return { expired: 0, quoteNumbers: [] };
  }

  await prisma.quotation.updateMany({
    where: { orgId: params.orgId, id: { in: toExpire.map((row) => row.id) } },
    data: { status: "EXPIRED" },
  });

  for (const row of toExpire) {
    await writeSystemAuditEvent({
      orgId: params.orgId,
      actorUserId: params.actorUserId ?? null,
      entityType: "Quotation",
      entityId: row.id,
      action: "QUOTATION_DRAFT_EXPIRED",
      summary: `Draft quotation ${row.quoteNumber} expired by policy`,
      after: { staleDays, validUntil: row.validUntil?.toISOString() ?? null },
    }).catch(() => null);
  }

  return {
    expired: toExpire.length,
    quoteNumbers: toExpire.map((row) => row.quoteNumber),
  };
}

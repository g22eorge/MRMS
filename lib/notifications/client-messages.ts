/**
 * Messages to clients: WhatsApp and email about their repair.
 *
 * Status updates, ready-for-pickup nudges, the job-received and payment
 * confirmations, warranty claim updates, and the links those messages carry.
 * Everything goes through the outbox (sendMessage), so each attempt is visible
 * on the job's Messages tab. Whether clients get WhatsApp status updates at all
 * is the org's setting (clientStatusWhatsAppEnabled, ADR-007), never a staff
 * member's preference.
 *
 * Staff alerts (the bell) are lib/notifications/staff-alerts.ts. The notify*
 * functions in lib/notifications/index.ts decide which of the two an event
 * needs.
 */
import { loadJobClientView, loadOrgTrade } from "@/lib/trades/org-trade";
import { approvalStepFor } from "@/lib/trades/approval-step";
import { approvingStageKeys } from "@/lib/trades/stage-tools";
import { tradeWorkspace, workspaceLine } from "@/lib/trades/workspace";
import { jobRatingUrl } from "@/lib/feedback/job-rating";
import { linkOriginForOrg } from "@/lib/org-links";
import { prisma } from "@/lib/prisma";
import { JobStatus, OutboundMessageType } from "@prisma/client";

import { EIS_ORG_ID } from "@/lib/org";
import { normalizeJobStatus, type JobStatus as LegacyJobStatus } from "@/lib/job-status";
import { approvedWording, renderCommunicationTemplate } from "@/lib/notifications/templates";
import { automaticSendAt, statusMessageSendAt } from "@/lib/notifications/client-send-window";
import { cancelScheduledMessages, closeReplacedMessages, sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { businessNameFor, signedBy } from "@/lib/notifications/client-words";
import { formatMoney } from "@/lib/currency";
import { portalStatusLabel } from "@/lib/portal/status-label";
import { CREDIT_NOTE_AMOUNT_SELECT, jobAmountOwed } from "@/lib/commercial/amount-owed";
import { askedToStop } from "@/lib/notifications/whatsapp-opt-out";
import { shortUpdatesFor, statusUpdateKind, statusUpdateWords, type ShortUpdates, type StatusUpdateKind } from "@/lib/notifications/short-updates";

export async function getCommunicationPolicyForStatus(orgId: string, status: JobStatus) {
  try {
    const normalized = normalizeJobStatus(status as unknown as LegacyJobStatus);
    return (
      (await prisma.communicationPolicy.findFirst({ where: { orgId, status: normalized as JobStatus } })) ??
      (await prisma.communicationPolicy.findFirst({ where: { orgId: null, status: normalized as JobStatus } }))
    );
  } catch (error) {
    // A failed lookup must not stop the status update: the built-in message is
    // used instead. Logged, so a real fault is not mistaken for "no policy".
    console.error("[client-messages] communication policy lookup failed; using the built-in update", { orgId, status, error });
    return null;
  }
}

/**
 * Whether the org sends clients WhatsApp status and approval updates
 * (ADR-007). Fail-open on a lookup error, like the tracking-link flag: an
 * explicit false is the only off switch.
 */
export async function clientStatusWhatsAppEnabled(orgId: string): Promise<boolean> {
  try {
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { clientStatusWhatsApp: true } });
    return org?.clientStatusWhatsApp ?? true;
  } catch {
    return true;
  }
}

/**
 * SPEC-001 opt-out: append tracking links unless the org disabled them.
 * Fail-open (true) on lookup error — a tracking link points at the public
 * status page with no PII, so a missing flag must not silence links; an
 * explicit false is the only off switch.
 */
export async function trackingLinksEnabledForOrg(orgId: string): Promise<boolean> {
  try {
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { trackingLinksEnabled: true } });
    return org?.trackingLinksEnabled ?? true;
  } catch {
    return true;
  }
}

/**
 * Whether the job, now at this status, waits on its client's approval from the
 * status link (a trade stage the client approves, lib/trades).
 */
async function clientApprovesFromLink(orgId: string, jobId: string, status: JobStatus): Promise<boolean> {
  if (status !== "AWAITING_APPROVAL") return false;
  try {
    const trade = await loadOrgTrade(orgId);
    const workspace = trade.stages ? tradeWorkspace(trade.template.key) : null;
    if (!trade.stages || !workspace) return false;
    const job = await prisma.job.findFirst({ where: { id: jobId, orgId }, select: { stageKey: true } });
    return approvalStepFor(trade.stages, approvingStageKeys(trade.stages, workspace), { status, stageKey: job?.stageKey ?? null }) !== null;
  } catch {
    return false;
  }
}

function isOutboundMessageType(value: string): value is OutboundMessageType {
  return (Object.values(OutboundMessageType) as string[]).includes(value);
}

function defaultTemplateKeyForStatus(status: JobStatus): OutboundMessageType {
  // READY_FOR_PICKUP nudges are scheduled separately; the status-change notice should be a single message.
  if (status === JobStatus.READY_FOR_PICKUP) return OutboundMessageType.JOB_STATUS_UPDATE;
  // Handed back or finished: the completed template, which carries the rating
  // link (finding 70).
  if (status === JobStatus.COMPLETED || status === JobStatus.DELIVERED) return OutboundMessageType.JOB_COMPLETED;
  return OutboundMessageType.JOB_STATUS_UPDATE;
}

function nudge2KeyFrom(nudge1Key: string): string {
  if (nudge1Key.endsWith("_NUDGE_1")) return nudge1Key.replace(/_NUDGE_1$/, "_NUDGE_2");
  return nudge1Key;
}

// Eagle Info Solutions' Google review link. Used as the default for the care
// rollout — safe to hold in code because publicReviewUrl below is gated to the
// EIS org, so it can never be sent for any other tenant. GOOGLE_REVIEW_URL
// overrides it. When commercial orgs get reviews, move this to a per-org
// branding setting and drop the org gate.
const EIS_GOOGLE_REVIEW_URL = "https://g.page/EagleInfoSolutions/review?rc";

/**
 * Links appended to a client status update.
 * - complaintUrl: the public complaint form, job number pre-filled (no login).
 *   Built on the business's own site (lib/org-links.ts); omitted when none is configured.
 * - ratingUrl: the page where the client rates the finished job, ONLY on
 *   completion (DELIVERED/COMPLETED/CLOSED), for every business.
 *
 * An approved Meta template sends only its own fields, so a template that is
 * to carry these links names them in its body ({trackingUrl}, {ratingUrl},
 * {complaintUrl}); text added to the body here never reaches Meta (finding 70).
 */
const SERVICE_DONE_STATUSES: ReadonlySet<JobStatus> = new Set([JobStatus.DELIVERED, JobStatus.COMPLETED, JobStatus.CLOSED]);

/**
 * The repair is with an outside technician. The client is told nothing: the
 * outsourcing is the business's own arrangement (owner 2026-12-08, finding 74).
 */
export const OUTSOURCING_STATUSES: ReadonlySet<JobStatus> = new Set([
  JobStatus.REFERRED,
  JobStatus.PENDING_EXTERNAL_ASSIGNMENT,
  JobStatus.ASSIGNED_ONE_TIME_EXTERNAL,
  JobStatus.IN_EXTERNAL_REPAIR,
  JobStatus.RETURNED_FROM_EXTERNAL,
]);
function statusMessageLinks(orgId: string, job: { id: string; jobNumber: string }, newStatus: JobStatus) {
  const appUrl = linkOriginForOrg(orgId);
  // Keep the ref human-readable in the link: encode the genuinely unsafe
  // characters but leave "/" literal (it's valid in a query value), so a job
  // number like EIS-3/2025/0042 reads cleanly instead of EIS-3%2F2025%2F0042.
  // /feedback reads params.ref back verbatim, so the DB lookup still matches.
  const ref = encodeURIComponent(job.jobNumber).replace(/%2F/gi, "/");
  const complaintUrl = appUrl ? `${appUrl}/feedback?ref=${ref}` : "";
  const isServiceDone = SERVICE_DONE_STATUSES.has(newStatus);
  // Once the work is done the client is asked to rate it. The public review
  // link is no longer in the message: the rating page offers it after a 4 or 5.
  const ratingUrl = isServiceDone ? jobRatingUrl(appUrl, job) : "";
  const trackingUrl = buildTrackingUrl(appUrl, job.jobNumber);
  return { complaintUrl, ratingUrl, trackingUrl };
}

/**
 * Where a client who rated the service 4 or 5 is invited to leave a public
 * review. Eagle Info's own repair business only, scoped by org id so it can
 * never appear for another tenant; none for anyone else.
 */
export function publicReviewUrl(orgId: string): string {
  return orgId === EIS_ORG_ID ? (process.env.GOOGLE_REVIEW_URL?.trim() || EIS_GOOGLE_REVIEW_URL) : "";
}

/**
 * Public job-tracking URL (/status/[jobNumber]). Pure apart from its inputs
 * so tests pin the slash-preserving encoding: EIS-3/2025/0042 must stay
 * readable, and an unconfigured app URL yields "" (no link) rather than a
 * broken one. Exported for unit tests.
 */
export function buildTrackingUrl(appUrl: string | undefined, jobNumber: string): string {
  const base = (appUrl ?? "").replace(/\/$/, "");
  if (!base) return "";
  const ref = encodeURIComponent(jobNumber).replace(/%2F/gi, "/");
  return `${base}/status/${ref}`;
}

/**
 * Append the review/complaint/tracking links to a rendered message body when
 * they aren't already present. These links are a care-level footer, so they must survive
 * whether the body came from a custom CommunicationTemplate or the built-in
 * fallback: a template that never references {complaintUrl}/{ratingUrl} would
 * otherwise silently drop them (the fallback carries them, but a resolved
 * template pre-empts the fallback). A link already in the body — a custom
 * template that opts in — is skipped so it isn't duplicated.
 */
function appendClientLinks(body: string, complaintUrl: string, ratingUrl: string, trackingUrl?: string, companyName?: string, work = "repair"): string {
  const extra: string[] = [];
  if (trackingUrl && !body.includes(trackingUrl)) {
    extra.push(`Track your ${work} live: ${trackingUrl}`);
  }
  if (ratingUrl && !body.includes(ratingUrl)) {
    extra.push(`How did we do? Rate your ${work}, it takes a few seconds: ${ratingUrl}`);
  }
  if (complaintUrl && !body.includes(complaintUrl)) {
    extra.push(`${ratingUrl ? "Something not right? Tell us" : "Not happy with something? Let us know"}: ${complaintUrl}`);
  }
  if (extra.length === 0) return body;
  // The business's name stays the last line, below the links.
  const name = companyName?.trim() ?? "";
  const text = body.trimEnd();
  const signed = name !== "" && text.endsWith(name);
  const main = signed ? text.slice(0, -name.length).trimEnd() : text;
  return signedBy(`${main}\n\n${extra.join("\n\n")}`, signed ? name : "");
}

/** Kept with the message, so the same one is not sent twice for a job. */
function shortMark(short: { kind: StatusUpdateKind; amount: string | null } | undefined) {
  return short ? { shortUpdate: `${short.kind}:${short.amount ?? ""}` } : {};
}

/** What the client owes on a job now, in words, and whether it has a price at all. */
async function jobMoneyWords(orgId: string, jobId: string, kind: StatusUpdateKind): Promise<{ amount: string | null; priced: boolean }> {
  if (kind === "delay") return { amount: null, priced: false };
  const [org, job] = await Promise.all([
    prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } }),
    prisma.job.findFirst({
      where: { id: jobId, orgId },
      select: {
        clientBill: true,
        clientPaid: true,
        invoice: { select: { status: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT } } },
      },
    }),
  ]);
  if (!job) return { amount: null, priced: false };
  const currency = org?.baseCurrency ?? "UGX";
  // An invoice raised for a deposit keeps its first total until the job is
  // done; the bill is what the client agreed to.
  const invoice = job.invoice && job.clientBill !== null && job.invoice.totalAmount < job.clientBill ? { ...job.invoice, totalAmount: job.clientBill } : job.invoice;
  const amount = kind === "approval" ? job.clientBill ?? 0 : jobAmountOwed({ clientBill: job.clientBill, clientPaid: job.clientPaid }, invoice, currency);
  return { amount: amount > 0 ? formatMoney(amount, currency) : null, priced: job.clientBill !== null };
}

/**
 * The job moved on: a short message still waiting for the morning says
 * something that is no longer so (the answer came, the device went home).
 */
export async function closeWaitingShortUpdates(orgId: string, jobId: string): Promise<void> {
  const waiting = await prisma.outboundMessage.findMany({
    where: { orgId, jobId, status: { in: ["PENDING", "FAILED"] }, lockedAt: null, templateVars: { contains: '"shortUpdate":"' } },
    select: { id: true },
  });
  if (waiting.length > 0) await closeReplacedMessages(waiting.map((m) => m.id));
}

/**
 * The short set for a change of status (lib/notifications/short-updates): at
 * most one message, on one channel, and never the same one twice for a job.
 * WhatsApp first; email only for a client WhatsApp cannot reach, with no
 * number or who replied STOP.
 */
export async function sendShortStatusUpdate(input: {
  orgId: string;
  jobId: string;
  jobNumber: string;
  oldStatus: JobStatus;
  newStatus: JobStatus;
  updates: ShortUpdates;
}): Promise<void> {
  const { orgId, jobId, updates } = input;
  const kind = statusUpdateKind(input.oldStatus, input.newStatus);
  if (!kind || !updates[kind]) return;

  const money = await jobMoneyWords(orgId, jobId, kind);
  // One delay notice for a job. A price, or an amount to pay, is said again
  // only when it is not the one last said.
  const last = await prisma.outboundMessage.findFirst({
    where: { orgId, jobId, status: { notIn: ["DEAD", "PREVIEW"] }, templateVars: { contains: `"shortUpdate":"${kind}:` } },
    orderBy: { createdAt: "desc" },
    select: { templateVars: true },
  });
  if (last && (kind === "delay" || last.templateVars?.includes(`"shortUpdate":"${kind}:${money.amount ?? ""}"`))) return;

  const client = await prisma.client.findFirst({ where: { orgId, jobs: { some: { id: jobId } } }, select: { phone: true } });
  // Told as Ready even when the job went straight to Completed.
  const newStatus = kind === "ready" ? JobStatus.READY_FOR_PICKUP : input.newStatus;
  const view = await loadJobClientView(orgId, jobId, newStatus);
  const message = {
    orgId,
    jobId,
    jobNumber: input.jobNumber,
    oldStatus: input.oldStatus,
    newStatus,
    templateKey: null,
    short: { kind, amount: money.amount, words: statusUpdateWords(kind, view.statusLabel, money) },
  };
  if (client?.phone && !(await askedToStop(orgId, client.phone))) await sendClientWhatsAppForStatusChange(message);
  else await sendClientEmailForStatusChange(message);
}

export async function sendClientWhatsAppForStatusChange(input: {
  orgId: string;
  jobId: string;
  jobNumber: string;
  oldStatus: JobStatus;
  newStatus: JobStatus;
  templateKey: string | null;
  /** The short set (short-updates): its own words in place of the stage, and what they were about. */
  short?: { kind: StatusUpdateKind; words: string; amount: string | null };
}) {
  const client = await prisma.client
    .findFirst({
      where: { orgId: input.orgId, jobs: { some: { id: input.jobId } } },
      select: { phone: true, fullName: true },
    })
    .catch(() => null);

  if (!client?.phone) return;

  const templateKey = input.templateKey ?? defaultTemplateKeyForStatus(input.newStatus);
  const type: OutboundMessageType = isOutboundMessageType(templateKey)
    ? (templateKey as OutboundMessageType)
    : OutboundMessageType.JOB_STATUS_UPDATE;

  const { complaintUrl, ratingUrl, trackingUrl: fullTrackingUrl } = statusMessageLinks(input.orgId, { id: input.jobId, jobNumber: input.jobNumber }, input.newStatus);
  // SPEC-001: the tracking link rides with every client status message unless
  // the org opted out. Empty flows through the same skip-if-present paths as a
  // missing app URL — one mechanism, no branches downstream.
  // A client who approves from the status link gets it even where the business
  // turned tracking links off: without it they have no way to approve.
  const trackingUrl = (await trackingLinksEnabledForOrg(input.orgId)) || (await clientApprovesFromLink(input.orgId, input.jobId, input.newStatus)) ? fullTrackingUrl : "";

  // On completion we ask for a rating and still offer the complaint form.
  // Mid-repair updates carry just the
  // complaint link.
  const companyName = await businessNameFor(input.orgId);
  // A business with a trade names the job's stage in its client words
  // (lib/trades): "Ready for your fitting" rather than a repair status.
  const view = await loadJobClientView(input.orgId, input.jobId, input.newStatus);
  const work = view.words.work;
  const newStatusLabel = input.short?.words ?? view.statusLabel;
  const blocks = [`Hi ${client.fullName}, an update on your ${work}, job ${input.jobNumber}: ${newStatusLabel}.`];
  if (trackingUrl) blocks.push(`Track your ${work} live: ${trackingUrl}`);
  if (ratingUrl) blocks.push(`How did we do? Rate your ${work}, it takes a few seconds: ${ratingUrl}`);
  if (complaintUrl) blocks.push(`${ratingUrl ? "Something not right? Tell us" : "Not happy with something? Let us know"}: ${complaintUrl}`);
  const fallback = signedBy(blocks.join("\n\n"), companyName);

  const templateVars = {
    customerName: client.fullName,
    jobNumber: input.jobNumber,
    oldStatus: input.oldStatus,
    newStatus: input.newStatus,
    oldStatusLabel: portalStatusLabel(input.oldStatus),
    newStatusLabel,
    companyName,
    // The trade's word for the work ("order", "repair"), for its WhatsApp template.
    work,
    // Available to custom/policy templates as {{complaintUrl}} / {{ratingUrl}} / {{trackingUrl}}.
    complaintUrl,
    ratingUrl,
    // A template written before ratings existed says "review us: {{reviewUrl}}".
    // It now leads to the rating page, which offers the public review after a
    // 4 or 5.
    reviewUrl: ratingUrl,
    trackingUrl,
    ...shortMark(input.short),
  };

  const rendered = await renderCommunicationTemplate({
    orgId: input.orgId,
    key: templateKey,
    channel: "WHATSAPP",
    variables: templateVars,
    fallback: { body: fallback },
  });

  const body = appendClientLinks(rendered.body, complaintUrl, ratingUrl, trackingUrl, companyName, work);

  await sendMessage({
    channel: "WHATSAPP",
    orgId: input.orgId,
    to: client.phone,
    body,
    type,
    jobId: input.jobId,
    // Sending hours, and quick changes merged into the last (finding 73).
    sendAt: await statusMessageSendAt({ orgId: input.orgId, jobId: input.jobId, channel: "WHATSAPP" }),
    provider: "meta",
    templateKey,
    templateVars: JSON.stringify(templateVars),
    metaTemplateName: rendered.metaTemplateName,
    metaTemplateLanguage: rendered.metaLanguageCode,
    metaTemplateVars: rendered.metaParamValues.length > 0 ? JSON.stringify(rendered.metaParamValues) : null,
  }).catch(() => null);
}

/**
 * SPEC-001 intake message: the job-received WhatsApp carrying the tracking
 * link, routed through the outbox (like status messages) so the job Messages
 * tab shows the attempt even when delivery fails. Replaces direct
 * sendJobCreatedNotification at the intake convert sites.
 */
export async function notifyClientJobCreated(input: {
  orgId: string;
  jobId: string;
  jobNumber: string;
  /** Other jobs booked in the same visit: one message names them all. */
  alsoJobNumbers?: string[];
  phone: string;
  customerName: string;
}): Promise<void> {
  if (!input.phone) return;
  // The same switch as status updates (ADR-007): off means no client WhatsApp.
  if (!(await clientStatusWhatsAppEnabled(input.orgId))) return;
  const updates = await shortUpdatesFor(input.orgId);
  if (updates && !updates.received) return;
  const numbers = [input.jobNumber, ...(input.alsoJobNumbers ?? [])];
  const jobNumber = numbers.length > 1 ? `${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}` : input.jobNumber;
  const trackingUrl = (await trackingLinksEnabledForOrg(input.orgId))
    ? buildTrackingUrl(linkOriginForOrg(input.orgId), input.jobNumber)
    : "";

  const companyName = await businessNameFor(input.orgId);
  const view = await loadJobClientView(input.orgId, input.jobId, "RECEIVED");
  const { item, items, work } = view.words;
  // A trade speaks in its own words (a tailor took measurements).
  const fallbackBlocks = [
    numbers.length > 1
      ? `Hi ${input.customerName}, we have your ${items}. Their job numbers are ${jobNumber}.`
      : view.lines
        ? `Hi ${input.customerName}, ${workspaceLine(view.lines.booked, item).replace(/^./, (c) => c.toLowerCase())} Your job number is ${input.jobNumber}.`
        : `Hi ${input.customerName}, we have your ${item}. Its job number is ${input.jobNumber}.`,
  ];
  if (trackingUrl) fallbackBlocks.push(`Track your ${work} live: ${trackingUrl}`);
  fallbackBlocks.push(updates ? "We will message you when it is ready." : `We will message you as the ${work} moves on.`);

  const rendered = await renderCommunicationTemplate({
    orgId: input.orgId,
    key: "JOB_CREATED",
    channel: "WHATSAPP",
    variables: { customerName: input.customerName, jobNumber, trackingUrl, companyName, item: numbers.length > 1 ? items : item },
    fallback: { body: signedBy(fallbackBlocks.join("\n\n"), companyName) },
  });

  const body = appendClientLinks(rendered.body, "", "", trackingUrl, companyName, work);

  await sendMessage({
    channel: "WHATSAPP",
    orgId: input.orgId,
    to: input.phone,
    body,
    sendAt: await automaticSendAt(input.orgId),
    type: OutboundMessageType.JOB_CREATED,
    jobId: input.jobId,
    provider: "meta",
    templateKey: "JOB_CREATED",
    templateVars: JSON.stringify({ customerName: input.customerName, jobNumber, trackingUrl, companyName }),
    metaTemplateName: rendered.metaTemplateName,
    metaTemplateLanguage: rendered.metaLanguageCode,
    metaTemplateVars: rendered.metaParamValues.length > 0 ? JSON.stringify(rendered.metaParamValues) : null,
  }).catch(() => null);
}

/**
 * Send the client a WhatsApp confirmation when their payment is recorded.
 * Enqueues through the outbox (so it's visible on the job Messages tab even if
 * delivery fails) and links to the job/org. Best-effort — never throws.
 */
export async function sendClientPaymentConfirmation(input: {
  orgId: string;
  jobId: string;
  jobNumber: string;
  amount: number;
  currency: string;
}) {
  const updates = await shortUpdatesFor(input.orgId);
  if (updates && (!updates.payment || !(await clientStatusWhatsAppEnabled(input.orgId)))) return;
  const client = await prisma.client
    .findFirst({
      where: { orgId: input.orgId, jobs: { some: { id: input.jobId } } },
      select: { phone: true, fullName: true },
    })
    .catch((err) => {
      console.error(`[payment-confirmation] could not read the client for job ${input.jobNumber}:`, err);
      return null;
    });

  // No phone on file is a legitimate reason not to send, and not an error, so
  // it stays silent. A lookup that failed is a different thing, and collapsing
  // the two meant a database blip read as "this customer has no number".
  if (!client?.phone) return;

  const amount = formatMoney(input.amount, input.currency);
  const approved = await approvedWording(input.orgId, "PAYMENT_RECEIVED", { customerName: client.fullName, amount, jobNumber: input.jobNumber });
  const body = signedBy(
    `Hi ${client.fullName}, we have received your payment of ${amount} for job ${input.jobNumber}. Thank you.`,
    await businessNameFor(input.orgId),
  );

  // This is the one that mattered. The outbox exists so a failed message is
  // visible afterwards — but that only holds once a row exists. If enqueueing
  // itself throws there is no row to find, so the confirmation leaves no trace
  // at all rather than a FAILED one, and the customer is never told their
  // payment landed. The send still must not break the payment, so the failure
  // is logged rather than rethrown.
  // A delivery failure is returned, not thrown: the row records the reason and
  // the retry sweep will take it, so it is only a warning here.
  const sent = await sendMessage({
    channel: "WHATSAPP",
    orgId: input.orgId,
    to: client.phone,
    body,
    sendAt: await automaticSendAt(input.orgId),
    type: OutboundMessageType.JOB_STATUS_UPDATE,
    jobId: input.jobId,
    provider: "meta",
    ...approved,
  }).catch((err) => {
    console.error(`[payment-confirmation] job ${input.jobNumber}: nothing was queued, so no outbox row exists to inspect:`, err);
    return null;
  });
  if (sent?.status === "FAILED") {
    console.warn(`[payment-confirmation] job ${input.jobNumber}: delivery attempt failed; the outbox row carries the reason:`, sent.error);
  }
}

export async function cancelReadyForPickupNudges(orgId: string, jobId: string, scope: "WHATSAPP" | "EMAIL" | "BOTH") {
  try {
    await cancelScheduledMessages({
      orgId,
      jobId,
      channels: scope === "BOTH" ? ["WHATSAPP", "EMAIL"] : [scope],
      types: [OutboundMessageType.READY_FOR_PICKUP_NUDGE_1, OutboundMessageType.READY_FOR_PICKUP_NUDGE_2],
    });
  } catch (error) {
    // Best-effort: a nudge left in place still names a job that has moved on,
    // so this is logged rather than ignored.
    console.error("[client-messages] could not cancel ready-for-pickup nudges", { jobId, error });
  }
}

export async function scheduleReadyForPickupNudges(input: {
  orgId: string;
  jobId: string;
  jobNumber: string;
  nudge1Hours: number | null;
  nudge2Hours: number | null;
  templateKey: string | null;
}) {
  const n1 = typeof input.nudge1Hours === "number" && input.nudge1Hours > 0 ? input.nudge1Hours : null;
  const n2 = typeof input.nudge2Hours === "number" && input.nudge2Hours > 0 ? input.nudge2Hours : null;
  if (!n1 && !n2) return;

  const client = await prisma.client
    .findFirst({
      where: { orgId: input.orgId, jobs: { some: { id: input.jobId } } },
      select: { phone: true, fullName: true },
    })
    .catch(() => null);

  if (!client?.phone) return;

  // De-dupe: remove any existing pending/failed nudges for this job.
  await cancelReadyForPickupNudges(input.orgId, input.jobId, "WHATSAPP");

  // Nudges always use the dedicated nudge templates.
  const key1 = input.templateKey ? input.templateKey : OutboundMessageType.READY_FOR_PICKUP_NUDGE_1;
  const key2 = input.templateKey ? nudge2KeyFrom(input.templateKey) : OutboundMessageType.READY_FOR_PICKUP_NUDGE_2;

  const companyName = await businessNameFor(input.orgId);
  const readyView = await loadJobClientView(input.orgId, input.jobId, "READY_FOR_PICKUP");
  const { item } = readyView.words;
  const nudgeVars = { customerName: client.fullName, jobNumber: input.jobNumber, companyName, item };
  // A trade reminds in its own words (ready for delivery, handed over).
  const readyLine = readyView.lines
    ? `Hi ${client.fullName}, a reminder: ${workspaceLine(readyView.lines.ready, item)} Your job number is ${input.jobNumber}.`
    : `Hi ${client.fullName}, a reminder that your ${item} (job ${input.jobNumber}) is ready for collection.`;

  const makeRendered = async (key: string) => {
    const fallback = signedBy(readyLine, companyName);
    return renderCommunicationTemplate({
      orgId: input.orgId,
      key,
      channel: "WHATSAPP",
      variables: nudgeVars,
      fallback: { body: fallback },
    });
  };

  if (n1) {
    const rendered = await makeRendered(key1);
    await sendMessage({
      channel: "WHATSAPP",
      orgId: input.orgId,
      to: client.phone,
      body: rendered.body,
      type: OutboundMessageType.READY_FOR_PICKUP_NUDGE_1,
      jobId: input.jobId,
      provider: "meta",
      sendAt: await automaticSendAt(input.orgId, new Date(Date.now() + n1 * 60 * 60 * 1000)),
      templateKey: key1,
      templateVars: JSON.stringify(nudgeVars),
      metaTemplateName: rendered.metaTemplateName,
      metaTemplateLanguage: rendered.metaLanguageCode,
      metaTemplateVars: rendered.metaParamValues.length > 0 ? JSON.stringify(rendered.metaParamValues) : null,
    }).catch(() => null);
  }

  if (n2) {
    const rendered = await makeRendered(key2);
    await sendMessage({
      channel: "WHATSAPP",
      orgId: input.orgId,
      to: client.phone,
      body: rendered.body,
      type: OutboundMessageType.READY_FOR_PICKUP_NUDGE_2,
      jobId: input.jobId,
      provider: "meta",
      sendAt: await automaticSendAt(input.orgId, new Date(Date.now() + n2 * 60 * 60 * 1000)),
      templateKey: key2,
      templateVars: JSON.stringify(nudgeVars),
      metaTemplateName: rendered.metaTemplateName,
      metaTemplateLanguage: rendered.metaLanguageCode,
      metaTemplateVars: rendered.metaParamValues.length > 0 ? JSON.stringify(rendered.metaParamValues) : null,
    }).catch(() => null);
  }
}

export async function sendClientEmailForStatusChange(input: {
  orgId: string;
  jobId: string;
  jobNumber: string;
  oldStatus: JobStatus;
  newStatus: JobStatus;
  templateKey: string | null;
  /** The short set (short-updates): its own words in place of the stage, and what they were about. */
  short?: { kind: StatusUpdateKind; words: string; amount: string | null };
}) {
  const client = await prisma.client
    .findFirst({
      where: { orgId: input.orgId, jobs: { some: { id: input.jobId } } },
      select: { email: true, fullName: true },
    })
    .catch(() => null);

  if (!client?.email) return;

  const templateKey = input.templateKey ?? defaultTemplateKeyForStatus(input.newStatus);
  const type: OutboundMessageType = isOutboundMessageType(templateKey)
    ? (templateKey as OutboundMessageType)
    : OutboundMessageType.JOB_STATUS_UPDATE;

  const { complaintUrl, ratingUrl, trackingUrl: fullTrackingUrl } = statusMessageLinks(input.orgId, { id: input.jobId, jobNumber: input.jobNumber }, input.newStatus);
  const trackingUrl = (await trackingLinksEnabledForOrg(input.orgId)) || (await clientApprovesFromLink(input.orgId, input.jobId, input.newStatus)) ? fullTrackingUrl : "";

  const companyName = await businessNameFor(input.orgId);
  const view = await loadJobClientView(input.orgId, input.jobId, input.newStatus);
  const work = view.words.work;
  const vars = {
    customerName: client.fullName,
    jobNumber: input.jobNumber,
    oldStatus: input.oldStatus,
    newStatus: input.newStatus,
    oldStatusLabel: portalStatusLabel(input.oldStatus),
    newStatusLabel: input.short?.words ?? view.statusLabel,
    companyName,
    // Available to custom/policy templates as {{complaintUrl}} / {{ratingUrl}} / {{trackingUrl}}.
    complaintUrl,
    ratingUrl,
    // A template written before ratings existed says "review us: {{reviewUrl}}".
    // It now leads to the rating page, which offers the public review after a
    // 4 or 5.
    reviewUrl: ratingUrl,
    trackingUrl,
    ...shortMark(input.short),
  };

  const fallbackSubject = `Your ${work}, job ${input.jobNumber}: ${vars.newStatusLabel}`;
  const bodyBlocks = [`Hi ${client.fullName},`, `An update on your ${work}, job ${input.jobNumber}: ${vars.newStatusLabel}.`];
  if (trackingUrl) bodyBlocks.push(`Track your ${work} live: ${trackingUrl}`);
  if (ratingUrl) bodyBlocks.push(`How did we do? Rate your ${work}, it takes a few seconds: ${ratingUrl}`);
  if (complaintUrl) bodyBlocks.push(`${ratingUrl ? "Something not right? Tell us: " : "Not happy with something? Let us know: "}${complaintUrl}`);
  const fallbackBody = signedBy(bodyBlocks.join("\n\n"), companyName);

  const rendered = await renderCommunicationTemplate({
    orgId: input.orgId,
    key: templateKey,
    channel: "EMAIL",
    variables: vars,
    fallback: { subject: fallbackSubject, body: fallbackBody },
  });

  const body = appendClientLinks(rendered.body, complaintUrl, ratingUrl, trackingUrl, companyName, work);

  await sendMessage({
    channel: "EMAIL",
    orgId: input.orgId,
    to: client.email,
    subject: rendered.subject ?? fallbackSubject,
    body,
    sendAt: await statusMessageSendAt({ orgId: input.orgId, jobId: input.jobId, channel: "EMAIL" }),
    type,
    jobId: input.jobId,
    templateKey,
    templateVars: JSON.stringify(vars),
  }).catch(() => null);
}

export async function scheduleReadyForPickupEmailNudges(input: {
  orgId: string;
  jobId: string;
  jobNumber: string;
  nudge1Hours: number | null;
  nudge2Hours: number | null;
  templateKey: string | null;
}) {
  const n1 = typeof input.nudge1Hours === "number" && input.nudge1Hours > 0 ? input.nudge1Hours : null;
  const n2 = typeof input.nudge2Hours === "number" && input.nudge2Hours > 0 ? input.nudge2Hours : null;
  if (!n1 && !n2) return;

  const client = await prisma.client
    .findFirst({
      where: { orgId: input.orgId, jobs: { some: { id: input.jobId } } },
      select: { email: true, fullName: true },
    })
    .catch(() => null);

  if (!client?.email) return;

  // De-dupe: remove any existing pending/failed nudges for this job.
  await cancelReadyForPickupNudges(input.orgId, input.jobId, "EMAIL");

  const baseKey = input.templateKey ?? OutboundMessageType.READY_FOR_PICKUP_NUDGE_1;
  const key1 = baseKey;
  const key2 = input.templateKey ? nudge2KeyFrom(baseKey) : OutboundMessageType.READY_FOR_PICKUP_NUDGE_2;

  const companyName = await businessNameFor(input.orgId);
  const readyView = await loadJobClientView(input.orgId, input.jobId, "READY_FOR_PICKUP");
  const { item } = readyView.words;
  const makeEmail = async (key: string) => {
    const fallbackSubject = readyView.lines ? `Ready: job ${input.jobNumber}` : `Ready for collection: job ${input.jobNumber}`;
    const fallbackBody = signedBy(
      readyView.lines
        ? `Hi ${client.fullName},\n\nA reminder: ${workspaceLine(readyView.lines.ready, item)} Your job number is ${input.jobNumber}.`
        : `Hi ${client.fullName},\n\nA reminder that your ${item} (job ${input.jobNumber}) is ready for collection.`,
      companyName,
    );
    const rendered = await renderCommunicationTemplate({
      orgId: input.orgId,
      key,
      channel: "EMAIL",
      variables: { customerName: client.fullName, jobNumber: input.jobNumber, companyName },
      fallback: { subject: fallbackSubject, body: fallbackBody },
    });
    return { subject: rendered.subject ?? fallbackSubject, body: rendered.body };
  };

  if (n1) {
    const msg = await makeEmail(key1);
    await sendMessage({
      channel: "EMAIL",
      orgId: input.orgId,
      to: client.email,
      subject: msg.subject,
      body: msg.body,
      type: OutboundMessageType.READY_FOR_PICKUP_NUDGE_1,
      jobId: input.jobId,
      sendAt: await automaticSendAt(input.orgId, new Date(Date.now() + n1 * 60 * 60 * 1000)),
      templateKey: key1,
      templateVars: JSON.stringify({ customerName: client.fullName, jobNumber: input.jobNumber }),
    }).catch(() => null);
  }

  if (n2) {
    const msg = await makeEmail(key2);
    await sendMessage({
      channel: "EMAIL",
      orgId: input.orgId,
      to: client.email,
      subject: msg.subject,
      body: msg.body,
      type: OutboundMessageType.READY_FOR_PICKUP_NUDGE_2,
      jobId: input.jobId,
      sendAt: await automaticSendAt(input.orgId, new Date(Date.now() + n2 * 60 * 60 * 1000)),
      templateKey: key2,
      templateVars: JSON.stringify({ customerName: client.fullName, jobNumber: input.jobNumber }),
    }).catch(() => null);
  }
}

/**
 * Tells the customer their warranty claim moved.
 *
 * A claim is the one moment a customer is most anxious and least informed —
 * they have brought a device back and want to know whether it will be covered.
 * Ordinary status changes already message them; claims did not.
 *
 * Best-effort, exactly like the payment confirmation above: no phone means no
 * message, and a provider failure leaves a FAILED outbox row on the job rather
 * than throwing back into the action that settled the claim. Settling a claim
 * must not fail because a message could not go out.
 */
export async function notifyWarrantyClaim(input: {
  orgId: string;
  jobId: string;
  jobNumber: string;
  event: "OPENED" | "RESOLVED" | "REJECTED";
  resolution?: string | null;
}) {
  const client = await prisma.client
    .findFirst({
      where: { orgId: input.orgId, jobs: { some: { id: input.jobId } } },
      select: { phone: true, fullName: true },
    })
    .catch(() => null);

  if (!client?.phone) return;

  const name = client.fullName?.trim() || "there";
  const outcome = input.resolution?.trim();

  // Rejection is the message that most needs to read like a person wrote it:
  // say the decision, give the reason, and leave the door open.
  const text =
    input.event === "OPENED"
      ? `Hi ${name}, we have logged a warranty claim on job ${input.jobNumber}. We will look at it and come back to you shortly.`
      : input.event === "RESOLVED"
        ? `Hi ${name}, your warranty claim on job ${input.jobNumber} has been settled.${outcome ? ` ${outcome}` : ""}`
        : `Hi ${name}, we have looked at your warranty claim on job ${input.jobNumber} and we are not able to cover this one.${outcome ? ` ${outcome}` : ""} Please get in touch if you would like to talk it through.`;
  const body = signedBy(text, await businessNameFor(input.orgId));

  await sendMessage({
    channel: "WHATSAPP",
    orgId: input.orgId,
    to: client.phone,
    body,
    sendAt: await automaticSendAt(input.orgId),
    type: OutboundMessageType.WARRANTY_CLAIM_UPDATE,
    jobId: input.jobId,
    provider: "meta",
  }).catch(() => null);
}

/**
 * The client's answer to a web repair request, approved or turned down. Goes
 * through the outbox, linked to the request, so the attempt is logged and
 * retried like any other client message (finding 77). Sent by staff deciding
 * it, so it goes at once and is not under the client-updates switch.
 */
export async function sendIntakeDecision(input: {
  orgId: string;
  repairRequestId: string;
  phone: string;
  customerName: string;
  requestNumber: string;
  preferredDropoffDate?: string | null;
  decision: "APPROVED" | "REJECTED";
}) {
  if (!input.phone?.trim()) return;
  const approved = input.decision === "APPROVED";
  const preferredDropoffDateLine = input.preferredDropoffDate ? `Drop-off date you asked for: ${input.preferredDropoffDate}` : "";
  const companyName = await businessNameFor(input.orgId);
  const fallback = signedBy(
    approved
      ? [`Hi ${input.customerName}, we can take your repair request ${input.requestNumber}.`, preferredDropoffDateLine, "Bring the device in when it suits you."].filter(Boolean).join("\n\n")
      : `Hi ${input.customerName}, we are not able to take your repair request ${input.requestNumber} at the moment. Please contact us if you would like to know more.`,
    companyName,
  );
  const key = approved ? OutboundMessageType.FRONT_DESK_APPROVED : OutboundMessageType.FRONT_DESK_REJECTED;
  const variables = approved
    ? { customerName: input.customerName, requestNumber: input.requestNumber, preferredDropoffDateLine, companyName }
    : { customerName: input.customerName, requestNumber: input.requestNumber, companyName };
  const rendered = await renderCommunicationTemplate({ orgId: input.orgId, key, channel: "WHATSAPP", variables, fallback: { body: fallback } });
  await sendMessage({
    channel: "WHATSAPP",
    orgId: input.orgId,
    to: input.phone,
    body: rendered.body,
    type: key,
    repairRequestId: input.repairRequestId,
    provider: "meta",
    templateKey: key,
    templateVars: JSON.stringify(variables),
    metaTemplateName: rendered.metaTemplateName,
    metaTemplateLanguage: rendered.metaLanguageCode,
    metaTemplateVars: rendered.metaParamValues.length > 0 ? JSON.stringify(rendered.metaParamValues) : null,
  });
}

/**
 * Business events that notify people.
 *
 * Each notify* function decides who an event reaches: staff through the bell
 * (staff-alerts.ts), the client through WhatsApp or email (client-messages.ts),
 * or both. The two halves live in those modules; this file only routes.
 */
import { loadOrgTrade, loadStatusWords } from "@/lib/trades/org-trade";
import { currentStage } from "@/lib/trades/stage-moves";
import { normalizeJobStatus } from "@/lib/job-status";
import { prisma } from "@/lib/prisma";
import { JobStatus, NotificationType } from "@prisma/client";

import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { alertStaff, alertUsers } from "@/lib/notifications/staff-alerts";
import {
  cancelReadyForPickupNudges,
  clientStatusWhatsAppEnabled,
  closeWaitingShortUpdates,
  getCommunicationPolicyForStatus,
  scheduleReadyForPickupEmailNudges,
  scheduleReadyForPickupNudges,
  sendClientEmailForStatusChange,
  sendClientPaymentConfirmation,
  sendClientWhatsAppForStatusChange,
  sendShortStatusUpdate,
  OUTSOURCING_STATUSES,
} from "@/lib/notifications/client-messages";
import { SHORT_PICKUP_REMINDER_HOURS, shortUpdatesFor } from "@/lib/notifications/short-updates";

/** One reminder for a job, even when it comes back to Ready. */
async function remindedToCollect(orgId: string, jobId: string): Promise<boolean> {
  return (await prisma.outboundMessage.count({ where: { orgId, jobId, type: "READY_FOR_PICKUP_NUDGE_1", status: "SENT" } })) > 0;
}

export {
  getUnreadNotifications,
  getAllNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  getUnreadCount,
  getUserPreferences,
  updateUserPreferences,
} from "@/lib/notifications/staff-alerts";
export {
  buildTrackingUrl,
  clientStatusWhatsAppEnabled,
  notifyClientJobCreated,
  notifyWarrantyClaim,
  trackingLinksEnabledForOrg,
} from "@/lib/notifications/client-messages";

export async function notifyStatusChange(
  orgId: string,
  jobId: string,
  oldStatus: JobStatus,
  newStatus: JobStatus,
  jobNumber: string,
  clientName: string,
  /** The trade stage the job left (lib/trades), so the message names it. */
  oldStageKey?: string | null,
) {
  // Best-effort: cancel READY_FOR_PICKUP nudges when the status changes away.
  if (oldStatus === JobStatus.READY_FOR_PICKUP && newStatus !== JobStatus.READY_FOR_PICKUP) {
    await cancelReadyForPickupNudges(orgId, jobId, "BOTH");
  }
  if (oldStatus !== newStatus) await closeWaitingShortUpdates(orgId, jobId).catch((error) => console.error("[notifications] closing waiting client messages failed", { jobId, error }));

  const title = "Status Changed";
  // A trade (lib/trades) names its stages in its own words; repair keeps its codes.
  const trade = await loadOrgTrade(orgId).catch(() => null);
  const words = trade?.stages ? await loadStatusWords(orgId).catch(() => null) : null;
  // A trade's status names the group of its stages ("Working"), and the job's
  // new stage by its own name; never a raw code such as WAITING FOR PARTS.
  const name = (s: JobStatus) =>
    (words ? (words as Partial<Record<string, string>>)[normalizeJobStatus(s)] ?? (words as Partial<Record<string, string>>)[s] : null) ?? s.replaceAll("_", " ");
  const landedStage = trade?.stages
    ? await prisma.job.findFirst({ where: { id: jobId, orgId }, select: { stageKey: true } })
        .then((j) => currentStage(trade.stages!, { status: newStatus, stageKey: j?.stageKey ?? null })?.label ?? null)
        .catch(() => null)
    : null;
  const leftStage = trade?.stages ? currentStage(trade.stages, { status: oldStatus, stageKey: oldStageKey ?? null })?.label ?? null : null;
  const message = `Job ${jobNumber} (${clientName}) status changed from ${leftStage ?? name(oldStatus)} to ${landedStage ?? name(newStatus)}`;

  const policy = await getCommunicationPolicyForStatus(orgId, newStatus);
  const dashboardEnabled = policy?.dashboardEnabled ?? true;

  if (dashboardEnabled) {
    await alertStaff(orgId, { type: NotificationType.STATUS_CHANGE, title, message, jobId }, { preference: "notifyStatusChange" });
  }

  // The org decides whether clients get WhatsApp status updates (ADR-007). A
  // policy that enables WhatsApp for this status picks the template and the
  // ready-for-pickup nudges; otherwise the built-in update goes out. Either
  // way it goes through the outbox, so the job's Messages tab shows it.
  // Nothing goes to the client while the repair is outsourced (finding 74).
  if (OUTSOURCING_STATUSES.has(newStatus)) return;

  const clientWhatsApp = await clientStatusWhatsAppEnabled(orgId);

  // The short set: only what the client needs, on one channel. The switch
  // above turns all of it off, email included.
  const updates = await shortUpdatesFor(orgId);
  if (updates) {
    if (!clientWhatsApp) return;
    await sendShortStatusUpdate({ orgId, jobId, jobNumber, oldStatus, newStatus, updates });
    if (updates.pickupReminder && newStatus === JobStatus.READY_FOR_PICKUP && !(await remindedToCollect(orgId, jobId))) {
      await scheduleReadyForPickupNudges({ orgId, jobId, jobNumber, nudge1Hours: policy?.nudge1Hours ?? SHORT_PICKUP_REMINDER_HOURS, nudge2Hours: null, templateKey: null });
    }
    return;
  }

  if (clientWhatsApp && policy?.whatsappEnabled) {
    await sendClientWhatsAppForStatusChange({ orgId, jobId, jobNumber, oldStatus, newStatus, templateKey: policy.templateKey ?? null });
  } else if (clientWhatsApp) {
    await sendClientWhatsAppForStatusChange({ orgId, jobId, jobNumber, oldStatus, newStatus, templateKey: null });
  }
  // Pickup reminders follow the WhatsApp switch for clients and the hours set
  // on the policy. They no longer also need the policy's own WhatsApp tick:
  // the status update goes out without it, and Eagle's reminders, set to 24
  // and 72 hours, had silently stopped because that tick was off.
  if (clientWhatsApp && policy && newStatus === JobStatus.READY_FOR_PICKUP && (policy.nudge1Hours || policy.nudge2Hours)) {
    await scheduleReadyForPickupNudges({
      orgId,
      jobId,
      jobNumber,
      nudge1Hours: policy.nudge1Hours,
      nudge2Hours: policy.nudge2Hours,
      templateKey: policy.whatsappEnabled ? policy.templateKey ?? null : null,
    });
  }

  // Email: status-change messages and optional nudges.
  if (policy?.emailEnabled) {
    await sendClientEmailForStatusChange({ orgId, jobId, jobNumber, oldStatus, newStatus, templateKey: policy.templateKey ?? null });
    if (newStatus === JobStatus.READY_FOR_PICKUP) {
      await scheduleReadyForPickupEmailNudges({
        orgId,
        jobId,
        jobNumber,
        nudge1Hours: policy.nudge1Hours,
        nudge2Hours: policy.nudge2Hours,
        templateKey: policy.templateKey ?? null,
      });
    }
  }
}

/**
 * A job moved between two stages of its trade that share one status, and the
 * client's words for it changed (a tailor's "Ready for your fitting"). The
 * client hears of it as of a status change; staff are not alerted, and the
 * pickup reminders are untouched because the status stays the same.
 */
export async function notifyStageChange(orgId: string, jobId: string, jobNumber: string, status: JobStatus) {
  if (OUTSOURCING_STATUSES.has(status)) return;
  const updates = await shortUpdatesFor(orgId);
  if (updates) {
    if (await clientStatusWhatsAppEnabled(orgId)) await sendShortStatusUpdate({ orgId, jobId, jobNumber, oldStatus: status, newStatus: status, updates });
    return;
  }
  const policy = await getCommunicationPolicyForStatus(orgId, status);
  if (await clientStatusWhatsAppEnabled(orgId)) {
    await sendClientWhatsAppForStatusChange({ orgId, jobId, jobNumber, oldStatus: status, newStatus: status, templateKey: null });
  }
  if (policy?.emailEnabled) {
    await sendClientEmailForStatusChange({ orgId, jobId, jobNumber, oldStatus: status, newStatus: status, templateKey: null });
  }
}

/** The business's own currency, for a cost quoted in a message. */
async function orgHomeCurrency(orgId: string) {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } }).catch(() => null);
  return normalizeCurrency(org?.baseCurrency, "UGX");
}

/**
 * Staff hear that a job is waiting on the client's answer (finding 7). The
 * client hears through the status-change message; this does not message them.
 */
export async function notifyApprovalNeeded(
  orgId: string,
  jobId: string,
  jobNumber: string,
  clientName: string,
  costEstimate: number
) {
  const title = "Approval Needed";
  const currency = await orgHomeCurrency(orgId);
  const cost = costEstimate > 0 ? ` Estimated cost: ${formatMoney(costEstimate, currency)}` : "";
  const message = `Job ${jobNumber} (${clientName}) is waiting for the client's approval.${cost}`;

  await alertStaff(orgId, { type: NotificationType.APPROVAL_NEEDED, title, message, jobId }, { preference: "notifyApprovalNeeded" });
}

export async function notifyJobAssigned(
  orgId: string,
  jobId: string,
  jobNumber: string,
  deviceInfo: string,
  technicianId: string
) {
  const title = "Job Assigned";
  const message = `You've been assigned job ${jobNumber} - ${deviceInfo}`;

  // The technician's own "Job given to you" switch (finding 7).
  const prefs = await prisma.notificationPreferences.findUnique({ where: { userId: technicianId }, select: { notifyJobAssigned: true } });
  if (prefs?.notifyJobAssigned === false) return;
  await alertUsers(orgId, [technicianId], { type: NotificationType.JOB_ASSIGNED, title, message, jobId });
}

export async function notifyEstimateSubmitted(
  orgId: string,
  jobId: string,
  jobNumber: string,
  deviceInfo: string,
  estimatedCost: number
) {
  const title = "Estimate Submitted";
  const withoutCosts = `External tech submitted estimate for job ${jobNumber} (${deviceInfo})`;
  const message = `${withoutCosts} - ${formatMoney(estimatedCost, await orgHomeCurrency(orgId))}`;

  await alertStaff(orgId, { type: NotificationType.ESTIMATE_SUBMITTED, title, message, jobId }, { preference: "notifyEstimateSubmitted", withoutCosts });
}

export async function notifyTimelineUpdate(
  orgId: string,
  jobId: string,
  jobNumber: string,
  deviceInfo: string,
  newTimeline: string
) {
  const title = "Timeline Updated";
  const message = `Job ${jobNumber} (${deviceInfo}) timeline updated: ${newTimeline}`;

  await alertStaff(orgId, { type: NotificationType.TIMELINE_UPDATED, title, message, jobId }, { preference: "notifyTimelineUpdated" });
}

export async function notifyDelayNote(
  orgId: string,
  jobId: string,
  jobNumber: string,
  deviceInfo: string,
  note: string
) {
  const title = "Delay Note Added";
  const message = `Job ${jobNumber} (${deviceInfo}) delay: ${note}`;

  await alertStaff(orgId, { type: NotificationType.DELAY_NOTE_ADDED, title, message, jobId }, { preference: "notifyDelayNote" });
}

// ---------------------------------------------------------------------------
// Stock level alerts — STOCK_LOW and STOCK_OUT
// Fires when qty crosses a threshold. Suppresses duplicates: won't re-fire
// the same level while stock hasn't recovered above it since the last alert.
// ---------------------------------------------------------------------------

export async function notifyStockAlert({
  orgId,
  partId,
  partName,
  qtyOnHand,
  reorderLevel,
  actorName,
}: {
  orgId: string;
  partId: string;
  partName: string;
  qtyOnHand: number;
  reorderLevel: number;
  actorName: string;
}) {
  const isOut = qtyOnHand === 0;
  const isLow = !isOut && reorderLevel > 0 && qtyOnHand <= reorderLevel;
  if (!isOut && !isLow) return;

  const alertType = isOut ? NotificationType.STOCK_OUT : NotificationType.STOCK_LOW;

  // Suppress duplicate: skip if the most recent stock alert for this part
  // is already the same type (stock hasn't recovered since last alert)
  const lastAlert = await prisma.notification.findFirst({
    where: {
      orgId,
      type: { in: [NotificationType.STOCK_OUT, NotificationType.STOCK_LOW] },
      message: { contains: partId , mode: "insensitive" as const},
    },
    orderBy: { createdAt: "desc" },
    select: { type: true },
  });
  if (lastAlert?.type === alertType) return;

  const title = isOut
    ? `Out of stock — ${partName}`
    : `Low stock — ${partName}`;
  const message = isOut
    ? `${partName} [${partId}] is now out of stock (0 units). Adjusted by ${actorName}.`
    : `${partName} [${partId}] is low — ${qtyOnHand} unit${qtyOnHand === 1 ? "" : "s"} remaining (reorder at ${reorderLevel}). Adjusted by ${actorName}.`;

  await alertStaff(orgId, { type: alertType, title, message }, { preference: "notifyStockAlert" });
}


// ---------------------------------------------------------------------------
// Payment received
// ---------------------------------------------------------------------------
export async function notifyPaymentReceived({
  orgId, jobId, jobNumber, amount, currency, actorName, refund = false,
}: { orgId: string; jobId: string; jobNumber: string; amount: number; currency: string; actorName: string; refund?: boolean }) {
  await alertStaff(
    orgId,
    { type: NotificationType.PAYMENT_RECEIVED, title: `${refund ? "Refund recorded" : "Payment received"} — ${jobNumber}`, message: `${currency} ${amount.toLocaleString()} ${refund ? "refunded" : "recorded"} on job ${jobNumber} by ${actorName}.`, jobId },
    { preference: "notifyPaymentReceived" },
  );

  // Client-facing confirmation (best-effort). Never for a refund: the client
  // would be told "payment received".
  if (!refund) {
    // Still caught, deliberately: telling the customer must never be able to
    // fail the recording of their payment. But it is no longer caught silently.
    await sendClientPaymentConfirmation({ orgId, jobId, jobNumber, amount, currency }).catch((err) => {
      console.error(`[payment-confirmation] job ${jobNumber}: confirmation failed after the payment was recorded:`, err);
    });
  }
}

// ---------------------------------------------------------------------------
// Warranty claim raised or settled
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Technician payout recorded
// ---------------------------------------------------------------------------
export async function notifyPayoutGenerated({
  orgId, jobId, jobNumber, techName, amount, actorName,
}: { orgId: string; jobId: string; jobNumber: string; techName: string; amount: number; actorName: string }) {
  await alertStaff(
    orgId,
    { type: NotificationType.PAYOUT_GENERATED, title: `Payout recorded — ${jobNumber}`, message: `Payout of ${amount.toLocaleString()} for ${techName} on job ${jobNumber} recorded by ${actorName}.`, jobId },
    { preference: "notifyPayoutGenerated", withoutCosts: null },
  );
}

// ---------------------------------------------------------------------------
// Job created
// ---------------------------------------------------------------------------
export async function notifyJobCreated({
  orgId, jobId, jobNumber, clientName, deviceLabel, actorName,
}: { orgId: string; jobId: string; jobNumber: string; clientName: string; deviceLabel: string; actorName: string }) {
  await alertStaff(
    orgId,
    { type: NotificationType.JOB_CREATED, title: `New job — ${jobNumber}`, message: `${clientName} · ${deviceLabel} — created by ${actorName}.`, jobId },
    { preference: "notifyJobCreated" },
  );
}

// ---------------------------------------------------------------------------
// Repair request received
// ---------------------------------------------------------------------------
export async function notifyRepairRequestReceived({
  orgId, requestNumber, clientName, deviceLabel,
}: { orgId: string; requestNumber: string; clientName: string; deviceLabel: string }) {
  await alertStaff(
    orgId,
    { type: NotificationType.REPAIR_REQUEST_RECEIVED, title: `New repair request — ${requestNumber}`, message: `${clientName} submitted a repair request for ${deviceLabel}.` },
    { preference: "notifyRepairRequest" },
  );
}

// ---------------------------------------------------------------------------
// Quotation accepted / rejected
// ---------------------------------------------------------------------------
export async function notifyQuotationStatus({
  orgId, quotationRef, status, clientName, actorName,
}: { orgId: string; quotationRef: string; status: "ACCEPTED" | "REJECTED"; clientName: string; actorName: string }) {
  const accepted = status === "ACCEPTED";
  await alertStaff(
    orgId,
    {
      type: accepted ? NotificationType.QUOTATION_ACCEPTED : NotificationType.QUOTATION_REJECTED,
      title: accepted ? `Quotation accepted — ${quotationRef}` : `Quotation rejected — ${quotationRef}`,
      message: accepted
        ? `${clientName}'s quotation ${quotationRef} was accepted by ${actorName}.`
        : `${clientName}'s quotation ${quotationRef} was rejected by ${actorName}.`,
    },
    { preference: "notifyQuotationStatus" },
  );
}

// ---------------------------------------------------------------------------
// Lead won / lost
// ---------------------------------------------------------------------------
export async function notifyLeadStatus({
  orgId, leadTitle, status, actorName,
}: { orgId: string; leadTitle: string; status: "WON" | "LOST"; actorName: string }) {
  await alertStaff(
    orgId,
    {
      type: status === "WON" ? NotificationType.LEAD_WON : NotificationType.LEAD_LOST,
      title: status === "WON" ? `Lead won — ${leadTitle}` : `Lead lost — ${leadTitle}`,
      message: status === "WON"
        ? `Lead "${leadTitle}" marked WON by ${actorName}.`
        : `Lead "${leadTitle}" marked LOST by ${actorName}.`,
    },
    { preference: "notifyLeadStatus" },
  );
}

// ---------------------------------------------------------------------------
// Purchase request submitted / approved
// ---------------------------------------------------------------------------
export async function notifyPurchaseRequest({
  orgId, requestNumber, status, actorName,
}: { orgId: string; requestNumber: string; status: "SUBMITTED" | "APPROVED"; actorName: string }) {
  await alertStaff(
    orgId,
    {
      type: status === "SUBMITTED" ? NotificationType.PURCHASE_REQUEST_SUBMITTED : NotificationType.PURCHASE_REQUEST_APPROVED,
      title: status === "SUBMITTED" ? `Purchase request — ${requestNumber}` : `Purchase request approved — ${requestNumber}`,
      message: status === "SUBMITTED"
        ? `Purchase request ${requestNumber} submitted by ${actorName} — awaiting review.`
        : `Purchase request ${requestNumber} approved by ${actorName}.`,
    },
    { preference: "notifyPurchaseRequest" },
  );
}

// ---------------------------------------------------------------------------
// Stock received (goods received against PO)
// ---------------------------------------------------------------------------
export async function notifyStockReceived({
  orgId, grnNumber, poReference, itemCount, actorName,
}: { orgId: string; grnNumber: string; poReference?: string; itemCount: number; actorName: string }) {
  await alertStaff(
    orgId,
    { type: NotificationType.STOCK_RECEIVED, title: `Stock received — ${grnNumber}`, message: `${itemCount} line${itemCount === 1 ? "" : "s"} received${poReference ? ` against PO ${poReference}` : ""} by ${actorName}.` },
    { preference: "notifyStockMovement" },
  );
}

// ---------------------------------------------------------------------------
// Stock transfer updated
// ---------------------------------------------------------------------------
export async function notifyStockTransferUpdated({
  orgId, transferNumber, status, actorName,
}: { orgId: string; transferNumber: string; status: "APPROVED" | "DISPATCHED" | "RECEIVED"; actorName: string }) {
  const label = status === "APPROVED" ? "approved" : status === "DISPATCHED" ? "dispatched" : "received";
  await alertStaff(
    orgId,
    { type: NotificationType.STOCK_TRANSFER_UPDATED, title: `Transfer ${label} — ${transferNumber}`, message: `Stock transfer ${transferNumber} was ${label} by ${actorName}.` },
    { preference: "notifyStockMovement" },
  );
}

// ---------------------------------------------------------------------------
// Stock count approved
// ---------------------------------------------------------------------------
export async function notifyStockCountApproved({
  orgId, countNumber, varianceCount, actorName,
}: { orgId: string; countNumber: string; varianceCount: number; actorName: string }) {
  await alertStaff(
    orgId,
    { type: NotificationType.STOCK_COUNT_APPROVED, title: `Stock count approved — ${countNumber}`, message: `Stock count ${countNumber} approved by ${actorName}. ${varianceCount} line${varianceCount === 1 ? "" : "s"} with variance reconciled.` },
    { preference: "notifyStockMovement" },
  );
}

// ---------------------------------------------------------------------------
// Field visit completed
// ---------------------------------------------------------------------------
export async function notifyFieldVisitCompleted({
  orgId, clientName, address, techName,
}: { orgId: string; clientName: string; address: string; techName: string }) {
  await alertStaff(
    orgId,
    { type: NotificationType.FIELD_VISIT_COMPLETED, title: `Field visit completed`, message: `Visit for ${clientName} at ${address} completed by ${techName}.` },
    { preference: "notifyFieldVisit" },
  );
}

// ---------------------------------------------------------------------------
// Credit note issued / refund issued
// ---------------------------------------------------------------------------
export async function notifyCreditNoteIssued({
  orgId, creditNoteNumber, clientName, amount, actorName,
}: { orgId: string; creditNoteNumber: string; clientName: string; amount: number; actorName: string }) {
  await alertStaff(
    orgId,
    { type: NotificationType.CREDIT_NOTE_ISSUED, title: `Credit note issued — ${creditNoteNumber}`, message: `Credit note ${creditNoteNumber} for ${clientName} (${amount.toLocaleString()}) issued by ${actorName}.` },
    { preference: "notifyCreditNote" },
  );
}

export async function notifyRefundIssued({
  orgId, creditNoteNumber, clientName, amount, actorName,
}: { orgId: string; creditNoteNumber: string; clientName: string; amount: number; actorName: string }) {
  await alertStaff(
    orgId,
    { type: NotificationType.REFUND_ISSUED, title: `Refund issued — ${creditNoteNumber}`, message: `Refund of ${amount.toLocaleString()} for ${clientName} issued by ${actorName}.` },
    { preference: "notifyCreditNote" },
  );
}

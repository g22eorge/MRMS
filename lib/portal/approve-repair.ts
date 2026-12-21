import "server-only";

import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { afterJobTransition, jobTransitionFields } from "@/lib/jobs/transition";
import { alertStaff } from "@/lib/notifications/staff-alerts";
import { prisma } from "@/lib/prisma";
import type { JobStatus } from "@prisma/client";
import { writeJobStatusHistory } from "@/lib/commercial/job-workflow";
import { notifyStageChange } from "@/lib/notifications";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { approvalStepFor } from "@/lib/trades/approval-step";
import { currentStage } from "@/lib/trades/stage-moves";

/**
 * A client approves their repair in the portal (owner 2026-12-08, finding 60).
 *
 * The approval starts the repair: the job moves from Awaiting approval to In
 * repair through the same fields and follow-up as a staff move (approval
 * recorded on the job, status history, the client's status message, staff
 * alerts), with the client named on the history line and in the audit.
 */
export type PortalApprovalResult = { ok: true; jobNumber: string } | { ok: false; error: string };

const MOVE_SELECT = {
  id: true, jobNumber: true, status: true, stageKey: true, clientBill: true, completedAt: true, workDone: true,
  diagnosisNotes: true, externalDiagnosis: true, quotedAt: true, quotationNumber: true,
} as const;

/** When the repair quotation stops being open: its quoted date plus the business's validity. */
export async function repairQuotationValidUntil(orgId: string, quotedAt: Date): Promise<Date> {
  const branding = await getDocumentBrandingSettings(orgId);
  const until = new Date(quotedAt);
  until.setDate(until.getDate() + branding.quoteValidityDays);
  return until;
}

/** Approve the repair quotation the shop sent for this client's job. */
export async function approveRepairFromPortal(input: {
  orgId: string;
  clientId: string;
  jobId: string;
  portalUserName: string;
  now?: Date;
}): Promise<PortalApprovalResult> {
  const now = input.now ?? new Date();
  const job = await prisma.job.findFirst({
    where: { id: input.jobId, orgId: input.orgId, clientId: input.clientId },
    select: MOVE_SELECT,
  });
  if (!job) return { ok: false, error: "That repair could not be found." };
  if (job.status !== "AWAITING_APPROVAL") return { ok: false, error: "This repair is not waiting for your approval." };
  if (!job.quotedAt) return { ok: false, error: "No quotation has been sent for this repair yet." };
  if (now > (await repairQuotationValidUntil(input.orgId, job.quotedAt))) {
    return { ok: false, error: "This quotation has expired. Please ask the shop to send you an updated one." };
  }
  return moveToRepair(input, job, `Approved by ${input.portalUserName} in the client portal`);
}

/**
 * Start the repair once the client has approved, if it is still waiting. Used
 * by the repair approval above and by an older sales quotation linked to the
 * job, so both leave the job in the same state.
 */
export async function startApprovedRepair(input: {
  orgId: string;
  clientId: string;
  jobId: string;
  portalUserName: string;
}): Promise<PortalApprovalResult> {
  const job = await prisma.job.findFirst({
    where: { id: input.jobId, orgId: input.orgId, clientId: input.clientId },
    select: MOVE_SELECT,
  });
  if (!job) return { ok: false, error: "That repair could not be found." };
  if (job.status !== "AWAITING_APPROVAL") return { ok: true, jobNumber: job.jobNumber };
  return moveToRepair(input, job, `Approved by ${input.portalUserName} in the client portal`);
}

async function moveToRepair(
  input: { orgId: string; clientId: string; portalUserName: string },
  job: { id: string; jobNumber: string; status: "AWAITING_APPROVAL" | string; stageKey: string | null; clientBill: number | null; completedAt: Date | null; workDone: string | null; diagnosisNotes: string | null; externalDiagnosis: string | null; quotationNumber: string | null },
  reason: string,
): Promise<PortalApprovalResult> {
  const { orgId } = input;
  // A business with trade stages moves on to the stage after the approval
  // (lib/trades): an installer's job waits for materials, a printer's goes to
  // print. Repair goes to In repair, as it always has.
  const trade = await loadOrgTrade(orgId).catch(() => null);
  const step = trade?.stages ? approvalStepFor(trade.stages, [currentStage(trade.stages, { status: "AWAITING_APPROVAL", stageKey: job.stageKey })?.key ?? ""], { status: "AWAITING_APPROVAL", stageKey: job.stageKey }) : null;
  const to: JobStatus = step ? (step.next.phase as JobStatus) : "IN_REPAIR";
  const data: Record<string, unknown> = await jobTransitionFields(orgId, { ...job, status: "AWAITING_APPROVAL" }, to);
  if (trade?.stages && !step) {
    // No stage follows the approval in this list: the job goes on by its
    // status, not left on the approval stage.
    data.stageKey = null;
  }
  if (step) {
    data.stageKey = step.next.key;
    // A move to a stage on the same status still records the client's yes.
    data.clientApproved = true;
    data.approvalDate = new Date();
  }
  // Only from Awaiting approval: a second tap, or staff moving it at the same
  // moment, finds it moved and stops, so the client hears once.
  const claimed = await prisma.job.updateMany({
    where: { id: job.id, orgId, clientId: input.clientId, status: "AWAITING_APPROVAL", stageKey: job.stageKey },
    data,
  });
  if (claimed.count === 0) return { ok: false, error: step ? "This has already been decided." : "This repair has already been decided." };

  if (to !== "AWAITING_APPROVAL") {
    await afterJobTransition({
      orgId,
      jobId: job.id,
      jobNumber: job.jobNumber,
      from: "AWAITING_APPROVAL",
      to,
      actorUserId: null,
      mayNameClient: true,
      reason,
      stage: step ? { from: step.current.key, to: step.next.key } : undefined,
    });
  } else if (step) {
    await writeJobStatusHistory({
      orgId, jobId: job.id, fromStatus: "AWAITING_APPROVAL", toStatus: "AWAITING_APPROVAL", changedById: null, reason,
      metadata: { fromStage: step.current.key, toStage: step.next.key },
    }).catch(() => {});
    await notifyStageChange(orgId, job.id, job.jobNumber, "AWAITING_APPROVAL").catch(() => {});
  }

  const landed = step ? step.next.label : "In repair";
  await alertStaff(orgId, {
    type: "QUOTATION_ACCEPTED",
    title: step ? "Approved by client" : "Repair approved by client",
    message: `${input.portalUserName} approved ${job.quotationNumber ?? "the quotation"} for ${job.jobNumber} in the client portal. It is now ${step ? "at " : ""}${landed}.`,
    jobId: job.id,
  }).catch(() => {});

  // The approval is committed; a failed audit write must not turn it into an error.
  await writeSystemAuditEvent({
    orgId,
    actorUserId: null,
    entityType: "Job",
    entityId: job.id,
    action: "REPAIR_APPROVED_PORTAL",
    summary: `${job.jobNumber} approved by portal user ${input.portalUserName}; moved to ${landed}`,
    after: { status: to, stageKey: step?.next.key ?? null, clientApproved: true, quotationNumber: job.quotationNumber },
  }).catch(() => {});

  return { ok: true, jobNumber: job.jobNumber };
}

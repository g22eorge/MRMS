import "server-only";

import type { JobStatus } from "@prisma/client";

import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { writeJobStatusHistory } from "@/lib/commercial/job-workflow";
import { afterJobTransition, jobTransitionFields } from "@/lib/jobs/transition";
import { notifyStageChange } from "@/lib/notifications";
import { alertStaff } from "@/lib/notifications/staff-alerts";
import { prisma } from "@/lib/prisma";
import { loadOrgTrade } from "./org-trade";
import { approvalStepFor } from "./approval-step";
import { approvingStageKeys } from "./stage-tools";
import { tradeWorkspace } from "./workspace";

/**
 * A client approves a stage of their job from the public status link (trade
 * workspaces): a printer's proof, a carpenter's design, a garage's or
 * installer's quote. The job moves on to the next stage through the same
 * fields and follow up as a staff move (approval recorded, status history,
 * the client's message, staff alerts), with the client named on the history.
 *
 * The caller has already checked the visitor's pass for this job (the last
 * four digits of its phone number), so this is the client's own word.
 */
export type StatusApprovalResult = { ok: true } | { ok: false; error: string };

export async function approveStageFromStatusLink(jobId: string): Promise<StatusApprovalResult> {
  return approveWaitingStage(jobId, { by: "client" });
}

/**
 * Who said yes to a stage that waits for approval: the client from their
 * status link, or an insurer whose answer a member of staff records (a
 * garage's insurance job). Both move the job the same way.
 */
export type StageApprover =
  | { by: "client" }
  | { by: "insurer"; orgId: string; actorUserId: string; insurer: string; reference: string; extra?: Record<string, unknown> };

export async function approveWaitingStage(jobId: string, who: StageApprover): Promise<StatusApprovalResult> {
  const job = await prisma.job.findFirst({
    where: { id: jobId, ...(who.by === "insurer" ? { orgId: who.orgId } : {}) },
    select: {
      id: true, orgId: true, jobNumber: true, status: true, stageKey: true, clientBill: true, completedAt: true,
      workDone: true, diagnosisNotes: true, externalDiagnosis: true,
    },
  });
  if (!job) return { ok: false, error: "This job could not be found." };
  const trade = await loadOrgTrade(job.orgId);
  const ws = tradeWorkspace(trade.template.key);
  const step = trade.stages && ws ? approvalStepFor(trade.stages, approvingStageKeys(trade.stages, ws), job) : null;
  if (!step) return { ok: false, error: who.by === "client" ? "This job is not waiting for your approval." : "This job is not waiting for approval." };

  const now = new Date();
  const reason = who.by === "client"
    ? `Approved by the client from the status link`
    : `Approved by the insurer, ${who.insurer}${who.reference ? `, reference ${who.reference}` : ""}`;
  const actorUserId = who.by === "insurer" ? who.actorUserId : null;
  const extra = who.by === "insurer" ? who.extra ?? {} : {};
  const to = step.next.phase as JobStatus;
  if (to !== job.status) {
    const data = { ...(await jobTransitionFields(job.orgId, job, to)), stageKey: step.next.key, clientApproved: true, approvalDate: now, ...extra };
    // Only from where it was read: a second tap finds it moved and stops.
    const claimed = await prisma.job.updateMany({ where: { id: job.id, status: job.status, stageKey: job.stageKey }, data });
    if (!claimed.count) return { ok: false, error: "This has already been approved." };
    await afterJobTransition({
      orgId: job.orgId, jobId: job.id, jobNumber: job.jobNumber, from: job.status, to,
      actorUserId, mayNameClient: true, reason, stage: { from: step.current.key, to: step.next.key },
    });
  } else {
    const claimed = await prisma.job.updateMany({
      where: { id: job.id, status: job.status, stageKey: job.stageKey },
      data: { stageKey: step.next.key, clientApproved: true, approvalDate: now, ...extra },
    });
    if (!claimed.count) return { ok: false, error: "This has already been approved." };
    await writeJobStatusHistory({
      orgId: job.orgId, jobId: job.id, fromStatus: job.status, toStatus: job.status, changedById: actorUserId, reason,
      metadata: { fromStage: step.current.key, toStage: step.next.key },
    }).catch(() => {});
    await notifyStageChange(job.orgId, job.id, job.jobNumber, job.status).catch(() => {});
  }

  // The client's yes accepts the quotation they were shown, as accepting it in
  // the portal does: quote follow ups stop and the lead behind it is won.
  await acceptJobQuotation(job.orgId, job.id, now).catch((error) => {
    console.error("[trades] accepting the quotation after a status link approval failed", { jobId: job.id, error });
  });

  await alertStaff(job.orgId, {
    type: "QUOTATION_ACCEPTED",
    title: who.by === "client" ? "Approved by client" : "Approved by insurer",
    message: `${who.by === "client" ? "The client" : `The insurer, ${who.insurer},`} approved the ${step.current.label.toLowerCase()} for ${job.jobNumber}. It is now at ${step.next.label}.`,
    jobId: job.id,
  }).catch(() => {});
  await writeSystemAuditEvent({
    orgId: job.orgId,
    actorUserId,
    entityType: "Job",
    entityId: job.id,
    action: who.by === "client" ? "STAGE_APPROVED_STATUS_LINK" : "STAGE_APPROVED_INSURER",
    summary: `${job.jobNumber} ${step.current.label} ${who.by === "client" ? "approved by the client from the status link" : `approved by the insurer ${who.insurer}`}; moved to ${step.next.label}`,
    after: { stageKey: step.next.key, status: to, clientApproved: true },
  }).catch(() => {});
  return { ok: true };
}

/** The job's open quotation, the one the client approved, marked accepted. */
async function acceptJobQuotation(orgId: string, jobId: string, now: Date): Promise<void> {
  const quotation = await prisma.quotation.findFirst({
    where: { orgId, jobId, status: "SENT", convertedToInvoiceId: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, leadId: true },
  });
  if (!quotation) return;
  await prisma.$transaction(async (tx) => {
    const updated = await tx.quotation.updateMany({ where: { id: quotation.id, orgId, status: "SENT" }, data: { status: "ACCEPTED", acceptedAt: now } });
    if (updated.count && quotation.leadId) {
      await tx.lead.updateMany({
        where: { id: quotation.leadId, orgId, status: { not: "WON" } },
        data: { status: "WON", convertedAt: now, closedAt: null, lostReason: null },
      });
    }
  });
}

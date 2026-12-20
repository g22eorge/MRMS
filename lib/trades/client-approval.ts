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
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: {
      id: true, orgId: true, jobNumber: true, status: true, stageKey: true, clientBill: true, completedAt: true,
      workDone: true, diagnosisNotes: true, externalDiagnosis: true,
    },
  });
  if (!job) return { ok: false, error: "This job could not be found." };
  const trade = await loadOrgTrade(job.orgId);
  const ws = tradeWorkspace(trade.template.key);
  const step = trade.stages && ws ? approvalStepFor(trade.stages, ws.clientApproves, job) : null;
  if (!step) return { ok: false, error: "This job is not waiting for your approval." };

  const now = new Date();
  const reason = `Approved by the client from the status link`;
  const to = step.next.phase as JobStatus;
  if (to !== job.status) {
    const data = { ...(await jobTransitionFields(job.orgId, job, to)), stageKey: step.next.key, clientApproved: true, approvalDate: now };
    // Only from where it was read: a second tap finds it moved and stops.
    const claimed = await prisma.job.updateMany({ where: { id: job.id, status: job.status, stageKey: job.stageKey }, data });
    if (!claimed.count) return { ok: false, error: "This has already been approved." };
    await afterJobTransition({
      orgId: job.orgId, jobId: job.id, jobNumber: job.jobNumber, from: job.status, to,
      actorUserId: null, mayNameClient: true, reason, stage: { from: step.current.key, to: step.next.key },
    });
  } else {
    const claimed = await prisma.job.updateMany({
      where: { id: job.id, status: job.status, stageKey: job.stageKey },
      data: { stageKey: step.next.key, clientApproved: true, approvalDate: now },
    });
    if (!claimed.count) return { ok: false, error: "This has already been approved." };
    await writeJobStatusHistory({
      orgId: job.orgId, jobId: job.id, fromStatus: job.status, toStatus: job.status, changedById: null, reason,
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
    title: "Approved by client",
    message: `The client approved the ${step.current.label.toLowerCase()} for ${job.jobNumber}. It is now at ${step.next.label}.`,
    jobId: job.id,
  }).catch(() => {});
  await writeSystemAuditEvent({
    orgId: job.orgId,
    actorUserId: null,
    entityType: "Job",
    entityId: job.id,
    action: "STAGE_APPROVED_STATUS_LINK",
    summary: `${job.jobNumber} ${step.current.label} approved by the client from the status link; moved to ${step.next.label}`,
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

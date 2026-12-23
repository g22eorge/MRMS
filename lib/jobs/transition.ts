import type { JobStatus, Role } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { sanitizeOptionalText } from "@/lib/sanitize";
import { checkJobMove, needsPriceFirst, NEEDS_PRICE_MESSAGE } from "@/lib/jobs/lifecycle";
import { issueJobInvoice } from "@/lib/commercial/job-invoice";
import { writeJobStatusHistory } from "@/lib/commercial/job-workflow";
import { releaseHeldPartsForFinishedJob } from "@/lib/inventory/job-parts";
import { notifyApprovalNeeded, notifyStatusChange } from "@/lib/notifications";
import { clientDisplayName } from "@/lib/client-name";
import { FINISHED_JOB_STATUSES } from "@/lib/job-status";
import { jobHistoryWrite } from "@/lib/audit/record";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { currentStage, stageForStatus } from "@/lib/trades/stage-moves";
import { scheduleServiceReminder } from "@/lib/trades/reminders";
import { creditCancelledTradeJob } from "@/lib/trades/cancel-credit";

/**
 * What a job status change does (issue #9). lib/jobs/lifecycle.ts says which
 * moves exist and who may make them; this module carries a move out:
 *
 * - the fields a move sets: approval on leaving AWAITING_APPROVAL, the
 *   completed / closed / delivered dates, who received the device and how,
 *   a zero bill for a job finished with nothing to charge, and a drafted
 *   repair log on first completion;
 * - what follows it: the PAID zero invoice for a no-charge close, the invoice
 *   on completion, releasing parts still held when a job finishes, the
 *   client's status message and the status history row.
 *
 * Every status change goes through here, so each one gets the same effects.
 * Server-only; lifecycle.ts stays safe for client components.
 */

/** The job as it was before the move. */
export type JobBeforeMove = {
  id: string;
  status: JobStatus;
  clientBill: number | null;
  /** When it was finished, if it has been; a delivery keeps an earlier date. */
  completedAt?: Date | null;
  workDone?: string | null;
  diagnosisNotes?: string | null;
  externalDiagnosis?: string | null;
};

/** What the person making the move said about it. */
export type MoveFacts = {
  workflowReason?: string | null;
  deliveryMethod?: "PICKUP" | "DELIVERY" | "COURIER" | null;
  deliveredTo?: string | null;
  /** A repair log typed with the move; a typed log is never replaced by the draft. */
  workDone?: string | null;
  /** A bill set in the same save, if any. */
  clientBill?: number;
};

const HANDOVER: readonly JobStatus[] = FINISHED_JOB_STATUSES;

/** Where a job goes from approval when the client did not say yes. */
const NOT_APPROVED: readonly JobStatus[] = ["CLOSED", "RECEIVED", "DIAGNOSING", "REFERRED"];

/**
 * The fields a move from `job.status` to `to` sets, to save in the same update
 * as anything else the form changed. Async only for the repair-log draft.
 */
export async function jobTransitionFields(
  orgId: string,
  job: JobBeforeMove,
  to: JobStatus,
  facts: MoveFacts = {},
): Promise<Record<string, unknown>> {
  const data: Record<string, unknown> = { status: to };
  const now = new Date();

  if (job.status === "AWAITING_APPROVAL") {
    // Moving on from approval means the client said yes; closing, or going back
    // to an earlier step, means they did not. Repair only ever moves on to
    // IN_REPAIR; a trade's next stage can also wait for materials (lib/trades).
    data.clientApproved = !NOT_APPROVED.includes(to);
    data.approvalDate = now;
  }
  if (to === "COMPLETED") data.completedAt = now;
  if (to === "CLOSED") data.closedAt = now;
  if (to === "DELIVERED") {
    data.deliveredAt = now;
    // Delivered is finished, like Completed (owner 2026-12-07): a job handed
    // straight over gets its finish date now unless it already has one.
    if (!job.completedAt) data.completedAt = now;
  }

  // Finished with nothing to charge: record a zero bill. The job is then
  // issued a PAID zero invoice and reads client-paid (ADR-006). A bill already
  // on record is kept and stays owed until paid or credited. A job closed
  // with no price stays unpriced and gets no invoice at all (owner,
  // 2026-12-21): nothing was agreed, so nothing is billed, not even zero.
  if (to === "COMPLETED" || (to === "DELIVERED" && !job.completedAt)) {
    const bill = typeof facts.clientBill === "number" ? facts.clientBill : job.clientBill;
    if (bill === null || bill === 0) data.clientBill = 0;
  }

  if (HANDOVER.includes(to)) {
    if (facts.deliveryMethod) data.deliveryMethod = facts.deliveryMethod;
    const deliveredTo = sanitizeOptionalText(facts.deliveredTo ?? undefined);
    if (deliveredTo) data.deliveredTo = deliveredTo;
  }

  // Draft the repair log on first completion when nobody wrote one: the fault
  // found and the parts fitted, still editable afterwards. Never replaces a
  // typed log.
  if (
    to === "COMPLETED" &&
    job.status !== "COMPLETED" &&
    !sanitizeOptionalText(facts.workDone ?? undefined) &&
    !sanitizeOptionalText(job.workDone ?? undefined)
  ) {
    const draft = await draftRepairLog(job.id, job).catch(() => null);
    if (draft) data.workDone = draft;
  }
  return data;
}

/**
 * What follows a move once it is saved. Best-effort throughout: a failure here
 * is logged and never undoes the status change, which is already committed.
 */
export async function afterJobTransition(input: {
  orgId: string;
  jobId: string;
  jobNumber: string;
  from: JobStatus;
  to: JobStatus;
  /** Null when the client made the move, approving in the portal. */
  actorUserId: string | null;
  /** False when the person moving it may not see client details (external technicians). */
  mayNameClient: boolean;
  /** Shown on the status history line. */
  reason?: string | null;
  /** The trade stages moved between, when the business has stages (lib/trades). */
  stage?: { from: string | null | undefined; to: string };
}): Promise<void> {
  const { orgId, jobId, from, to, actorUserId } = input;
  if (from === to) return;

  if (to === "CLOSED") {
    const saved = await prisma.job.findFirst({ where: { id: jobId, orgId }, select: { clientBill: true } });
    if (saved?.clientBill === 0) {
      await issueJobInvoice({ orgId, jobId, actorUserId }).catch((error) => {
        console.error("[jobs] zero invoice on no-charge close failed", error);
      });
    }
    // A trade business's cancelled job asks for no more money; a deposit
    // stays with the client as credit (lib/trades/cancel-credit). Not repair.
    await creditCancelledTradeJob({ orgId, jobId, actorUserId }).catch((error) => {
      console.error("[jobs] crediting a cancelled job failed", error);
    });
  }

  if (to === "COMPLETED" || to === "DELIVERED") {
    // A zero bill gets a PAID zero invoice, so collections and delivery
    // notes cover it too. Delivered is finished too; a job that already has
    // its invoice keeps it (issueJobInvoice updates, never duplicates).
    await issueJobInvoice({ orgId, jobId, actorUserId }).catch((error) => {
      console.error("[jobs] auto-invoice on completion failed", error);
    });
  }

  // A finished job stops holding parts: anything reserved and not marked as
  // fitted goes back to available stock.
  await releaseHeldPartsForFinishedJob(orgId, jobId, to).catch((error) => {
    console.error("[jobs] releasing held parts on finish failed", error);
  });

  try {
    const clientName = input.mayNameClient
      ? clientDisplayName(
          (await prisma.job.findFirst({ where: { id: jobId, orgId }, select: { client: { select: { fullName: true, organization: true } } } }))
            ?.client ?? null,
          "Client",
        )
      : "Client";
    await notifyStatusChange(orgId, jobId, from, to, input.jobNumber, clientName, input.stage?.from);
    if (to === "AWAITING_APPROVAL") {
      const bill = await prisma.job.findFirst({ where: { id: jobId, orgId }, select: { clientBill: true } });
      await notifyApprovalNeeded(orgId, jobId, input.jobNumber, clientName, bill?.clientBill ?? 0);
    }
  } catch (error) {
    console.error("[jobs] status change notifications failed (the move is committed)", { jobId, error });
  }
  // A trade that services (lib/trades) reminds the client before the next service.
  if (to === "COMPLETED" || to === "DELIVERED") {
    await scheduleServiceReminder(orgId, jobId, to).catch((error) => {
      console.error("[jobs] scheduling the service reminder failed (the move is committed)", { jobId, error });
    });
  }
  // The repair timeline the client portal and staff see.
  await writeJobStatusHistory({
    orgId,
    jobId,
    fromStatus: from,
    toStatus: to,
    changedById: actorUserId,
    reason: input.reason ?? null,
    metadata: input.stage ? { fromStage: input.stage.from ?? null, toStage: input.stage.to } : undefined,
  });
}

export type TransitionJobResult = { ok: true; from: JobStatus; to: JobStatus } | { ok: false; error: string };

/**
 * Move a job to `to`: check the move is allowed for this user, save it with its
 * fields, and carry out what follows. For callers that change only the status
 * (the one-time external assignment); the job form, which saves other fields
 * in the same update, uses jobTransitionFields and afterJobTransition.
 */
export async function transitionJob(input: {
  orgId: string;
  jobId: string;
  to: JobStatus;
  actor: { id: string; role: Role; permissions?: string[] };
  facts?: MoveFacts;
}): Promise<TransitionJobResult> {
  const { orgId, jobId, to, actor } = input;
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId },
    select: { id: true, jobNumber: true, status: true, stageKey: true, clientBill: true, completedAt: true, workDone: true, diagnosisNotes: true, externalDiagnosis: true },
  });
  if (!job) return { ok: false, error: "Job not found" };
  if (job.status === to) return { ok: true, from: job.status, to };

  const refusal = checkJobMove(job.status, to, actor);
  if (refusal === "INVALID_TRANSITION") return { ok: false, error: "Invalid status transition" };
  if (refusal === "FORBIDDEN") return { ok: false, error: "You do not have permission for this status change" };
  if (needsPriceFirst(job.status, to, job.clientBill)) return { ok: false, error: NEEDS_PRICE_MESSAGE };

  const data = await jobTransitionFields(orgId, job, to, input.facts);
  // A business with trade stages keeps the job on the stage of its new status
  // (lib/trades), so the job page, client words and the next move agree.
  const stage = await landingStage(orgId, job, to);
  if (stage) data.stageKey = stage.to;
  // Only from the status read above: a second move at the same moment finds
  // it changed and stops, so the client hears once (finding 75).
  const claimed = await prisma.job.updateMany({ where: { id: jobId, orgId, status: job.status }, data });
  if (!claimed.count) return { ok: false, error: "This job's status changed just now. Refresh and try again." };
  await jobHistoryWrite(prisma, {
      orgId,
      jobId,
      userId: actor.id,
      action: "STATUS_CHANGED",
      detail: JSON.stringify({ requestedStatus: to, fromStatus: job.status, toStatus: to }),
    });
  await afterJobTransition({
    orgId,
    jobId,
    jobNumber: job.jobNumber,
    from: job.status,
    to,
    actorUserId: actor.id,
    mayNameClient: actor.role !== "TECHNICIAN_EXTERNAL",
    stage: stage ?? undefined,
  });
  return { ok: true, from: job.status, to };
}

async function draftRepairLog(
  jobId: string,
  diagnosis: { diagnosisNotes?: string | null; externalDiagnosis?: string | null },
): Promise<string | null> {
  const fitted = await prisma.partReservation.findMany({
    where: { jobId, status: "CONSUMED" },
    select: { quantity: true, part: { select: { name: true } } },
  });
  const parts = fitted.map((l) => `${l.part?.name ?? "Part"}${l.quantity > 1 ? ` (x${l.quantity})` : ""}`).filter(Boolean);
  const fault =
    sanitizeOptionalText(diagnosis.externalDiagnosis ?? undefined) ?? sanitizeOptionalText(diagnosis.diagnosisNotes ?? undefined);
  const sentences: string[] = [];
  if (fault) sentences.push(`Fault found: ${fault}.`);
  sentences.push(parts.length > 0 ? `Parts fitted: ${parts.join(", ")}.` : "No parts recorded as fitted.");
  const draft = sentences.join(" ").trim();
  return draft.length > 0 ? draft.slice(0, 1000) : null;
}

/**
 * For a business with trade stages: the stage a move by status lands on, with
 * the stage it leaves, for the job's history. Null for repair, or when no
 * stage sits on that status.
 */
export async function landingStage(
  orgId: string,
  job: { status: JobStatus; stageKey?: string | null },
  to: JobStatus,
): Promise<{ from: string | null; to: string } | null> {
  const trade = await loadOrgTrade(orgId).catch(() => null);
  if (!trade?.stages) return null;
  const here = currentStage(trade.stages, { status: job.status, stageKey: job.stageKey ?? null });
  const landing = stageForStatus(trade.stages, { status: job.status, stageKey: job.stageKey ?? null }, to);
  return landing ? { from: here?.key ?? null, to: landing.key } : null;
}

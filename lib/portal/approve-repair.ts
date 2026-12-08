import "server-only";

import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { afterJobTransition, jobTransitionFields } from "@/lib/jobs/transition";
import { alertStaff } from "@/lib/notifications/staff-alerts";
import { prisma } from "@/lib/prisma";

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
  id: true, jobNumber: true, status: true, clientBill: true, completedAt: true, workDone: true,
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
  job: { id: string; jobNumber: string; status: "AWAITING_APPROVAL" | string; clientBill: number | null; completedAt: Date | null; workDone: string | null; diagnosisNotes: string | null; externalDiagnosis: string | null; quotationNumber: string | null },
  reason: string,
): Promise<PortalApprovalResult> {
  const { orgId } = input;
  const data = await jobTransitionFields(orgId, { ...job, status: "AWAITING_APPROVAL" }, "IN_REPAIR");
  // Only from Awaiting approval: a second tap, or staff moving it at the same
  // moment, finds it moved and stops, so the client hears once.
  const claimed = await prisma.job.updateMany({
    where: { id: job.id, orgId, clientId: input.clientId, status: "AWAITING_APPROVAL" },
    data,
  });
  if (claimed.count === 0) return { ok: false, error: "This repair has already been decided." };

  await afterJobTransition({
    orgId,
    jobId: job.id,
    jobNumber: job.jobNumber,
    from: "AWAITING_APPROVAL",
    to: "IN_REPAIR",
    actorUserId: null,
    mayNameClient: true,
    reason,
  });

  await alertStaff(orgId, {
    type: "QUOTATION_ACCEPTED",
    title: "Repair approved by client",
    message: `${input.portalUserName} approved ${job.quotationNumber ?? "the quotation"} for ${job.jobNumber} in the client portal. It is now In repair.`,
    jobId: job.id,
  }).catch(() => {});

  // The approval is committed; a failed audit write must not turn it into an error.
  await writeSystemAuditEvent({
    orgId,
    actorUserId: null,
    entityType: "Job",
    entityId: job.id,
    action: "REPAIR_APPROVED_PORTAL",
    summary: `${job.jobNumber} approved by portal user ${input.portalUserName}; moved to In repair`,
    after: { status: "IN_REPAIR", clientApproved: true, quotationNumber: job.quotationNumber },
  }).catch(() => {});

  return { ok: true, jobNumber: job.jobNumber };
}

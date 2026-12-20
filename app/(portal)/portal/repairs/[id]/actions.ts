"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requirePortalSession } from "@/lib/portal-auth";
import { alertStaff } from "@/lib/notifications/staff-alerts";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { quotationHasExpired } from "@/lib/sales/quotation-expiry";
import { loadOrgZone } from "@/lib/org-zone";
import { portalSectionOn } from "@/lib/portal/sections";
import { approveRepairFromPortal, startApprovedRepair } from "@/lib/portal/approve-repair";
import { PORTAL_APPROVER_NOTE, portalUserMayApprove } from "@/lib/portal/approval-roles";

/** Back to the repair page with a message the page shows in a banner. */
function backWithError(jobId: string, message: string): never {
  const path = jobId ? `/portal/repairs/${encodeURIComponent(jobId)}` : "/portal/repairs";
  redirect(`${path}?error=${encodeURIComponent(message)}`);
}

/**
 * The client approves the repair quotation the shop sent, which starts the
 * repair (owner 2026-12-08, finding 60).
 */
export async function approveRepairAction(formData: FormData): Promise<void> {
  const { org, client, portalUser } = await requirePortalSession();
  const jobId = String(formData.get("jobId") ?? "").trim();
  if (!jobId) backWithError(jobId, "That repair could not be found.");
  if (!(await portalSectionOn(org.id, "repairs"))) redirect("/portal/dashboard");
  if (!portalUserMayApprove(portalUser.role)) backWithError(jobId, PORTAL_APPROVER_NOTE);
  const result = await approveRepairFromPortal({ orgId: org.id, clientId: client.id, jobId, portalUserName: portalUser.name });
  if (!result.ok) backWithError(jobId, result.error);
  revalidatePath(`/portal/repairs/${jobId}`);
}

/** Portal user approves a SENT quotation for one of their repairs. */
export async function approveQuotationAction(formData: FormData): Promise<void> {
  const { org, client, portalUser } = await requirePortalSession();
  const quotationId = String(formData.get("quotationId") ?? "").trim();
  const jobId = String(formData.get("jobId") ?? "").trim();
  if (!(await portalSectionOn(org.id, "documents"))) redirect("/portal/dashboard");
  if (!quotationId) backWithError(jobId, "That quotation could not be found.");
  if (!portalUserMayApprove(portalUser.role)) backWithError(jobId, PORTAL_APPROVER_NOTE);

  // Isolation: the quote must be SENT and belong to a job owned by this client.
  const quotation = await prisma.quotation.findFirst({
    where: { id: quotationId, orgId: org.id, status: "SENT", convertedToInvoiceId: null, job: { clientId: client.id } },
    select: { id: true, quoteNumber: true, jobId: true, leadId: true, status: true, validUntil: true },
  });
  if (!quotation) backWithError(jobId, "This quotation was not found or has already been decided.");
  // The price was promised until a date; past it, the shop renews the quotation first.
  if (quotationHasExpired(quotation, new Date(), await loadOrgZone(org.id))) {
    backWithError(jobId, "This quotation has expired. Please ask the shop to send you an updated one.");
  }

  // Accepting the quote is the client's approval of the work, as on the staff side.
  const now = new Date();
  const accepted = await prisma.$transaction(async (tx) => {
    // Guarded on SENT so a double tap cannot accept twice.
    const updated = await tx.quotation.updateMany({
      where: { id: quotation.id, orgId: org.id, status: "SENT" },
      data: { status: "ACCEPTED", acceptedAt: now },
    });
    if (updated.count === 0) return false;
    if (quotation.jobId) {
      await tx.job.updateMany({
        where: { id: quotation.jobId, orgId: org.id, clientId: client.id },
        data: { clientApproved: true, approvalDate: now },
      });
    }
    // As when staff record the acceptance: the lead behind the quote is won.
    if (quotation.leadId) {
      await tx.lead.updateMany({
        // A lead already won keeps the date it was won (targets count wins by convertedAt).
        where: { id: quotation.leadId, orgId: org.id, status: { not: "WON" } },
        data: { status: "WON", convertedAt: now, closedAt: null, lostReason: null },
      });
    }
    return true;
  });
  if (!accepted) backWithError(jobId, "This quotation has already been decided.");

  // Approving the work starts it, as approving the repair quotation does.
  if (quotation.jobId) {
    await startApprovedRepair({ orgId: org.id, clientId: client.id, jobId: quotation.jobId, portalUserName: portalUser.name }).catch(() => null);
  }

  await alertStaff(org.id, {
    type: "QUOTATION_ACCEPTED",
    title: "Quotation approved by client",
    message: `${portalUser.name} approved ${quotation.quoteNumber} in the client portal.`,
    jobId: quotation.jobId ?? undefined,
  }).catch(() => {});

  // Best-effort audit: the approval already committed above, so a failing audit
  // write must not 500 the customer (they'd retry an already-accepted quote).
  await writeSystemAuditEvent({
    orgId: org.id,
    entityType: "Quotation",
    entityId: quotation.id,
    action: "QUOTATION_APPROVED_PORTAL",
    summary: `${quotation.quoteNumber} approved by portal user ${portalUser.name}`,
  }).catch(() => {});

  if (jobId) revalidatePath(`/portal/repairs/${jobId}`);
  if (quotation.jobId && quotation.jobId !== jobId) revalidatePath(`/portal/repairs/${quotation.jobId}`);
}

/** Portal user posts a message/note on one of their repairs (two-way with staff). */
export async function postRepairMessageAction(formData: FormData): Promise<void> {
  const { org, client, portalUser } = await requirePortalSession();
  if (!(await portalSectionOn(org.id, "repairs"))) redirect("/portal/dashboard");
  const jobId = String(formData.get("jobId") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!jobId || body.length === 0) return;

  // Isolation: the job must belong to this client + shop.
  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId: org.id, clientId: client.id },
    select: { id: true, jobNumber: true },
  });
  if (!job) return;

  // Flood guard: at most a few messages per minute per thread. Bots and
  // double-taps otherwise fill staff inboxes faster than anyone can read.
  const recentCount = await prisma.repairMessage.count({
    where: {
      orgId: org.id,
      jobId: job.id,
      clientId: client.id,
      createdAt: { gte: new Date(Date.now() - 60_000) },
    },
  }).catch(() => 0);
  if (recentCount >= 3) {
    backWithError(job.id, "You can send up to 3 messages a minute. Please wait a moment and send it again.");
  }

  await prisma.repairMessage.create({
    data: {
      orgId: org.id,
      jobId: job.id,
      clientId: client.id,
      authorType: "CUSTOMER",
      authorId: portalUser.id,
      authorName: portalUser.name,
      body: body.slice(0, 4000),
    },
  });

  await alertStaff(org.id, {
    type: "PORTAL_MESSAGE",
    title: "New message from a client",
    message: `${portalUser.name} left a message on ${job.jobNumber}.`,
    jobId: job.id,
  }).catch(() => {});

  revalidatePath(`/portal/repairs/${job.id}`);
}

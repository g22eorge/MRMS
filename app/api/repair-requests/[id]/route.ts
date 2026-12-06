import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { convertRepairRequest } from "@/lib/repair-requests/convert";
import { sendIntakeApprovalNotification, sendIntakeRejectionNotification } from "@/lib/notifications/whatsapp";
import { notifyClientJobCreated } from "@/lib/notifications";
import { checkJobLimit } from "@/lib/plan-limits";
import { assertOrgCanMutate } from "@/lib/org-write";
import { apiModuleDenied } from "@/lib/module-access";

const ALLOWED_STATUSES = ["APPROVED", "REJECTED", "CONVERTED_TO_JOB"] as const;
type AllowedStatus = (typeof ALLOWED_STATUSES)[number];

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { session, user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "JOBS");
  if (moduleDenied) return moduleDenied;
  if (!can.viewClientInfo(user)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }
  try {
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workspace is read-only.";
    return NextResponse.json({ error: message }, { status: 403 });
  }

  const { id } = await params;
  const body = await request.json();
  const { status } = body as { status: string };

  if (!ALLOWED_STATUSES.includes(status as AllowedStatus)) {
    return NextResponse.json(
      { error: `Invalid status. Must be one of: ${ALLOWED_STATUSES.join(", ")}` },
      { status: 400 }
    );
  }

  const req = await prisma.repairRequest.findFirst({ where: { id, orgId } });
  if (!req) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }

  /* ── Convert to Job ── */
  if (status === "CONVERTED_TO_JOB") {
    const limit = await checkJobLimit(orgId);
    if (!limit.allowed) {
      return NextResponse.json({ error: limit.reason }, { status: 402 });
    }

    const result = await convertRepairRequest({ orgId, requestId: id, actorUserId: session!.user.id, actor: user });
    if (result.status === "NOT_FOUND") return NextResponse.json({ error: "Request not found" }, { status: 404 });
    if (result.status === "NO_JOB_NUMBER") {
      return NextResponse.json({ error: "Could not allocate job number. Please retry." }, { status: 500 });
    }
    if (result.status === "ALREADY_CONVERTED") {
      return NextResponse.json(
        { error: "This request has already been converted to a job.", jobId: result.jobId },
        { status: 409 },
      );
    }

    // Send WhatsApp notification via the outbox (tracking link included — SPEC-001)
    notifyClientJobCreated({ orgId, jobId: result.jobId, jobNumber: result.jobNumber, phone: result.phone, customerName: result.customerName }).catch((err) =>
      console.error("[Intake] WhatsApp notification failed:", err)
    );

    return NextResponse.json({
      success: true,
      requestStatus: "CONVERTED_TO_JOB",
      jobId: result.jobId,
      jobNumber: result.jobNumber,
    });
  }

  /* ── Approve / Reject ── */
  await prisma.repairRequest.updateMany({
    where: { id, orgId },
    data: { requestStatus: status as AllowedStatus },
  });
  const updated = await prisma.repairRequest.findFirst({ where: { id, orgId } });
  if (!updated) {
    return NextResponse.json({ error: "Request not found" }, { status: 404 });
  }

  // Send WhatsApp notification (non-blocking)
  if (status === "APPROVED") {
    sendIntakeApprovalNotification(
      updated.phone,
      updated.customerName,
      updated.requestNumber,
      updated.preferredDropoffDate,
      orgId,
    ).catch((err) => console.error("[Intake] WhatsApp notification failed:", err));
  } else if (status === "REJECTED") {
    sendIntakeRejectionNotification(
      updated.phone,
      updated.customerName,
      updated.requestNumber,
      orgId,
    ).catch((err) => console.error("[Intake] WhatsApp notification failed:", err));
  }

  return NextResponse.json({ success: true, requestStatus: updated.requestStatus });
}

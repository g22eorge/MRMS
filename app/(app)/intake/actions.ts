"use server";

import { Prisma, RepairRequestStatus, Role, DeviceType, HandoverMethod } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { assertOrgCanMutate } from "@/lib/org-write";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { checkJobLimit } from "@/lib/plan-limits";
import { notifyJobCreated, notifyClientJobCreated } from "@/lib/notifications";
import { sendIntakeDecision } from "@/lib/notifications/client-messages";
import { jobHistoryWrite } from "@/lib/audit/record";
import { convertRepairRequest } from "@/lib/repair-requests/convert";
import { withLiveJobs } from "@/lib/repair-requests/linked-jobs";
import { deleteRepairRequest } from "@/lib/repair-requests/delete";
import { REQUEST_PHOTOS } from "@/lib/repair-requests/photos";
import { shownDeviceName } from "@/lib/jobs/device-name";

const listSchema = z.object({
  take: z.coerce.number().int().positive().max(500).optional(),
});

export async function listRepairRequestsAction(input?: { take?: number }) {
  const { user, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  if (!canOpenPage("/intake", user)) return { error: "Forbidden" } as const;

  const parsed = listSchema.safeParse(input ?? {});
  const take = parsed.success ? parsed.data.take ?? 200 : 200;

  const requests = await prisma.repairRequest.findMany({
    where: { orgId, ...branchWhere(user) },
    orderBy: { createdAt: "desc" },
    include: REQUEST_PHOTOS,
    take,
  });

  return { success: true as const, requests: await withLiveJobs(orgId, requests) };
}

export async function readRepairRequestAction(id: string) {
  const { user, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  if (!canOpenPage("/intake", user)) return { error: "Forbidden" } as const;

  const req = await prisma.repairRequest.findFirst({ where: { id, orgId, ...branchWhere(user) } });
  if (!req) return { error: "Not found" } as const;
  return { success: true as const, request: req };
}

const updateDetailsSchema = z.object({
  id: z.string().min(1),
  customerName: z.string().min(1).max(200).optional(),
  phone: z.string().min(5).max(32).optional(),
  email: z.string().email().optional().or(z.literal("")),
  deviceType: z.nativeEnum(DeviceType).optional(),
  brand: z.string().min(1).max(120).optional(),
  model: z.string().max(120).optional().or(z.literal("")),
  serialNumber: z.string().max(120).optional().or(z.literal("")),
  handoverMethod: z.nativeEnum(HandoverMethod).optional(),
  problemDescription: z.string().min(1).max(5000).optional(),
});

export async function updateRepairRequestDetailsAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  if (!can.manageIntake(user)) return { error: "Forbidden" } as const;
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  // FormData.get returns null when missing; Zod optional() expects undefined.
  const get = (key: string) => formData.get(key) ?? undefined;

  const payload = updateDetailsSchema.safeParse({
    id: get("id"),
    customerName: get("customerName"),
    phone: get("phone"),
    email: get("email"),
    deviceType: get("deviceType"),
    brand: get("brand"),
    model: get("model"),
    serialNumber: get("serialNumber"),
    handoverMethod: get("handoverMethod"),
    problemDescription: get("problemDescription"),
  });

  if (!payload.success) {
    return { error: payload.error.issues[0]?.message ?? "Invalid input" } as const;
  }

  const data: Prisma.RepairRequestUpdateInput = {};
  if (payload.data.customerName !== undefined) data.customerName = sanitizeText(payload.data.customerName);
  if (payload.data.phone !== undefined) data.phone = sanitizeText(payload.data.phone);
  if (payload.data.email !== undefined) data.email = sanitizeOptionalText(payload.data.email) || null;
  if (payload.data.deviceType !== undefined) data.deviceType = payload.data.deviceType;
  if (payload.data.brand !== undefined) data.brand = sanitizeText(payload.data.brand);
  if (payload.data.model !== undefined) data.model = sanitizeOptionalText(payload.data.model) || null;
  if (payload.data.serialNumber !== undefined) data.serialNumber = sanitizeOptionalText(payload.data.serialNumber) || null;
  if (payload.data.handoverMethod !== undefined) data.handoverMethod = payload.data.handoverMethod;
  if (payload.data.problemDescription !== undefined) data.problemDescription = sanitizeText(payload.data.problemDescription);

  const found = await prisma.repairRequest.findFirst({
    where: { id: payload.data.id, orgId, ...branchWhere(user) },
    select: { id: true },
  });

  if (!found) return { error: "Not found" } as const;

  const saved = await prisma.repairRequest.update({ where: { id: payload.data.id }, data, include: REQUEST_PHOTOS });
  const [updated] = await withLiveJobs(orgId, [saved]);

  // If the request was converted, keep the linked Job in sync for key intake fields.
  if (updated.requestStatus === "CONVERTED_TO_JOB" && updated.linkedJobId) {
    const jobData: Record<string, unknown> = {};
    if (payload.data.deviceType !== undefined) jobData.deviceType = payload.data.deviceType;
    if (payload.data.brand !== undefined) jobData.brand = sanitizeText(payload.data.brand);
    if (payload.data.model !== undefined) jobData.model = sanitizeText(payload.data.model);
    if (payload.data.serialNumber !== undefined) {
      jobData.serialOrImei = sanitizeOptionalText(payload.data.serialNumber) ?? null;
    }
    if (payload.data.problemDescription !== undefined) {
      jobData.issueDescription = sanitizeText(payload.data.problemDescription);
    }

    if (Object.keys(jobData).length > 0) {
      await prisma.$transaction([
        prisma.job.update({ where: { id: updated.linkedJobId, orgId }, data: jobData }),
        jobHistoryWrite(prisma, {
            jobId: updated.linkedJobId,
            userId: user.id,
            action: "JOB_SYNCED_FROM_REQUEST",
            detail: JSON.stringify({ requestId: updated.id, fields: Object.keys(jobData) }),
            orgId,
          }),
      ]);
      revalidatePath(`/jobs/${updated.linkedJobId}`);
      revalidatePath("/jobs");
    }
  }

  revalidatePath("/intake");
  return { success: true as const, request: updated };
}

const ALLOWED_STATUSES = ["PENDING_INTAKE", "PENDING_FRONT_DESK", "APPROVED", "REJECTED", "CONVERTED_TO_JOB"] as const;

const statusSchema = z.object({
  id: z.string().min(1),
  status: z.string().refine((s) => ALLOWED_STATUSES.includes(s as any), {
    message: "Invalid status",
  }),
});

export async function setRepairRequestStatusAction(input: { id: string; status: RepairRequestStatus }) {
  let session: Awaited<ReturnType<typeof requireOrgSession>>["session"];
  let user: Awaited<ReturnType<typeof requireOrgSession>>["user"];
  let orgId: string;
  let org: Awaited<ReturnType<typeof requireOrgSession>>["org"];
  try {
    ({ session, user, orgId, org } = await requireOrgSession());
  } catch {
    return { error: "Session expired. Please sign in again." } as const;
  }
  try {
    await assertModule(orgId, "JOBS");
  } catch (err) {
    return { error: err instanceof Error ? err.message : "This part of the app is switched off." } as const;
  }
  if (!can.manageIntake(user)) return { error: "Forbidden" } as const;
  try {
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Workspace is read-only." } as const;
  }

  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid status" } as const;

  try {
    const req = await prisma.repairRequest.findFirst({ where: { id: parsed.data.id, orgId, ...branchWhere(user) } });
    if (!req) return { error: "Request not found" } as const;

    // Convert to Job
    if (parsed.data.status === "CONVERTED_TO_JOB") {
      const limit = await checkJobLimit(orgId);
      if (!limit.allowed) return { error: limit.reason } as const;

      // The one converter (lib/repair-requests/convert.ts): two staff pressing
      // Convert at once make one job, and the client is matched the same way
      // as from the API.
      const result = await convertRepairRequest({ orgId, requestId: req.id, actorUserId: session.user.id, actor: user });
      if (result.status === "NOT_FOUND") return { error: "Request not found" } as const;
      if (result.status === "NO_JOB_NUMBER") return { error: "Could not allocate job number. Please retry." } as const;
      if (result.status === "ALREADY_CONVERTED") return { error: "This request has already been converted to a job." } as const;
      const job = { id: result.jobId, jobNumber: result.jobNumber };

      // Non-blocking WhatsApp (outbox-routed with tracking link — SPEC-001)
      notifyClientJobCreated({ orgId, jobId: job.id, jobNumber: job.jobNumber, phone: result.phone, customerName: result.customerName }).catch((err) =>
        console.error("[Intake] WhatsApp notification failed:", err),
      );
      notifyJobCreated({
        orgId,
        jobId: job.id,
        jobNumber: job.jobNumber,
        clientName: req.customerName,
        deviceLabel: shownDeviceName(req.brand, req.model) || "Device",
        actorName: user.name ?? user.email ?? "Staff",
      }).catch(() => {});

      revalidatePath("/intake");
      return {
        success: true as const,
        requestStatus: "CONVERTED_TO_JOB" as const,
        jobId: job.id,
        jobNumber: job.jobNumber,
      };
    }

    // Approve / Reject / Pending
    // Not one that became a job meanwhile: a screen left open still offers these.
    const [updated] = await prisma.repairRequest.updateManyAndReturn({
      where: { id: req.id, orgId, requestStatus: { not: "CONVERTED_TO_JOB" } },
      data: { requestStatus: parsed.data.status as RepairRequestStatus },
    });
    if (!updated) return { error: "This request has already been converted to a job." } as const;

    if (parsed.data.status === "APPROVED" || parsed.data.status === "REJECTED") {
      await sendIntakeDecision({
        orgId,
        repairRequestId: updated.id,
        phone: updated.phone,
        customerName: updated.customerName,
        requestNumber: updated.requestNumber,
        preferredDropoffDate: updated.preferredDropoffDate,
        decision: parsed.data.status,
      }).catch((err) => console.error("[Intake] client message failed:", err));
    }

    revalidatePath("/intake");
    return { success: true as const, requestStatus: updated.requestStatus };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      return { error: `Database error: ${err.message}` } as const;
    }
    return { error: err instanceof Error ? err.message : "Failed to update request status." } as const;
  }
}

const deleteSchema = z.object({
  id: z.string().min(1),
});

export async function deleteRepairRequestAction(formData: FormData) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  if (user.role !== Role.ADMIN) return { error: "Forbidden" } as const;
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const parsed = deleteSchema.safeParse({ id: formData.get("id") });
  if (!parsed.success) return { error: "Invalid request" } as const;

  if ((await deleteRepairRequest(orgId, parsed.data.id)) === "HAS_JOB") {
    return { error: "This request became a job. Delete the job first." } as const;
  }
  revalidatePath("/intake");
  return { success: true as const };
}

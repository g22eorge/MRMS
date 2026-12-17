"use server";

import { revalidatePath } from "next/cache";
import { VISIT_ROLES } from "@/lib/field/visit-roles";
import { redirect } from "next/navigation";
import { z } from "zod";
import { FieldVisitStatus, FieldVisitType } from "@prisma/client";

import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { notifyFieldVisitCompleted } from "@/lib/notifications";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { branchChoiceFor, branchForNewRecord, branchWhere } from "@/lib/branches/scope";

import { flash } from "@/lib/flash";
import { applyVisitCompletion } from "./visit-completion";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";
const scheduleVisitSchema = z.object({
  jobId: z.string().optional(),
  branchId: z.string().optional(),
  assignedToId: z.string().min(1),
  type: z.nativeEnum(FieldVisitType),
  scheduledAt: z.coerce.date(),
  address: z.string().min(1),
  contactName: z.string().optional(),
  contactPhone: z.string().optional(),
  notes: z.string().optional(),
});

export async function scheduleVisit(data: {
  jobId?: string;
  branchId?: string;
  assignedToId: string;
  type: FieldVisitType;
  scheduledAt: Date | string;
  address: string;
  contactName?: string;
  contactPhone?: string;
  notes?: string;
}) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "FIELD");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.manageFieldVisits(user)) {
    throw new Error("Unauthorized");
  }

  const parsed = scheduleVisitSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }
  // The same list the form offers: never an outside technician (AL3c).
  const assignee = await prisma.user.findFirst({ where: { id: parsed.data.assignedToId, orgId, ...CAN_BE_GIVEN_WORK, role: { in: [...VISIT_ROLES] } }, select: { id: true } });
  if (!assignee) throw new Error("Assigned user not found");
  let jobBranchId: string | null = null;
  if (parsed.data.jobId) {
    const job = await prisma.job.findFirst({ where: { id: parsed.data.jobId, orgId, ...branchWhere(user) }, select: { id: true, branchId: true } });
    if (!job) throw new Error("Job not found");
    jobBranchId = job.branchId;
  }
  // Someone limited to a branch books visits for their own (ADR-012).
  parsed.data.branchId = branchChoiceFor(user, parsed.data.branchId) ?? undefined;
  if (parsed.data.branchId) {
    const branch = await prisma.branch.findFirst({ where: { id: parsed.data.branchId, orgId }, select: { id: true } });
    if (!branch) throw new Error("Branch not found");
  }
  // The branch picked on the form wins; left empty, the visit takes its job's
  // branch, else that of whoever schedules it (ADR-012).
  const branchId = parsed.data.branchId || (await branchForNewRecord(prisma, orgId, user, jobBranchId));

  await prisma.fieldVisit.create({
    data: {
      orgId,
      jobId: parsed.data.jobId ?? null,
      branchId,
      assignedToId: parsed.data.assignedToId,
      scheduledById: user.id,
      type: parsed.data.type,
      status: "SCHEDULED",
      scheduledAt: parsed.data.scheduledAt,
      address: sanitizeText(parsed.data.address),
      contactName: sanitizeOptionalText(parsed.data.contactName),
      contactPhone: sanitizeOptionalText(parsed.data.contactPhone),
      notes: sanitizeOptionalText(parsed.data.notes),
    },
  });

  revalidatePath("/field");
  // Scheduled from a job: go back to it, where the visit now shows.
  if (parsed.data.jobId) {
    revalidatePath(`/jobs/${parsed.data.jobId}`);
    redirect(flash(`/jobs/${parsed.data.jobId}`, parsed.data.type === "COLLECTION" ? "Collection scheduled" : parsed.data.type === "DELIVERY" ? "Delivery scheduled" : "Visit scheduled"));
  }
  redirect(flash("/field", "Saved"));
}

const managerStatuses: FieldVisitStatus[] = ["CANCELLED", "EN_ROUTE"];
const fieldTechStatuses: FieldVisitStatus[] = ["EN_ROUTE", "ARRIVED", "COMPLETED", "FAILED"];

export async function updateVisitStatus(
  visitId: string,
  status: FieldVisitStatus,
  extra?: { outcomeNotes?: string; signoffName?: string },
) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "FIELD");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

  const isManager = can.manageFieldVisits(user);
  const isFieldTech = can.recordFieldSignoffs(user);

  if (!isManager && !isFieldTech) {
    throw new Error("Unauthorized");
  }

  if (managerStatuses.includes(status) && !isManager) {
    throw new Error("Unauthorized");
  }

  if (fieldTechStatuses.includes(status) && !isFieldTech && !isManager) {
    throw new Error("Unauthorized");
  }

  const visit = await prisma.fieldVisit.findFirst({ where: { id: visitId, orgId, ...branchWhere(user) } });
  if (!visit) {
    throw new Error("Visit not found");
  }

  if (!isManager && visit.assignedToId !== user.id) {
    throw new Error("Unauthorized");
  }

  const now = new Date();
  await prisma.fieldVisit.updateMany({
    where: { id: visitId, orgId },
    data: {
      status,
      startedAt: status === "EN_ROUTE" ? now : undefined,
      completedAt: status === "COMPLETED" || status === "FAILED" || status === "CANCELLED" ? now : undefined,
      outcomeNotes: extra?.outcomeNotes ? sanitizeText(extra.outcomeNotes) : undefined,
      signoffName: extra?.signoffName ? sanitizeText(extra.signoffName) : undefined,
      signoffAt: extra?.signoffName ? now : undefined,
    },
  });

  if (status === "COMPLETED" && visit.status !== "COMPLETED") {
    await applyVisitCompletion({
      orgId,
      userId: user.id,
      staffName: user.name ?? user.email ?? "Staff",
      visit,
      signoffName: extra?.signoffName ?? visit.signoffName,
    }).catch((error) => console.error("[field] visit completion side effects failed", error));
    if (visit.jobId) revalidatePath(`/jobs/${visit.jobId}`);
  }

  if (status === "COMPLETED") {
    notifyFieldVisitCompleted({
      orgId,
      clientName: visit.contactName ?? "Client",
      address: visit.address,
      techName: user.name ?? user.email ?? "Technician",
    }).catch(() => {});
  }

  revalidatePath("/field");
  revalidatePath(`/field/${visitId}`);
}

export async function recordSignoff(
  visitId: string,
  data: { signoffName: string; outcomeNotes?: string },
) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "FIELD");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  // Operations staff do collections and deliveries themselves; managing
  // visits lets them record the hand-over too (below, a non-manager may only
  // sign off a visit assigned to them).
  if (!can.recordFieldSignoffs(user) && !can.manageFieldVisits(user)) {
    throw new Error("Unauthorized");
  }

  const parsed = z
    .object({
      signoffName: z.string().min(1),
      outcomeNotes: z.string().optional(),
    })
    .safeParse(data);

  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }

  const visit = await prisma.fieldVisit.findFirst({ where: { id: visitId, orgId, ...branchWhere(user) } });
  if (!visit) {
    throw new Error("Visit not found");
  }

  const isManager = can.manageFieldVisits(user);
  if (!isManager && visit.assignedToId !== user.id) {
    throw new Error("Unauthorized");
  }

  const now = new Date();
  await prisma.fieldVisit.updateMany({
    where: { id: visitId, orgId },
    data: {
      status: "COMPLETED",
      completedAt: now,
      signoffName: sanitizeText(parsed.data.signoffName),
      signoffAt: now,
      outcomeNotes: sanitizeOptionalText(parsed.data.outcomeNotes),
    },
  });

  if (visit.status !== "COMPLETED") {
    await applyVisitCompletion({
      orgId,
      userId: user.id,
      staffName: user.name ?? user.email ?? "Staff",
      visit,
      signoffName: parsed.data.signoffName,
    }).catch((error) => console.error("[field] visit completion side effects failed", error));
    if (visit.jobId) revalidatePath(`/jobs/${visit.jobId}`);
  }

  revalidatePath("/field");
  revalidatePath(`/field/${visitId}`);
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { TargetEntityType, TargetMetric, TargetPeriod } from "@prisma/client";

import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchChoiceFor, branchLimit } from "@/lib/branches/scope";
import { assertOrgCanMutate } from "@/lib/org-write";
import { canChangeTarget, targetPeopleWhere } from "@/lib/targets/branch-scope";
import { saveTarget } from "@/lib/targets/save-target";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";

const setTargetSchema = z.object({
  entityType: z.nativeEnum(TargetEntityType),
  userId: z.string().optional(),
  departmentId: z.string().optional(),
  branchId: z.string().optional(),
  metric: z.nativeEnum(TargetMetric),
  period: z.nativeEnum(TargetPeriod),
  periodLabel: z.string().min(1),
  targetValue: z.coerce.number().positive(),
  notes: z.string().optional(),
});

export async function setTarget(data: {
  entityType: TargetEntityType;
  userId?: string;
  departmentId?: string;
  branchId?: string;
  metric: TargetMetric;
  period: TargetPeriod;
  periodLabel: string;
  targetValue: number;
  notes?: string;
}) {
  const { user, orgId, org } = await requireOrgSession();
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.setTargets(user)) {
    throw new Error("Unauthorized");
  }

  const parsed = setTargetSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }

  const d = parsed.data;
  // Someone limited to a branch sets a branch target for their own branch
  // only (ADR-012); any other branch sent by the form is refused.
  const limit = branchLimit(user);
  if (limit && d.branchId && d.branchId !== limit) throw new Error("Branch not found");
  const chosenBranchId = d.entityType === "BRANCH" ? branchChoiceFor(user, d.branchId) : d.branchId ?? null;

  if (d.entityType === "USER") {
    if (!d.userId) throw new Error("User is required");
    // Someone limited to a branch sets targets for their branch's people only (ADR-012).
    const targetUser = await prisma.user.findFirst({ where: { id: d.userId, orgId, ...targetPeopleWhere(user), ...CAN_BE_GIVEN_WORK }, select: { id: true } });
    if (!targetUser) throw new Error("User not found");
  } else if (d.entityType === "DEPARTMENT") {
    if (!d.departmentId) throw new Error("Department is required");
    const department = await prisma.department.findFirst({ where: { id: d.departmentId, orgId }, select: { id: true } });
    if (!department) throw new Error("Department not found");
  } else if (d.entityType === "BRANCH") {
    if (!chosenBranchId) throw new Error("Branch is required");
    const branch = await prisma.branch.findFirst({ where: { id: chosenBranchId, orgId }, select: { id: true } });
    if (!branch) throw new Error("Branch not found");
  }

  await saveTarget({
    orgId,
    entityType: d.entityType,
    userId: d.userId ?? null,
    departmentId: d.departmentId ?? null,
    branchId: chosenBranchId,
    metric: d.metric,
    period: d.period,
    periodLabel: d.periodLabel,
    targetValue: d.targetValue,
    notes: d.notes ?? null,
    setById: user.id,
  });

  revalidatePath("/targets");
}

export async function updateTargetActual(targetId: string, actualValue: number) {
  const { user, orgId, org } = await requireOrgSession();
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.setTargets(user)) {
    throw new Error("Unauthorized");
  }

  if (typeof actualValue !== "number" || !Number.isFinite(actualValue) || actualValue < 0) {
    throw new Error("Invalid actual value");
  }
  // A target of another branch's person is not this person's to change (ADR-012).
  if (!(await canChangeTarget(orgId, user, targetId))) throw new Error("Target not found");

  await prisma.salesTarget.updateMany({
    where: { id: targetId, orgId },
    data: { actualValue },
  });

  revalidatePath("/targets");
}

export async function deleteTarget(targetId: string) {
  const { user, orgId, org } = await requireOrgSession();
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.setTargets(user)) {
    throw new Error("Unauthorized");
  }
  if (!(await canChangeTarget(orgId, user, targetId))) throw new Error("Target not found");

  await prisma.salesTarget.deleteMany({ where: { id: targetId, orgId } });

  revalidatePath("/targets");
}

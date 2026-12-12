"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { TargetPeriod } from "@prisma/client";

import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchChoiceFor, branchLimit } from "@/lib/branches/scope";
import { assertOrgCanMutate } from "@/lib/org-write";
import { canChangeTarget, targetPeopleWhere } from "@/lib/targets/branch-scope";
import { saveTarget } from "@/lib/targets/save-target";
import { OFFERED_TARGET_METRICS, OFFERED_TARGET_OWNERS, type OfferedTargetMetric, type OfferedTargetOwner } from "@/lib/targets/target-math";
import { CAN_BE_GIVEN_WORK } from "@/lib/users/person-choices";

const setTargetSchema = z.object({
  // Only what the form offers: measures worked out from the records, for a
  // person or a branch (lib/targets/target-math.ts).
  entityType: z.enum(OFFERED_TARGET_OWNERS, { message: "Choose a person or a branch." }),
  userId: z.string().optional(),
  branchId: z.string().optional(),
  metric: z.enum(OFFERED_TARGET_METRICS, { message: "That measure cannot be set as a target." }),
  period: z.nativeEnum(TargetPeriod),
  periodLabel: z.string().min(1),
  targetValue: z.coerce.number().positive(),
  notes: z.string().optional(),
});

export async function setTarget(data: {
  entityType: OfferedTargetOwner;
  userId?: string;
  branchId?: string;
  metric: OfferedTargetMetric;
  period: TargetPeriod;
  periodLabel: string;
  targetValue: number;
  notes?: string;
}) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "TARGETS");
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
  } else {
    if (!chosenBranchId) throw new Error("Branch is required");
    const branch = await prisma.branch.findFirst({ where: { id: chosenBranchId, orgId }, select: { id: true } });
    if (!branch) throw new Error("Branch not found");
  }

  await saveTarget({
    orgId,
    entityType: d.entityType,
    userId: d.userId ?? null,
    departmentId: null,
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

export async function deleteTarget(targetId: string) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "TARGETS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.setTargets(user)) {
    throw new Error("Unauthorized");
  }
  if (!(await canChangeTarget(orgId, user, targetId))) throw new Error("Target not found");

  await prisma.salesTarget.deleteMany({ where: { id: targetId, orgId } });

  revalidatePath("/targets");
}

const changeTargetSchema = z.object({
  targetValue: z.coerce.number().positive({ message: "Enter a target above zero." }),
  notes: z.string().max(1000).optional(),
});

/**
 * Change the figure to reach, and the notes, of a target already set. Who it
 * is for, what it measures and its period are what make it that target; a
 * different one of those is a new target, set with Set target.
 */
export async function changeTarget(targetId: string, data: { targetValue: number; notes?: string }) {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "TARGETS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!can.setTargets(user)) {
    throw new Error("Unauthorized");
  }
  if (!(await canChangeTarget(orgId, user, targetId))) throw new Error("Target not found");

  const parsed = changeTargetSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid input");
  }

  await prisma.salesTarget.updateMany({
    where: { id: targetId, orgId },
    data: { targetValue: parsed.data.targetValue, notes: parsed.data.notes?.trim() || null, setById: user.id },
  });

  revalidatePath("/targets");
}

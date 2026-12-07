import type { Prisma } from "@prisma/client";

import { branchLimit } from "@/lib/branches/scope";
import { prisma, type Db } from "@/lib/prisma";

/**
 * Which targets a signed-in person may see and change on the Targets page
 * (ADR-012, owner's decision of 2026-12-07).
 *
 * Someone limited to a branch sees their own branch only, plus the
 * whole-business targets: targets of people on their branch (`User.branchId`),
 * their branch's own branch target, and targets tied to neither a person nor
 * a branch (whole business, departments). Another branch's people's and
 * branch targets are hidden, and refused by the actions. Administrators and
 * staff with no branch see every target.
 */
type BranchUser = { role: string; branchId?: string | null };

/** Spread beside `orgId` in a `salesTarget` query: `{}` for someone who sees every branch. */
export function targetBranchWhere(user: BranchUser): Prisma.SalesTargetWhereInput {
  const limit = branchLimit(user);
  if (!limit) return {};
  return {
    OR: [
      { userId: null, branchId: null },
      { userId: null, branchId: limit },
      { user: { branchId: limit } },
    ],
  };
}

/** Spread beside `orgId` in a `user` query for the people a target may be set for. */
export function targetPeopleWhere(user: BranchUser): { branchId?: string } {
  const limit = branchLimit(user);
  return limit ? { branchId: limit } : {};
}

/** May this person change or delete this target? False for one of another business, too. */
export async function canChangeTarget(orgId: string, user: BranchUser, targetId: string, db: Db = prisma): Promise<boolean> {
  const found = await db.salesTarget.findFirst({
    where: { id: targetId, orgId, ...targetBranchWhere(user) },
    select: { id: true },
  });
  return Boolean(found);
}

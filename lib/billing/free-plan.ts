import { sendShopNotice } from "@/lib/notifications/shop-notices";
import type { OrgModule } from "@prisma/client";

import { recordAudit } from "@/lib/audit/record";
import { transitionSubscription } from "@/lib/billing/subscription";
import { ALL_MODULES, MODULE_MIN_PLAN } from "@/lib/module-catalog";
import { prisma } from "@/lib/prisma";

/** Every module the free plan covers. */
export const FREE_MODULES = ALL_MODULES.filter((m) => MODULE_MIN_PLAN[m] === "STARTER");

/**
 * The modules a business has after moving to the free plan, and those that go.
 *
 * `granted` is what it has now; none at all means every module (see
 * loadOrgModuleList), so the result is never empty: a shop that had only the
 * till gets what the free plan covers instead of everything.
 */
export function modulesOnFree(granted: OrgModule[]) {
  const had = granted.length === 0 ? ALL_MODULES : granted;
  const kept = had.filter((m) => FREE_MODULES.includes(m));
  return { keep: kept.length > 0 ? kept : FREE_MODULES, lose: had.filter((m) => !FREE_MODULES.includes(m)) };
}

/**
 * The only way onto the free plan: an administrator's choice when a trial or
 * paid time is over, or the platform setting the plan by hand (`byPlatform`),
 * which may also cut paid time short. The paid modules are switched off in the same
 * transaction, or the business would keep them free for ever. No record is
 * deleted: switching a module on again after paying brings its pages back.
 */
export async function moveToFreePlan(orgId: string, actorUserId: string | null, options: { now?: Date; byPlatform?: boolean } = {}) {
  const now = options.now ?? new Date();
  const result = await prisma.$transaction(async (tx) => {
    const moved = await transitionSubscription(orgId, options.byPlatform ? { type: "PLAN_SET", plan: "STARTER" } : { type: "MOVED_TO_FREE" }, { actorUserId, now, tx });
    if (moved.status !== "APPLIED") return moved;

    const before = (await tx.orgModuleGrant.findMany({ where: { orgId }, select: { module: true } })).map((g) => g.module);
    const { keep, lose } = modulesOnFree(before);
    await tx.orgModuleGrant.deleteMany({ where: { orgId, module: { notIn: keep } } });
    await tx.orgModuleGrant.createMany({ data: keep.map((module) => ({ orgId, module })), skipDuplicates: true });
    if (lose.length > 0) {
      await recordAudit({
        orgId, actorUserId, entityType: "Organization", entityId: orgId,
        action: "MODULES_SWITCHED_OFF",
        summary: `Switched off by the move to the free plan: ${lose.join(", ")}`,
        before, after: keep,
      }, tx);
    }
    return moved;
  });
  // After the move is saved, so a move that failed tells nobody.
  if (result.status === "APPLIED") void sendShopNotice(orgId, "FREE_PLAN");
  return result;
}

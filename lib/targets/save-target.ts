import type { TargetEntityType, TargetMetric, TargetPeriod } from "@prisma/client";

import { prisma, type Db } from "@/lib/prisma";

/**
 * Saving a target from the Targets page.
 *
 * A business, person, team or branch holds one target per kind of period
 * (monthly, quarterly, yearly), period ("2026-12") and measure. Saving the
 * same one again changes its value; any other combination is a new target, so
 * a person can hold November and December, and revenue and jobs in one month.
 * The database enforces the same rule (SalesTarget_owner_metric_period_key).
 */
export type TargetToSave = {
  orgId: string;
  entityType: TargetEntityType;
  userId?: string | null;
  departmentId?: string | null;
  branchId?: string | null;
  metric: TargetMetric;
  period: TargetPeriod;
  periodLabel: string;
  targetValue: number;
  notes?: string | null;
  setById: string | null;
};

function isUniqueViolation(error: unknown) {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: string }).code === "P2002");
}

export async function saveTarget(input: TargetToSave, db: Db = prisma): Promise<{ id: string; created: boolean }> {
  // Exactly the columns of the unique rule, with "no owner" as null.
  const key = {
    orgId: input.orgId,
    entityType: input.entityType,
    userId: input.userId ?? null,
    departmentId: input.departmentId ?? null,
    branchId: input.branchId ?? null,
    metric: input.metric,
    period: input.period,
    periodLabel: input.periodLabel,
  };
  const change = { targetValue: input.targetValue, notes: input.notes ?? null, setById: input.setById };

  const update = async () => {
    const existing = await db.salesTarget.findFirst({ where: key, select: { id: true } });
    if (!existing) return null;
    await db.salesTarget.updateMany({ where: { id: existing.id, orgId: input.orgId }, data: change });
    return { id: existing.id, created: false };
  };

  const updated = await update();
  if (updated) return updated;
  try {
    const created = await db.salesTarget.create({ data: { ...key, ...change }, select: { id: true } });
    return { id: created.id, created: true };
  } catch (error) {
    // Two saves of the same target at once: the other one made the row.
    if (!isUniqueViolation(error)) throw error;
    const raced = await update();
    if (raced) return raced;
    throw error;
  }
}

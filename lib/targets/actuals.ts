import { loadLeadProgressByPerson } from "@/lib/leads/person-progress";
import { prisma } from "@/lib/prisma";
import { loadRevenueByPerson, targetPeriodRange } from "@/lib/targets/person-revenue";

/**
 * What a target has reached, worked out from the records rather than typed
 * in. Revenue comes from lib/targets/person-revenue.ts; leads won from
 * lib/leads/person-progress.ts. Any other measure shows the figure stored on
 * the target.
 *
 * A person's target counts their own records; a branch's, that branch's
 * records; a department's, its people's; one with none of these, the whole
 * business.
 */

export type TargetForActual = {
  metric: string;
  entityType: string;
  userId: string | null;
  branchId: string | null;
  departmentId: string | null;
  actualValue: number;
};

export const COUNTED_METRICS = new Set(["REVENUE", "LEADS_CONVERTED"]);

export async function loadTargetActuals(params: {
  orgId: string;
  baseCurrency: string;
  zone: string;
  /** The period: "2026-11", "2026-Q4" or "2026". */
  label: string;
  targets: TargetForActual[];
}): Promise<(target: TargetForActual) => number> {
  const { orgId, baseCurrency, label, targets } = params;
  const counted = targets.filter((t) => COUNTED_METRICS.has(t.metric));
  const range = counted.length ? targetPeriodRange(label, params.zone) : null;
  if (!range) return (t) => t.actualValue;

  const wants = (metric: string) => counted.some((t) => t.metric === metric);
  const branchesFor = (metric: string) =>
    [...new Set(counted.flatMap((t) => (t.metric === metric && t.entityType === "BRANCH" && t.branchId ? [t.branchId] : [])))];
  const departmentIds = [...new Set(counted.flatMap((t) => (t.entityType === "DEPARTMENT" && t.departmentId ? [t.departmentId] : [])))];

  const [revenue, leads, revenueByBranch, leadsByBranch, departmentPeople] = await Promise.all([
    wants("REVENUE") ? loadRevenueByPerson({ orgId, baseCurrency, range }) : null,
    wants("LEADS_CONVERTED") ? loadLeadProgressByPerson({ orgId, range }) : null,
    Promise.all(
      branchesFor("REVENUE").map(async (id) => [id, (await loadRevenueByPerson({ orgId, baseCurrency, range, branchId: id })).total] as const),
    ).then((rows) => new Map(rows)),
    Promise.all(
      branchesFor("LEADS_CONVERTED").map(async (id) => [id, (await loadLeadProgressByPerson({ orgId, range, branchId: id })).wonTotal] as const),
    ).then((rows) => new Map(rows)),
    departmentIds.length
      ? prisma.user.findMany({ where: { orgId, departmentId: { in: departmentIds } }, select: { id: true, departmentId: true } })
      : Promise.resolve([] as { id: string; departmentId: string | null }[]),
  ]);

  const personFigure = (metric: string, userId: string): number =>
    metric === "REVENUE" ? revenue?.people.get(userId)?.total ?? 0 : leads?.people.get(userId)?.won ?? 0;

  return (t) => {
    if (!COUNTED_METRICS.has(t.metric)) return t.actualValue;
    if (t.entityType === "BRANCH") {
      const byBranch = t.metric === "REVENUE" ? revenueByBranch : leadsByBranch;
      return t.branchId ? byBranch.get(t.branchId) ?? 0 : 0;
    }
    if (t.entityType === "DEPARTMENT") {
      return departmentPeople
        .filter((u) => u.departmentId === t.departmentId)
        .reduce((sum, u) => sum + personFigure(t.metric, u.id), 0);
    }
    if (t.userId) return personFigure(t.metric, t.userId);
    return t.metric === "REVENUE" ? revenue?.total ?? 0 : leads?.wonTotal ?? 0;
  };
}

import { loadLeadProgressByPerson } from "@/lib/leads/person-progress";
import { prisma } from "@/lib/prisma";
import { COUNT_METRICS, isCountMetric, loadCountByPerson } from "@/lib/targets/counts";
import { loadRevenueByPerson, targetPeriodRange } from "@/lib/targets/person-revenue";

/**
 * What a target has reached, worked out from the records rather than typed
 * in. Revenue comes from lib/targets/person-revenue.ts, leads won from
 * lib/leads/person-progress.ts, and the counted measures (jobs finished,
 * quotations sent, POS sales, number of sales) from lib/targets/counts.ts.
 * A measure that is not calculated (customer rating and hours to reply, no
 * longer offered: owner 2026-12-07) shows the figure stored on the target.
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

export const COUNTED_METRICS = new Set<string>(["REVENUE", "LEADS_CONVERTED", ...COUNT_METRICS]);

/** One measure for a period: each person's figure and the total. */
type Figures = { people: Map<string, number>; total: number };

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

  const load = async (metric: string, branchId?: string): Promise<Figures> => {
    if (metric === "REVENUE") {
      const r = await loadRevenueByPerson({ orgId, baseCurrency, range, branchId });
      return { people: new Map([...r.people].map(([id, p]) => [id, p.total])), total: r.total };
    }
    if (metric === "LEADS_CONVERTED") {
      const l = await loadLeadProgressByPerson({ orgId, range, branchId });
      return { people: new Map([...l.people].map(([id, p]) => [id, p.won])), total: l.wonTotal };
    }
    if (isCountMetric(metric)) return loadCountByPerson({ orgId, metric, range, branchId });
    return { people: new Map(), total: 0 };
  };

  // Each measure once for the business, and once per branch that has a target.
  const key = (metric: string, branchId?: string | null) => `${metric}|${branchId ?? ""}`;
  const wanted = new Map<string, [string, string | undefined]>();
  for (const t of counted) {
    const branchId = t.entityType === "BRANCH" ? t.branchId ?? undefined : undefined;
    if (t.entityType === "BRANCH" && !branchId) continue;
    wanted.set(key(t.metric, branchId), [t.metric, branchId]);
  }
  const departmentIds = [...new Set(counted.flatMap((t) => (t.entityType === "DEPARTMENT" && t.departmentId ? [t.departmentId] : [])))];

  const [figures, departmentPeople] = await Promise.all([
    Promise.all([...wanted].map(async ([k, [metric, branchId]]) => [k, await load(metric, branchId)] as const)).then((rows) => new Map(rows)),
    departmentIds.length
      ? prisma.user.findMany({ where: { orgId, departmentId: { in: departmentIds } }, select: { id: true, departmentId: true } })
      : Promise.resolve([] as { id: string; departmentId: string | null }[]),
  ]);

  return (t) => {
    if (!COUNTED_METRICS.has(t.metric)) return t.actualValue;
    if (t.entityType === "BRANCH") return t.branchId ? figures.get(key(t.metric, t.branchId))?.total ?? 0 : 0;
    const all = figures.get(key(t.metric));
    if (t.entityType === "DEPARTMENT") {
      return departmentPeople
        .filter((u) => u.departmentId === t.departmentId)
        .reduce((sum, u) => sum + (all?.people.get(u.id) ?? 0), 0);
    }
    if (t.userId) return all?.people.get(t.userId) ?? 0;
    return all?.total ?? 0;
  };
}

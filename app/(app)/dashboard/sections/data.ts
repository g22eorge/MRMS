import { COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { getClientBill, resolveTechCost } from "@/lib/billing";
import { getAppCurrency, normalizeCurrency } from "@/lib/currency";
import { loadMoneyReceivedSeries } from "@/lib/finance/staff-revenue";
import { formatEATMonthLabel, eatDateKey } from "@/lib/date-eat";
import { calendarDateIn, monthLabel, monthSequence, recentMonths } from "@/lib/date-ranges";
import { loadCostOfGoodsEvents } from "@/lib/finance/period-figures";
import { prisma } from "@/lib/prisma";

/** The branch condition (ADR-012): `{ branchId }` or `{}`, spread beside orgId. */
export type BranchScope = { branchId?: string };

/** Shared dashboard period/trend helpers — extracted from page.tsx unchanged. */

/**
 * The org's own base currency. APP_CURRENCY is a deployment default and is
 * wrong for an org on another currency.
 */
export async function loadOrgBaseCurrency(orgId: string | null | undefined): Promise<string> {
  if (!orgId) return getAppCurrency();
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
  return normalizeCurrency(org?.baseCurrency, getAppCurrency());
}

export type PeriodFilters = {
  month?: string;
  year?: string;
  period?: string;
  /** The branch someone who sees every branch picked (checked on the server). */
  branch?: string;
};

export type TrendMonth = { key: string; start: Date; end: Date };

export function parseMonth(monthParam?: string, zone?: string) {
  const thisMonth = () => {
    const { year, month } = calendarDateIn(new Date(), zone);
    return { year, month };
  };
  if (!monthParam) return thisMonth();
  const [y, m] = monthParam.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return thisMonth();
  return { year: y, month: m };
}

export function asDateInputValue(date: Date) {
  return eatDateKey(date);
}

function monthCountInclusive(startYear: number, startMonth: number, endYear: number, endMonth: number) {
  const startIndex = startYear * 12 + (startMonth - 1);
  const endIndex = endYear * 12 + (endMonth - 1);
  return Math.max(1, endIndex - startIndex + 1);
}

export function trendMonthsSinceStartOfYear(end: Date, zone?: string) {
  const { year: endYear, month: endMonth } = calendarDateIn(end, zone);
  const count = monthCountInclusive(endYear, 1, endYear, endMonth);
  return monthSequence(endYear, endMonth, count, zone);
}

export function trendMonthsForYear(year: number, endMonth: number, zone?: string) {
  const safeMonth = Math.min(12, Math.max(1, endMonth));
  const count = monthCountInclusive(year, 1, year, safeMonth);
  return monthSequence(year, safeMonth, count, zone);
}

/**
 * Repair value by month: the bills of repairs finished in each month, and
 * that less the technician cost. Not money received: shown as "Repair value"
 * (Ops, Tech Manager), never as revenue.
 */
export async function loadRepairRevenueTrend(trendMonths: TrendMonth[], orgId?: string | null, branch: BranchScope = {}) {
  // Fail closed like the sales path below: without an org this would sum
  // every tenant's completed jobs.
  if (!orgId) return trendMonths.map((m) => ({ key: m.key, revenue: 0, margin: 0 }));
  // Single query — externalTechFee (admin override) and externalTechBill both selected directly,
  // eliminating the second getJobPayoutsByIds round-trip
  const completed = await prisma.job.findMany({
    where: {
      orgId,
      ...branch,
      status: { in: [...COMPLETED_JOB_STATUSES] },
      completedAt: { gte: trendMonths[0].start, lte: trendMonths[trendMonths.length - 1].end },
    },
    select: { id: true, clientBill: true, externalTechFee: true, externalTechBill: true, completedAt: true },
  });

  return trendMonths.map((m) => {
    const monthJobs = completed.filter((j) => j.completedAt && j.completedAt >= m.start && j.completedAt <= m.end);
    const revenue = monthJobs.reduce((sum, j) => sum + (getClientBill(j) ?? 0), 0);
    const cost = monthJobs.reduce((sum, j) => sum + resolveTechCost(j.externalTechFee, j.externalTechBill), 0);
    return { key: m.key, revenue, margin: revenue - cost };
  });
}

/**
 * Revenue by month: money received, less refunds (owner 2026-12-08, one rule
 * for every "Revenue" figure; lib/finance/staff-revenue.ts). Repairs count in
 * the month they were paid, not the month they finished.
 *
 * Margin is that money less the technician cost of repairs finished in the
 * month and the cost of goods sold in it (ADR-009).
 */
export async function loadTotalRevenueTrend(trendMonths: TrendMonth[], orgId?: string | null, currency = getAppCurrency(), branch: BranchScope = {}) {
  if (!orgId || trendMonths.length === 0) return trendMonths.map((m) => ({ key: m.key, revenue: 0, margin: 0 }));
  const range = { start: trendMonths[0].start, end: trendMonths[trendMonths.length - 1].end };
  const monthOf = (at: Date) => trendMonths.find((m) => at >= m.start && at <= m.end)?.key ?? null;

  const [money, finished, costEvents] = await Promise.all([
    loadMoneyReceivedSeries({ orgId, baseCurrency: currency, range, branchId: branch.branchId, bucketOf: monthOf }),
    prisma.job.findMany({
      where: { orgId, ...branch, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: range.start, lte: range.end } },
      select: { externalTechFee: true, externalTechBill: true, completedAt: true },
    }),
    loadCostOfGoodsEvents(orgId, range, { salesOnly: true, branchId: branch.branchId }),
  ]);

  return trendMonths.map((m) => {
    const revenue = money.get(m.key)?.total ?? 0;
    let cost = 0;
    for (const j of finished) if (j.completedAt && monthOf(j.completedAt) === m.key) cost += resolveTechCost(j.externalTechFee, j.externalTechBill);
    for (const e of costEvents) if (monthOf(e.at) === m.key) cost += e.cost;
    return { key: m.key, revenue, margin: revenue - cost };
  });
}

export function monthOptions(count: number, zone?: string) {
  return recentMonths(count, zone).map(({ year, month }) => ({
    value: monthLabel(year, month),
    label: formatEATMonthLabel(year, month),
  }));
}

export function yearOptions(count: number, zone?: string) {
  const thisYear = calendarDateIn(new Date(), zone).year;
  return Array.from({ length: count }, (_, index) => {
    const year = thisYear - index;
    return { value: String(year), label: `${year}, full year` };
  });
}

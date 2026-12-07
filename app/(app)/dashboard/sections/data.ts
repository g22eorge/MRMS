import { COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { getClientBill, resolveTechCost } from "@/lib/billing";
import { CASH_IN_PAYMENT } from "@/lib/finance/payment-kinds";
import { getAppCurrency, normalizeCurrency, toBaseAmount } from "@/lib/currency";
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

/** Repair revenue only — job clientBill on COMPLETED jobs (used by TECH_MANAGER) */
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

/** Sales revenue only — single wide-range fetch, bucketed in memory (2 queries total, not N×2) */
export async function loadSalesRevenueTrend(trendMonths: TrendMonth[], orgId?: string | null, currency = getAppCurrency(), branch: BranchScope = {}) {
  if (!orgId || trendMonths.length === 0) return trendMonths.map((m) => ({ key: m.key, revenue: 0, margin: 0 }));
  const rangeStart = trendMonths[0].start;
  const rangeEnd   = trendMonths[trendMonths.length - 1].end;

  const [payments, costEvents] = await Promise.all([
    prisma.payment.findMany({
      where: { orgId, ...branch, ...CASH_IN_PAYMENT, receivedAt: { gte: rangeStart, lte: rangeEnd } },
      select: { amount: true, currency: true, exchangeRateToBase: true, saleId: true, receivedAt: true, invoice: { select: { invoiceType: true } } },
    }),
    // Cost of goods by the same rule as the profit figure (ADR-009), for the
    // sales channel, bucketed by month below, for the same branch.
    loadCostOfGoodsEvents(orgId, { start: rangeStart, end: rangeEnd }, { salesOnly: true, branchId: branch.branchId }),
  ]);

  return trendMonths.map((m) => {
    let revenue = 0;
    for (const p of payments) {
      if (!p.receivedAt || p.receivedAt < m.start || p.receivedAt > m.end) continue;
      const amt = toBaseAmount({ amount: p.amount, currency: p.currency, baseCurrency: currency, exchangeRateToBase: p.exchangeRateToBase });
      // sales channel = POS sales or non-repair invoices
      if (p.saleId || (p.invoice && p.invoice.invoiceType !== "REPAIR")) revenue += amt;
    }
    let cogs = 0;
    for (const event of costEvents) {
      if (event.at >= m.start && event.at <= m.end) cogs += event.cost;
    }
    return { key: m.key, revenue, margin: revenue - cogs };
  });
}

/** Total revenue — repairs + POS + invoices combined (used by ADMIN) */
export async function loadTotalRevenueTrend(trendMonths: TrendMonth[], orgId?: string | null, currency = getAppCurrency(), branch: BranchScope = {}) {
  const [repairTrend, salesTrend] = await Promise.all([
    loadRepairRevenueTrend(trendMonths, orgId, branch),
    loadSalesRevenueTrend(trendMonths, orgId, currency, branch),
  ]);

  return trendMonths.map((m, i) => ({
    key: m.key,
    revenue: (repairTrend[i]?.revenue ?? 0) + (salesTrend[i]?.revenue ?? 0),
    margin:  (repairTrend[i]?.margin  ?? 0) + (salesTrend[i]?.margin  ?? 0),
  }));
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

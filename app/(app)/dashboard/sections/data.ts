import { getClientBill, resolveTechCost } from "@/lib/billing";
import { INCOMING_PAYMENT } from "@/lib/finance/payment-kinds";
import { getAppCurrency, normalizeCurrency, toBaseAmount } from "@/lib/currency";
import { formatEATMonthLabel, eatDateKey } from "@/lib/date-eat";
import { monthLabel, monthSequence } from "@/lib/date-ranges";
import { prisma } from "@/lib/prisma";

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
};

export type TrendMonth = { key: string; start: Date; end: Date };

export function parseMonth(monthParam?: string) {
  if (!monthParam) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }
  const [y, m] = monthParam.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }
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

export function trendMonthsSinceStartOfYear(end: Date) {
  const endYear = end.getFullYear();
  const endMonth = end.getMonth() + 1;
  const count = monthCountInclusive(endYear, 1, endYear, endMonth);
  return monthSequence(endYear, endMonth, count);
}

export function trendMonthsForYear(year: number, endMonth: number) {
  const safeMonth = Math.min(12, Math.max(1, endMonth));
  const count = monthCountInclusive(year, 1, year, safeMonth);
  return monthSequence(year, safeMonth, count);
}

/** Repair revenue only — job clientBill on COMPLETED jobs (used by TECH_MANAGER) */
export async function loadRepairRevenueTrend(trendMonths: TrendMonth[], orgId?: string | null) {
  // Fail closed like the sales path below: without an org this would sum
  // every tenant's completed jobs.
  if (!orgId) return trendMonths.map((m) => ({ key: m.key, revenue: 0, margin: 0 }));
  // Single query — externalTechFee (admin override) and externalTechBill both selected directly,
  // eliminating the second getJobPayoutsByIds round-trip
  const completed = await prisma.job.findMany({
    where: {
      orgId,
      status: "COMPLETED",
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
export async function loadSalesRevenueTrend(trendMonths: TrendMonth[], orgId?: string | null, currency = getAppCurrency()) {
  if (!orgId || trendMonths.length === 0) return trendMonths.map((m) => ({ key: m.key, revenue: 0, margin: 0 }));
  const rangeStart = trendMonths[0].start;
  const rangeEnd   = trendMonths[trendMonths.length - 1].end;

  const [payments, saleItems, invoiceLines] = await Promise.all([
    prisma.payment.findMany({
      where: { orgId, ...INCOMING_PAYMENT, receivedAt: { gte: rangeStart, lte: rangeEnd } },
      select: { amount: true, currency: true, exchangeRateToBase: true, saleId: true, receivedAt: true, invoice: { select: { invoiceType: true } } },
    }),
    // COGS inputs, bucketed by paidAt below (matches the operational report basis)
    prisma.saleItem
      .findMany({
        // Returned sales leave PAID, which used to drop their cost while the
        // revenue stayed — see loadCogsForRange in reports/page.tsx.
        where: { partId: { not: null }, sale: { orgId, status: { in: ["PAID", "PARTIALLY_RETURNED", "RETURNED"] }, paidAt: { gte: rangeStart, lte: rangeEnd } } },
        select: { quantity: true, saleUomFactor: true, costAtSale: true, part: { select: { unitCost: true, saleUomFactor: true } }, sale: { select: { paidAt: true } } },
      })
      .catch(() => [] as Array<{ quantity: number; saleUomFactor: number | null; costAtSale: number | null; part: { unitCost: number | null; saleUomFactor: number | null } | null; sale: { paidAt: Date | null } | null }>),
    prisma.invoiceLine
      .findMany({
        where: { orgId, sourceType: "Part", sourceId: { not: null }, invoice: { status: "PAID", paidAt: { gte: rangeStart, lte: rangeEnd }, invoiceType: { not: "REPAIR" } } },
        select: { quantity: true, saleUomFactor: true, costAtSale: true, sourceId: true, invoice: { select: { paidAt: true } } },
      })
      .catch(() => [] as Array<{ quantity: number; saleUomFactor: number | null; costAtSale: number | null; sourceId: string | null; invoice: { paidAt: Date | null } | null }>),
  ]);

  // Live unit-cost fallback only for older invoice lines that lack a snapshot.
  const missingCostIds = [...new Set(invoiceLines.filter((l) => l.costAtSale == null && l.sourceId).map((l) => l.sourceId as string))];
  const liveCostById = new Map<string, { unitCost: number | null; saleUomFactor: number | null }>();
  if (missingCostIds.length) {
    const parts = await prisma.part
      .findMany({ where: { id: { in: missingCostIds }, orgId }, select: { id: true, unitCost: true, saleUomFactor: true } })
      .catch(() => [] as Array<{ id: string; unitCost: number | null; saleUomFactor: number | null }>);
    for (const p of parts) liveCostById.set(p.id, { unitCost: p.unitCost, saleUomFactor: p.saleUomFactor });
  }

  return trendMonths.map((m) => {
    let revenue = 0;
    for (const p of payments) {
      if (!p.receivedAt || p.receivedAt < m.start || p.receivedAt > m.end) continue;
      const amt = toBaseAmount({ amount: p.amount, currency: p.currency, baseCurrency: currency, exchangeRateToBase: p.exchangeRateToBase });
      // sales channel = POS sales or non-repair invoices
      if (p.saleId || (p.invoice && p.invoice.invoiceType !== "REPAIR")) revenue += amt;
    }
    let cogs = 0;
    for (const it of saleItems) {
      const paidAt = it.sale?.paidAt;
      if (!paidAt || paidAt < m.start || paidAt > m.end) continue;
      const factor = it.saleUomFactor ?? it.part?.saleUomFactor ?? 1;
      cogs += it.quantity * factor * (it.costAtSale ?? it.part?.unitCost ?? 0);
    }
    for (const l of invoiceLines) {
      const paidAt = l.invoice?.paidAt;
      if (!paidAt || paidAt < m.start || paidAt > m.end) continue;
      const live = l.sourceId ? liveCostById.get(l.sourceId) : undefined;
      const factor = l.saleUomFactor ?? live?.saleUomFactor ?? 1;
      cogs += l.quantity * factor * (l.costAtSale ?? live?.unitCost ?? 0);
    }
    return { key: m.key, revenue, margin: revenue - cogs };
  });
}

/** Total revenue — repairs + POS + invoices combined (used by ADMIN) */
export async function loadTotalRevenueTrend(trendMonths: TrendMonth[], orgId?: string | null, currency = getAppCurrency()) {
  const [repairTrend, salesTrend] = await Promise.all([
    loadRepairRevenueTrend(trendMonths, orgId),
    loadSalesRevenueTrend(trendMonths, orgId, currency),
  ]);

  return trendMonths.map((m, i) => ({
    key: m.key,
    revenue: (repairTrend[i]?.revenue ?? 0) + (salesTrend[i]?.revenue ?? 0),
    margin:  (repairTrend[i]?.margin  ?? 0) + (salesTrend[i]?.margin  ?? 0),
  }));
}

export function monthOptions(count: number) {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    const value = monthLabel(date.getFullYear(), date.getMonth() + 1);
    const label = formatEATMonthLabel(date.getFullYear(), date.getMonth() + 1);
    return { value, label };
  });
}

export function yearOptions(count: number) {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const year = now.getFullYear() - index;
    return { value: String(year), label: `${year} Annual Package` };
  });
}

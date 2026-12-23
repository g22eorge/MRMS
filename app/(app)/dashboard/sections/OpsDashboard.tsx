import { COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { loadOrgZone } from "@/lib/org-zone";
import Link from "next/link";

import { resolveTechCost } from "@/lib/billing";
import { formatMoneyCompact } from "@/lib/currency";
import { calendarDateIn, monthLabel, monthRange, yearRange } from "@/lib/date-ranges";
import { routeLabel } from "@/lib/nav/registry";
import { getJobPayoutsByIds, getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { prisma } from "@/lib/prisma";

import { loadRepairRevenueTrend, monthOptions, parseMonth, trendMonthsForYear, yearOptions, type BranchScope, type PeriodFilters, loadOrgBaseCurrency } from "./data";
import { DashboardHero, DashboardPeriodBar, RevenueMarginTrendSection } from "./shared";
import { keepBranchLink } from "@/lib/reports/branch-view";
import { readFailed } from "@/lib/read-failed";

export async function OpsDashboard({
  orgId,
  period,
  filters,
  branch = {},
  pickedBranch = null,
  money = true,
}: {
  orgId: string;
  period: "month" | "year";
  filters: PeriodFilters;
  branch?: BranchScope;
  pickedBranch?: string | null;
  money?: boolean;
}) {
  // A trade (lib/trades) speaks of its jobs, not of repairs.
  const tradeJobs = (await loadOrgTrade(orgId)).stages !== null;
  const currency = await loadOrgBaseCurrency(orgId);
  const tz = await loadOrgZone(orgId);
  const today = calendarDateIn(new Date(), tz);
  const selectedMonth = parseMonth(filters.month, tz);
  const selectedYear = Number(filters.year) || today.year;
  const selectedRange = period === "year" ? yearRange(selectedYear, tz) : monthRange(selectedMonth.year, selectedMonth.month, tz);
  const selectedPeriodLabel = period === "year" ? String(selectedYear) : monthLabel(selectedMonth.year, selectedMonth.month);
  const selectablePeriods = period === "year" ? yearOptions(6, tz) : monthOptions(18, tz);
  const reportHref =
    (period === "year"
      ? `/reports?period=year&year=${selectedYear}`
      : `/reports?period=month&month=${selectedPeriodLabel}`)
    + (pickedBranch ? `&branch=${encodeURIComponent(pickedBranch)}` : "");

  const trendMonths = trendMonthsForYear(period === "year" ? selectedYear : selectedMonth.year, period === "year" ? 12 : selectedMonth.month, tz);

  const [completedThisMonth, pendingBilling, externalCompleted, revenueTrend] = await Promise.all([
    prisma.job.aggregate({
      where: { orgId, ...branch, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: selectedRange.start, lte: selectedRange.end } },
      _sum: { clientBill: true },
      _count: true,
    }),
    prisma.job.count({
      where: {
        orgId,
        ...branch,
        status: { in: ["IN_REPAIR", "READY_FOR_PICKUP", "AWAITING_APPROVAL"] },
      },
    }),
    !money ? Promise.resolve([]) : prisma.job.findMany({
      where: {
        orgId,
        ...branch,
        repairPath: "EXTERNAL",
        externalPaid: false,
        status: { in: [...TECH_COST_DUE_STATUSES] },
      },
      select: { id: true, externalTechFee: true, externalTechBill: true },
      take: 200,
    }),
    money ? loadRepairRevenueTrend(trendMonths, orgId, branch) : Promise.resolve([]),
  ]);

  const monthRevenue = completedThisMonth._sum.clientBill ?? 0;

  const payoutMap = await getJobPayoutsByIds(externalCompleted.map((job) => job.id), orgId).catch(readFailed("(app)/dashboard/sections/OpsDashboard.tsx", new Map()));
  const payoutTotals = await getTechnicianPayoutTotalsByJobIds(externalCompleted.map((job) => job.id), orgId).catch(readFailed("(app)/dashboard/sections/OpsDashboard.tsx", new Map()));
  // externalCompleted already pre-filtered to externalPaid=false in the DB query
  const payoutOutstanding = externalCompleted
    .reduce((sum, job) => {
      const cost = resolveTechCost(payoutMap.get(job.id)?.externalTechFee ?? job.externalTechFee, job.externalTechBill);
      const paid = payoutTotals.get(job.id)?.paidAmount ?? 0;
      return sum + Math.max(0, cost - paid);
    }, 0);

  return (
    <div className="space-y-4">
      <DashboardPeriodBar
        period={period}
        monthHref={`/dashboard?period=month&month=${monthLabel(today.year, today.month)}`}
        yearHref={`/dashboard?period=year&year=${today.year}`}
        selectorName={period === "year" ? "year" : "month"}
        selectorValue={selectedPeriodLabel}
        selectorOptions={selectablePeriods}
        branch={pickedBranch}
      />

      <DashboardHero
        title="Operations Overview"
        summary={`${completedThisMonth._count} completed · ${pendingBilling} pending billing${money ? ` · repair value ${formatMoneyCompact(monthRevenue, currency)} · payouts ${formatMoneyCompact(payoutOutstanding, currency)}` : ""}`}
        primaryHref={keepBranchLink("/jobs", branch)}
        primaryLabel={routeLabel("/jobs")}
        secondaryHref={money ? reportHref : "/clients"}
        secondaryLabel={money ? "Reports" : routeLabel("/clients")}
        icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>}
      />

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="dc-card px-3 py-2.5">
          <p className="text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">Billing Queue</p>
          <div className="mt-3 space-y-2">
            <Link href={keepBranchLink("/jobs?status=IN_REPAIR,READY_FOR_PICKUP,AWAITING_APPROVAL", branch)} className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm hover:border-[var(--accent)]/30">
              <span>Pending billing jobs</span>
              <span className="font-semibold">{pendingBilling}</span>
            </Link>
            <Link href={keepBranchLink("/jobs?status=COMPLETED", branch)} className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm hover:border-[var(--accent)]/30">
              <span>Completed ({selectedPeriodLabel})</span>
              <span className="font-semibold">{completedThisMonth._count}</span>
            </Link>
          </div>
        </section>
        {money ? <section className="dc-card px-3 py-2.5">
          <p className="text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">Cash Exposure</p>
          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm">
              <span>{tradeJobs ? "Job value" : "Repair value"} ({selectedPeriodLabel})</span>
              <span className="font-semibold">{formatMoneyCompact(monthRevenue, currency)}</span>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm">
              <span>External payouts due</span>
              <span className="font-semibold">{formatMoneyCompact(payoutOutstanding, currency)}</span>
            </div>
            <Link href={reportHref} className="mt-1 inline-flex text-xs font-semibold text-[var(--accent)] hover:underline">Open detailed finance reports</Link>
          </div>
        </section> : null}
      </div>

      {money ? <RevenueMarginTrendSection trendMonths={trendMonths} revenueTrend={revenueTrend} currency={currency} label={tradeJobs ? "Job value & margin (jobs finished)" : "Repair value & margin (repairs finished)"} emptyMessage={tradeJobs ? "No finished jobs yet for this period." : "No completed repair jobs yet for this period."} /> : null}

    </div>
  );
}

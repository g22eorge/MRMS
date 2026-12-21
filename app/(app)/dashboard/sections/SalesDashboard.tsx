import { loadScreenWords } from "@/lib/trades/screen-words";
import { canFollow, type LinkUser } from "@/lib/nav/page-guards";
import { COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { loadOrgZone } from "@/lib/org-zone";
import { calendarDateIn, endOfMonthIn, monthLabel, startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";

import { formatMoneyCompact } from "@/lib/currency";
import { loadMoneyReceivedByStaff, type MoneyReceived } from "@/lib/finance/staff-revenue";
import { routeLabel } from "@/lib/nav/registry";
import { prisma } from "@/lib/prisma";
import { plainTargetPeriod, revenueTargetsForPeriod, targetPeriodKeys } from "@/lib/targets/target-math";

import { loadTotalRevenueTrend, trendMonthsSinceStartOfYear, loadOrgBaseCurrency, type BranchScope } from "./data";
import { DashboardHero, RevenueMarginTrendSection } from "./shared";
import { SalesPerformanceGrid, type SalesStaffRow } from "./SalesPerformanceGrid";

export async function SalesDashboard({ userId, orgId, branch = {}, viewer }: { userId: string | undefined; orgId: string | null; branch?: BranchScope; viewer: LinkUser }) {
  const currency = await loadOrgBaseCurrency(orgId);
  const today    = new Date();
  const tz = await loadOrgZone(orgId);
  // The business's own word for its work (lib/trades/screen-words).
  const sw = await loadScreenWords(orgId);
  const period   = monthLabel(calendarDateIn(today, tz).year, calendarDateIn(today, tz).month);
  const mtdStart = startOfMonthIn(today, tz);
  const prevMonthStart = startOfMonthIn(today, tz, -1);
  const prevMonthEnd   = endOfMonthIn(today, tz, -1);
  const orgFilter = orgId ? { orgId } : {};

  const [
    wonMtd,
    allJobsMtd,
    prevMonthJobCount,
    received,
    awaitingApproval,
    readyPickup,
    quotedJobs,
    storedTargets,
    revenueTrend,
  ] = await Promise.all([
    prisma.job.count({ where: { ...orgFilter, ...branch, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: mtdStart } } }),
    // All jobs received MTD for funnel stats
    prisma.job.count({ where: { ...orgFilter, ...branch, receivedAt: { gte: mtdStart } } }),
    prisma.job.count({ where: { ...orgFilter, ...branch, receivedAt: { gte: prevMonthStart, lte: prevMonthEnd } } }),
    // Revenue is money received this month (lib/finance/staff-revenue.ts).
    orgId
      ? loadMoneyReceivedByStaff({ orgId, baseCurrency: currency, range: { start: mtdStart }, branchId: branch.branchId })
      : Promise.resolve<MoneyReceived>({ repairs: 0, pos: 0, otherInvoices: 0, total: 0, salesPaidOn: 0, invoicesPaidOn: 0, staff: [] }),
    prisma.job.count({ where: { ...orgFilter, ...branch, status: "AWAITING_APPROVAL" } }),
    prisma.job.count({ where: { ...orgFilter, ...branch, status: "READY_FOR_PICKUP" } }),
    prisma.job.findMany({
      where: { ...orgFilter, ...branch, status: "AWAITING_APPROVAL" },
      select: { id: true, jobNumber: true, clientBill: true, client: { select: { fullName: true, organization: true } }, receivedAt: true },
      orderBy: { receivedAt: "asc" },
      take: 8,
    }),
    // This month's revenue targets, stored either way a target can be
    // (lib/targets/target-math.ts), as Reports reads them.
    prisma.salesTarget.findMany({
      where: { ...orgFilter, ...branch, OR: [{ period: { in: targetPeriodKeys(period) } }, { periodLabel: { in: targetPeriodKeys(period) } }] },
      select: { userId: true, departmentId: true, branchId: true, metric: true, period: true, periodLabel: true, targetRevenue: true, targetValue: true },
    }),
    // Revenue trend — run in parallel with other queries
    loadTotalRevenueTrend(trendMonthsSinceStartOfYear(today), orgId, currency, branch),
  ]);

  const repairRevenueMtd = received.repairs;
  const posRevenueMtd = received.pos;
  const invoiceRevenueMtd = received.otherInvoices;
  const totalRevenueMtd = received.total;
  const revenueTargets = revenueTargetsForPeriod(storedTargets, period);
  const teamTargetRevenue = revenueTargets.team;
  const targetPct = teamTargetRevenue > 0 ? Math.round((totalRevenueMtd / teamTargetRevenue) * 100) : null;
  const myTargetRevenue = userId ? revenueTargets.byUser.get(userId) ?? 0 : 0;

  // ── Per-staff performance ────────────────────────────────────────────────
  const targetOf = revenueTargets.byUser;
  const staffRows: SalesStaffRow[] = received.staff.map((row) => ({
    name: row.name,
    repairRev: row.repairs,
    posRev: row.pos,
    invoiceRev: row.otherInvoices,
    totalRev: row.total,
    jobCount: row.jobs,
    saleCount: row.sales,
    target: targetOf.get(row.userId) ?? 0,
  }));
  const conversionRate = allJobsMtd > 0 ? Math.round((wonMtd / allJobsMtd) * 100) : 0;

  return (
    <div className="space-y-4">
      <DashboardHero
        title="Sales Performance"
        summary={`${formatMoneyCompact(totalRevenueMtd, currency)} received MTD${teamTargetRevenue > 0 ? ` · ${targetPct}% of target` : ""} · ${awaitingApproval} awaiting approval`}
        primaryHref="/jobs/new"
        primaryLabel={routeLabel("/jobs/new")}
        secondaryHref="/jobs?status=AWAITING_APPROVAL"
        secondaryLabel="Approval Queue"
        icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>}
      />

      {/* ── Team target progress bar ── */}
      {teamTargetRevenue > 0 && (
        <section className="dc-card px-3 py-2.5">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">Team target, {plainTargetPeriod(period)}</p>
            <span className={`text-sm font-black ${(targetPct ?? 0) >= 100 ? "text-emerald-600" : (targetPct ?? 0) >= 60 ? "text-[var(--accent)]" : "text-amber-600"}`}>
              {targetPct ?? 0}%
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--panel-strong)]">
            <div
              className={`h-full rounded-full transition-colors ${(targetPct ?? 0) >= 100 ? "bg-emerald-500" : "bg-[var(--accent)]"}`}
              style={{ width: `${Math.min(100, targetPct ?? 0)}%` }}
            />
          </div>
          <div className="mt-1.5 flex justify-between text-[0.75rem] text-[var(--ink-muted)]">
            <span>{formatMoneyCompact(totalRevenueMtd, currency)} achieved</span>
            <span>target {formatMoneyCompact(teamTargetRevenue, currency)}</span>
          </div>
        </section>
      )}

      {/* ── 4 KPI tiles ── */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Received MTD",      val: formatMoneyCompact(totalRevenueMtd, currency),   sub: teamTargetRevenue > 0 ? `${targetPct}% of ${formatMoneyCompact(teamTargetRevenue, currency)} target` : "all channels",      href: "/reports",                                      color: "text-[var(--accent)]" },
          { label: `${sw.Work} Revenue`,     val: formatMoneyCompact(repairRevenueMtd, currency),  sub: `paid on ${sw.works} · ${wonMtd} jobs completed`,                                                                                                    href: "/jobs?status=COMPLETED",                        color: "text-sky-600" },
          { label: "POS + Other Invoices", val: formatMoneyCompact(posRevenueMtd + invoiceRevenueMtd, currency), sub: `${received.salesPaidOn} sales paid`,                                          href: "/documents/invoices",                           color: "text-[var(--accent)]" },
          { label: "Jobs finished",      val: `${conversionRate}%`,                            sub: `${wonMtd} finished, ${allJobsMtd} received this month (${prevMonthJobCount} last month)`,                                                                             href: "/jobs?status=COMPLETED,READY_FOR_PICKUP",       color: conversionRate >= 50 ? "text-emerald-600" : "text-amber-600" },
        ].map(t => {
          const body = (
            <>
              <p className="text-[0.75rem] text-[var(--ink-muted)]">{t.label}</p>
              <p className={`mt-1 text-[0.875rem] font-black leading-tight ${t.color}`}>{t.val}</p>
              <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">{t.sub}</p>
            </>
          );
          // A tile only links where the viewer can go (Reports is closed to sales staff).
          return canFollow(t.href, viewer)
            ? <Link key={t.label} href={t.href} className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px]">{body}</Link>
            : <div key={t.label} className="dc-card px-3 py-2.5">{body}</div>;
        })}
      </div>

      <SalesPerformanceGrid
        worksLabel={sw.Works}
        showReportLink={canFollow("/reports", viewer)}
        currency={currency}
        periodKey={period}
        today={today}
        staffRows={staffRows}
        myTargetRevenue={myTargetRevenue}
        repairRevenueMtd={repairRevenueMtd}
        posRevenueMtd={posRevenueMtd}
        invoiceRevenueMtd={invoiceRevenueMtd}
        totalRevenueMtd={totalRevenueMtd}
        wonMtd={wonMtd}
        salesCount={received.salesPaidOn}
        invoicesCount={received.invoicesPaidOn}
        quotedJobs={quotedJobs}
        readyPickup={readyPickup}
      />

      <RevenueMarginTrendSection trendMonths={trendMonthsSinceStartOfYear(today)} revenueTrend={revenueTrend} currency={currency} label="Total Revenue Trend (All Channels)" emptyMessage="No revenue recorded yet for this period." />
    </div>
  );
}

import { loadScreenWords } from "@/lib/trades/screen-words";
import { linkRef } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import Link from "next/link";

import { formatMoneyCompact } from "@/lib/currency";
import { calendarDateIn, monthLabel, startOfDayIn, startOfMonthIn } from "@/lib/date-ranges";
import { UI_JOB_STATUSES, JobStatus, normalizeJobStatus, COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { routeLabel } from "@/lib/nav/registry";
import { overdueJobWhere } from "@/lib/jobs/overdue";
import { prisma } from "@/lib/prisma";

import { loadTotalRevenueTrend, trendMonthsSinceStartOfYear, loadOrgBaseCurrency, type BranchScope } from "./data";
import { DashboardHero, RevenueMarginTrendSection } from "./shared";
import { loadStatusWords } from "@/lib/trades/org-trade";
import { keepBranchLink } from "@/lib/reports/branch-view";
import { docNo } from "@/lib/document-number-display";

export async function ManagerDashboard({ orgId, branch = {}, money = true }: { orgId: string | null; branch?: BranchScope; money?: boolean }) {
  const currency = await loadOrgBaseCurrency(orgId);
  const statusLabel = await loadStatusWords(orgId);
  const today = new Date();
  const tz = await loadOrgZone(orgId);
  const sw = await loadScreenWords(orgId);
  const mtdStart = startOfMonthIn(today, tz);
  const todayStart = startOfDayIn(today, tz);
  const mtdLabel = monthLabel(calendarDateIn(today, tz).year, calendarDateIn(today, tz).month);
  // Tenant scope for every job query. Empty string fails closed (matches no rows)
  // rather than leaking across orgs if orgId is ever absent.
  const org = orgId ?? "";

  const [statusGroup, completedMtd, overdueJobs, techWorkloadJobs, unassignedCount, receivedToday, completedToday, awaitingApprovalCount, revenueTrend] = await Promise.all([
    prisma.job.groupBy({ by: ["status"], where: { ...branch, orgId: org }, _count: { status: true } }),
    prisma.job.aggregate({
      where: { orgId: org, ...branch, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: mtdStart } },
      _sum: { clientBill: true },
      _count: true,
    }),
    // Overdue by the one rule (lib/jobs/overdue.ts): past the promised time,
    // or a week in the shop with no promise. Counted in full; the oldest few
    // are listed.
    overdueJobWhere(prisma, { orgId: org, ...branch }, today).then(async (overdue) => {
      const where = { AND: [{ orgId: org, ...branch }, overdue] };
      const [count, rows] = await Promise.all([
        prisma.job.count({ where }),
        prisma.job.findMany({
          where,
          select: { id: true, jobNumber: true, status: true, receivedAt: true, device: { select: { brand: true, model: true } } },
          orderBy: { receivedAt: "asc" },
          take: 4,
        }),
      ]);
      return { count, rows };
    }),
    prisma.job.findMany({
      where: {
        orgId: org,
        ...branch,
        status: { in: ["DIAGNOSING", "IN_REPAIR", "REFERRED", "AWAITING_APPROVAL", "READY_FOR_PICKUP"] as JobStatus[] },
        assignedToId: { not: null },
      },
      select: { assignedTo: { select: { id: true, name: true, role: true } } },
    }),
    prisma.job.count({
      where: {
        orgId: org,
        ...branch,
        status: { in: ["RECEIVED", "DIAGNOSING", "REFERRED", "IN_REPAIR"] as JobStatus[] },
        assignedToId: null,
      },
    }),
    prisma.job.count({ where: { orgId: org, ...branch, receivedAt: { gte: todayStart } } }),
    prisma.job.count({ where: { orgId: org, ...branch, completedAt: { gte: todayStart } } }),
    prisma.job.count({ where: { orgId: org, ...branch, status: "AWAITING_APPROVAL" } }),
    money ? loadTotalRevenueTrend(trendMonthsSinceStartOfYear(today), orgId, currency, branch) : Promise.resolve([]),
  ]);

  // Revenue is money received (owner 2026-12-08): this month's point on the
  // same trend the chart below draws.
  const revenueMtd = revenueTrend[revenueTrend.length - 1]?.revenue ?? 0;
  const statusCount = new Map<string, number>();
  for (const item of statusGroup) {
    const key = normalizeJobStatus(item.status as JobStatus);
    statusCount.set(key, (statusCount.get(key) ?? 0) + item._count.status);
  }
  const overdueCount = overdueJobs.count;
  const overdueWithDays = overdueJobs.rows.map(j => ({ ...j, ageDays: Math.floor((today.getTime() - j.receivedAt.getTime()) / 86400000) }));
  const techMap = new Map<string, { id: string; name: string; role: string; count: number }>();
  for (const j of techWorkloadJobs) {
    if (!j.assignedTo) continue;
    const e = techMap.get(j.assignedTo.id) ?? { ...j.assignedTo, count: 0 };
    e.count += 1;
    techMap.set(j.assignedTo.id, e);
  }
  const techRows = [...techMap.values()].sort((a, b) => b.count - a.count).slice(0, 6);

  return (
    <div className="space-y-4">
      <DashboardHero
        title="Manager Overview"
        summary={`${receivedToday} in · ${completedToday} out today · ${overdueCount} overdue${money ? ` · revenue ${formatMoneyCompact(revenueMtd, currency)} MTD` : ""}`}
        primaryHref={money ? "/reports" : "/jobs"}
        primaryLabel={routeLabel(money ? "/reports" : "/jobs")}
        secondaryHref={money ? "/jobs" : "/clients"}
        secondaryLabel={routeLabel(money ? "/jobs" : "/clients")}
        icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>}
      />

      {(overdueCount > 0 || awaitingApprovalCount > 0 || unassignedCount > 0) && (
        <section className="panel-shadow rounded-xl border border-[var(--accent)]/25 bg-[var(--panel)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <span className="text-[0.8125rem] font-bold text-[var(--accent)]">Attention Required</span>
            {awaitingApprovalCount > 0 && <Link href={keepBranchLink("/jobs?status=AWAITING_APPROVAL", branch)} className="rounded-full border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-2.5 py-1 text-[0.8125rem] font-medium text-[var(--accent)]">{awaitingApprovalCount} awaiting approval</Link>}
            {overdueCount > 0 && <Link href={keepBranchLink("/jobs?overdue=1", branch)} className="rounded-full border border-white/10 bg-[#0b0b0b] px-2.5 py-1 text-[0.8125rem] font-medium text-white/90">{overdueCount} overdue</Link>}
            {unassignedCount > 0 && <Link href={keepBranchLink("/jobs?assignedToId=unassigned", branch)} className="rounded-full border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1 text-[0.8125rem] font-medium text-[var(--ink)]">{unassignedCount} unassigned</Link>}
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          money
            ? { label: "Revenue MTD", val: formatMoneyCompact(revenueMtd, currency), href: keepBranchLink(`/reports?period=month&month=${mtdLabel}`, branch), color: "text-[var(--accent)]" }
            : { label: "Awaiting Approval", val: String(awaitingApprovalCount), href: keepBranchLink("/jobs?status=AWAITING_APPROVAL", branch), color: "text-[var(--accent)]" },
          { label: "Completed MTD", val: String(completedMtd._count ?? 0), href: keepBranchLink("/jobs?status=COMPLETED", branch), color: "text-emerald-600" },
          { label: "In Pipeline", val: String((statusCount.get("DIAGNOSING") ?? 0) + (statusCount.get("IN_REPAIR") ?? 0) + (statusCount.get("AWAITING_APPROVAL") ?? 0)), href: keepBranchLink("/jobs?status=DIAGNOSING,IN_REPAIR,AWAITING_APPROVAL", branch), color: "text-[var(--ink)]" },
          { label: "Ready Pickup", val: String(statusCount.get("READY_FOR_PICKUP") ?? 0), href: keepBranchLink("/jobs?status=READY_FOR_PICKUP", branch), color: "text-[var(--accent)]" },
        ].map(t => (
          <Link key={t.label} href={t.href} className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px]">
            <p className="text-[0.75rem] text-[var(--ink-muted)]">{t.label}</p>
            <p className={`mt-1 text-[0.875rem] font-black leading-tight ${t.color}`}>{t.val}</p>
          </Link>
        ))}
      </div>

      {money ? <RevenueMarginTrendSection trendMonths={trendMonthsSinceStartOfYear(today)} revenueTrend={revenueTrend} currency={currency} label={`Money received & margin (${sw.works} + sales)`} emptyMessage="No revenue recorded yet for this period." /> : null}

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="dc-card px-3 py-2.5">
          <p className="mb-3 text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">Live Pipeline</p>
          <div className="space-y-1.5">
            {UI_JOB_STATUSES.filter(s => s !== "CLOSED" && s !== "COMPLETED").map(s => {
              const count = statusCount.get(s) ?? 0;
              return (
                <Link key={s} href={keepBranchLink(`/jobs?status=${s}`, branch)} className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 transition hover:border-[var(--accent)]/35">
                  <p className="text-xs font-medium text-[var(--ink)]">{statusLabel[s]}</p>
                  <span className={`text-sm font-bold ${count > 0 ? "text-[var(--accent)]" : "text-[var(--ink-muted)]"}`}>{count}</span>
                </Link>
              );
            })}
          </div>
        </section>
        <section className="dc-card px-3 py-2.5">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">Staff Workload</p>
            {unassignedCount > 0 && <Link href={keepBranchLink("/jobs?assignedToId=unassigned", branch)} className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[0.75rem] font-bold text-amber-600">{unassignedCount} unassigned</Link>}
          </div>
          {techRows.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">No active assignments.</p>
          ) : (
            <div className="space-y-1.5">
              {techRows.map(t => (
                <Link key={t.id} href={keepBranchLink(`/jobs?assignedToId=${t.id}`, branch)} className="group flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 transition hover:border-[var(--accent)]/35">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold group-hover:text-[var(--accent)] transition-colors">{t.name}</p>
                    <p className="text-[0.75rem] text-[var(--ink-muted)]">{t.role === "TECHNICIAN_EXTERNAL" ? "External" : t.role === "TECHNICIAN_INTERNAL" ? "Internal" : t.role}</p>
                  </div>
                  <span className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-[0.75rem] font-bold ${t.role === "TECHNICIAN_EXTERNAL" ? "bg-slate-500/15 text-slate-400" : "bg-sky-500/15 text-sky-500"}`}>{t.count} active</span>
                </Link>
              ))}
              {overdueWithDays.length > 0 && (
                <div className="mt-2 border-t border-[var(--line)] pt-2">
                  <p className="mb-1.5 text-[0.75rem] font-bold text-[var(--ink-muted)]">Overdue Jobs</p>
                  {overdueWithDays.slice(0, 4).map(j => (
                    <Link key={j.id} href={`/jobs/${linkRef(j.jobNumber, j.id)}`} className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 transition hover:border-amber-500/30 mb-1">
                      <div className="min-w-0">
                        <p className="mono truncate text-xs font-bold text-[var(--accent)]">{docNo(j.jobNumber)}</p>
                        <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">{statusLabel[j.status as keyof typeof statusLabel] ?? j.status}</p>
                      </div>
                      <span className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-[0.75rem] font-bold ${j.ageDays >= 8 ? "bg-red-500/15 text-red-400" : "bg-amber-500/15 text-amber-600"}`}>{j.ageDays}d</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

import { linkRef } from "@/lib/routing/short-ref";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { loadOrgZone } from "@/lib/org-zone";
import { startOfDayIn, startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";

import { StatCards } from "@/components/ui/StatCards";

import { JobStatus, COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { routeLabel } from "@/lib/nav/registry";
import { overdueJobWhere } from "@/lib/jobs/overdue";
import { keepBranchLink } from "@/lib/reports/branch-view";
import { prisma } from "@/lib/prisma";

import { loadOrgBaseCurrency, loadRepairRevenueTrend, trendMonthsSinceStartOfYear, type BranchScope } from "./data";
import { DashboardHero, RevenueMarginTrendSection } from "./shared";
import { docNo } from "@/lib/document-number-display";

export async function TechManagerDashboard({ orgId, branch = {}, money = true }: { orgId: string | null; branch?: BranchScope; money?: boolean }) {
  // A trade (lib/trades) speaks of its jobs, not of repairs.
  const tradeJobs = orgId ? (await loadOrgTrade(orgId)).stages !== null : false;
  const today = new Date();
  const tz = await loadOrgZone(orgId);
  const mtdStart = startOfMonthIn(today, tz);
  const todayStart = startOfDayIn(today, tz);

  const orgFilter = orgId ? { orgId } : {};
  // Fails closed: with no org it matches nothing rather than every tenant.
  const overdueScope = { orgId: orgId ?? "__no_org__", ...branch };

  const [
    completedMtd,
    openJobs,
    techWorkloadJobs,
    overdueJobs,
    unassignedCount,
    receivedToday,
    completedToday,
    diagnosingCount,
    partsActivity,
  ] = await Promise.all([
    prisma.job.findMany({
      where: { ...orgFilter, ...branch, completedAt: { gte: mtdStart }, status: { in: [...COMPLETED_JOB_STATUSES] } },
      select: { completedAt: true, receivedAt: true, assignedTo: { select: { id: true, name: true } } },
    }),
    prisma.job.count({
      where: { ...orgFilter, ...branch, status: { in: ["RECEIVED","DIAGNOSING","REFERRED","AWAITING_APPROVAL","IN_REPAIR","READY_FOR_PICKUP"] as JobStatus[] } },
    }),
    prisma.job.findMany({
      where: {
        ...orgFilter,
        ...branch,
        status: { in: ["DIAGNOSING","IN_REPAIR","REFERRED","AWAITING_APPROVAL","READY_FOR_PICKUP"] as JobStatus[] },
        assignedToId: { not: null },
      },
      select: { assignedTo: { select: { id: true, name: true, role: true } } },
    }),
    // Overdue by the one rule (lib/jobs/overdue.ts), counted in full; the
    // oldest few are listed.
    overdueJobWhere(prisma, overdueScope, today).then(async (overdue) => {
      const where = { AND: [overdueScope, overdue] };
      const [count, rows] = await Promise.all([
        prisma.job.count({ where }),
        prisma.job.findMany({ where, select: { id: true, jobNumber: true, status: true, receivedAt: true }, orderBy: { receivedAt: "asc" }, take: 4 }),
      ]);
      return { count, rows };
    }),
    prisma.job.count({
      where: { ...orgFilter, ...branch, status: { in: ["RECEIVED","DIAGNOSING","REFERRED","IN_REPAIR"] as JobStatus[] }, assignedToId: null },
    }),
    prisma.job.count({ where: { ...orgFilter, ...branch, receivedAt: { gte: todayStart } } }),
    prisma.job.count({ where: { ...orgFilter, ...branch, completedAt: { gte: todayStart } } }),
    prisma.job.count({ where: { ...orgFilter, ...branch, status: "DIAGNOSING" } }),
    prisma.partStockTransaction.findMany({
      where: { ...orgFilter, createdAt: { gte: mtdStart } },
      select: { type: true, quantity: true },
    }).catch(() => [] as Array<{ type: string; quantity: number }>),
  ]);

  // Compute tech workload map
  const techMap = new Map<string, { id: string; name: string; role: string; count: number }>();
  for (const j of techWorkloadJobs) {
    if (!j.assignedTo) continue;
    const e = techMap.get(j.assignedTo.id) ?? { ...j.assignedTo, count: 0 };
    e.count += 1;
    techMap.set(j.assignedTo.id, e);
  }
  const techRows = [...techMap.values()].sort((a, b) => b.count - a.count).slice(0, 8);

  // Compute per-tech completions this month
  const techCompletions = new Map<string, { name: string; count: number; avgDays: number; totalDays: number }>();
  for (const j of completedMtd) {
    if (!j.assignedTo) continue;
    const e = techCompletions.get(j.assignedTo.id) ?? { name: j.assignedTo.name, count: 0, avgDays: 0, totalDays: 0 };
    const days = j.completedAt && j.receivedAt ? (new Date(j.completedAt).getTime() - new Date(j.receivedAt).getTime()) / 86400000 : 0;
    e.count += 1;
    e.totalDays += days;
    e.avgDays = e.totalDays / e.count;
    techCompletions.set(j.assignedTo.id, e);
  }
  const topTechs = [...techCompletions.values()].sort((a, b) => b.count - a.count).slice(0, 6);

  // Avg turnaround for completed MTD
  const avgTurnaround = completedMtd.length > 0
    ? completedMtd.reduce((sum, j) => {
        if (!j.completedAt || !j.receivedAt) return sum;
        return sum + (new Date(j.completedAt).getTime() - new Date(j.receivedAt).getTime()) / 86400000;
      }, 0) / completedMtd.length
    : 0;

  const partsConsumed = partsActivity.filter(p => p.type === "OUT").reduce((s, p) => s + p.quantity, 0);
  const overdueCount = overdueJobs.count;
  const overdueWithDays = overdueJobs.rows.map(j => ({ ...j, ageDays: Math.floor((today.getTime() - new Date(j.receivedAt).getTime()) / 86400000) }));

  const trendMonths = trendMonthsSinceStartOfYear(today);
  const currency = await loadOrgBaseCurrency(orgId);
  const repairTrend = money ? await loadRepairRevenueTrend(trendMonths, orgId, branch) : [];

  return (
    <div className="space-y-4">
      <DashboardHero
        title="Tech Operations"
        summary={`${receivedToday} in · ${completedToday} out today · ${overdueCount} overdue · avg ${avgTurnaround.toFixed(1)}d turnaround`}
        primaryHref="/jobs"
        primaryLabel={routeLabel("/jobs")}
        secondaryHref="/technicians"
        secondaryLabel={routeLabel("/technicians")}
        icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>}
      />

      {/* StatCards, not a hand-rolled strip with a `color` field. Overdue in
          amber-600 was the only state signal here and it was carried by hue
          alone; it now has a rail and the word "Act today" when it is non-zero.

          Completed MTD loses its permanent emerald: work finished is the good
          outcome, so marking it good on every render is a badge that never
          changes and therefore never informs. */}
      <StatCards
        columns={4}
        cards={[
          { label: "Completed MTD", value: String(completedMtd.length), sub: `avg ${avgTurnaround.toFixed(1)}d turnaround`, href: "/jobs?status=COMPLETED" },
          { label: "Open Jobs", value: String(openJobs), sub: `${diagnosingCount} diagnosing`, href: "/jobs" },
          {
            label: "Overdue",
            value: String(overdueCount),
            sub: `${unassignedCount} unassigned`,
            href: keepBranchLink("/jobs?overdue=1", branch),
            tone: overdueCount > 0 ? "crit" : "good",
            muted: overdueCount === 0,
          },
          { label: "Parts Used MTD", value: String(partsConsumed), sub: "units consumed", href: "/inventory" },
        ]}
      />

      {/* Attention banner */}
      {(overdueCount > 0 || unassignedCount > 0) && (
        <section className="panel-shadow rounded-xl border border-[var(--accent)]/25 bg-[var(--panel)] px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <span className="text-[0.8125rem] font-bold text-[var(--accent)]">Attention Required</span>
            {unassignedCount > 0 && <Link href="/jobs?assignedToId=unassigned" className="rounded-full border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1 text-[0.8125rem] font-medium text-[var(--ink)]">{unassignedCount} unassigned</Link>}
            {overdueCount > 0 && <Link href={keepBranchLink("/jobs?overdue=1", branch)} className="rounded-full border border-white/10 bg-[#0b0b0b] px-2.5 py-1 text-[0.8125rem] font-medium text-white/90">{overdueCount} overdue</Link>}
          </div>
        </section>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {/* Technician completions leaderboard */}
        <section className="dc-card px-3 py-2.5">
          <p className="mb-3 text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">Completions This Month</p>
          {topTechs.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">No completed jobs this month.</p>
          ) : (
            <div className="space-y-1.5">
              {topTechs.map((t, i) => (
                <div key={t.name} className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[0.75rem] font-bold text-[var(--ink-muted)] w-4">{i + 1}</span>
                    <p className="truncate text-xs font-semibold text-[var(--ink)]">{t.name}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[0.75rem] text-[var(--ink-muted)]">{t.avgDays.toFixed(1)}d avg</span>
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[0.75rem] font-bold text-emerald-600">{t.count} done</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Active workload */}
        <section className="dc-card px-3 py-2.5" id="tech-workload">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">Active Workload</p>
            {unassignedCount > 0 && <Link href="/jobs?assignedToId=unassigned" className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[0.75rem] font-bold text-amber-600">{unassignedCount} unassigned</Link>}
          </div>
          {techRows.length === 0 ? (
            <p className="text-sm text-[var(--ink-muted)]">No active assignments.</p>
          ) : (
            <div className="space-y-1.5">
              {techRows.map(t => (
                <Link key={t.id} href={`/jobs?assignedToId=${t.id}`} className="group flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 transition hover:border-[var(--accent)]/35">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold group-hover:text-[var(--accent)] transition-colors">{t.name}</p>
                    <p className="text-[0.75rem] text-[var(--ink-muted)]">{t.role === "TECHNICIAN_EXTERNAL" ? "External" : "Internal"}</p>
                  </div>
                  <span className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-[0.75rem] font-bold ${t.role === "TECHNICIAN_EXTERNAL" ? "bg-slate-500/15 text-slate-400" : "bg-sky-500/15 text-sky-500"}`}>{t.count} active</span>
                </Link>
              ))}
              {overdueWithDays.length > 0 && (
                <div className="mt-2 border-t border-[var(--line)] pt-2">
                  <p className="mb-1.5 text-[0.75rem] font-bold text-[var(--ink-muted)]">Overdue Jobs</p>
                  {overdueWithDays.slice(0, 4).map(j => (
                    <Link key={j.id} href={`/jobs/${linkRef(j.jobNumber, j.id)}`} className="mb-1 flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 transition hover:border-amber-500/30">
                      <p className="mono truncate text-xs font-bold text-[var(--accent)]">{docNo(j.jobNumber)}</p>
                      <span className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-[0.75rem] font-bold ${j.ageDays >= 8 ? "bg-red-500/15 text-red-400" : "bg-amber-500/15 text-amber-600"}`}>{j.ageDays}d</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {money ? <RevenueMarginTrendSection trendMonths={trendMonths} revenueTrend={repairTrend} currency={currency} label={tradeJobs ? "Job value & margin (jobs finished)" : "Repair value & margin (repairs finished)"} emptyMessage={tradeJobs ? "No finished jobs yet for this period." : "No completed repair jobs yet for this period."} /> : null}
    </div>
  );
}

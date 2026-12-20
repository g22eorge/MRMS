import { linkRef } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import Link from "next/link";

import { resolveTechCost } from "@/lib/billing";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { calendarDateIn, monthLabel, monthRange, yearRange } from "@/lib/date-ranges";
import { isOpenJobStatus } from "@/lib/job-status";
import { routeLabel } from "@/lib/nav/registry";
import { technicianAmountDue, TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { getJobPayoutsByIds, getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { prisma } from "@/lib/prisma";
import { shownDeviceName } from "@/lib/jobs/device-name";

import { loadOrgBaseCurrency, monthOptions, parseMonth, yearOptions, type BranchScope, type PeriodFilters } from "./data";
import { DashboardHero, DashboardPeriodBar } from "./shared";
import { loadStatusWords } from "@/lib/trades/org-trade";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";

export async function ExternalTechDashboard({
  userId,
  orgId,
  period,
  filters,
  branch = {},
  pickedBranch = null,
}: {
  userId: string;
  orgId: string | null;
  period: "month" | "year";
  filters: PeriodFilters;
  branch?: BranchScope;
  pickedBranch?: string | null;
}) {
  const tz = await loadOrgZone(orgId);
  const statusLabel = await loadStatusWords(orgId);
  const today = calendarDateIn(new Date(), tz);
  const selectedMonth = parseMonth(filters.month, tz);
  const selectedYear = Number(filters.year) || today.year;
  const selectedRange = period === "year" ? yearRange(selectedYear, tz) : monthRange(selectedMonth.year, selectedMonth.month, tz);
  const selectedPeriodLabel = period === "year" ? String(selectedYear) : monthLabel(selectedMonth.year, selectedMonth.month);
  const selectedPeriodLabelText = period === "year"
    ? String(selectedYear)
    : new Date(selectedMonth.year, selectedMonth.month - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  const selectablePeriods = period === "year" ? yearOptions(6, tz) : monthOptions(18, tz);

  const jobs = await prisma.job.findMany({
    where: {
      ...(orgId ? { orgId } : {}),
      ...branch,
      assignedToId: userId,
      OR: [
        { receivedAt: { gte: selectedRange.start, lte: selectedRange.end } },
        { updatedAt: { gte: selectedRange.start, lte: selectedRange.end } },
        { completedAt: { gte: selectedRange.start, lte: selectedRange.end } },
      ],
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      jobNumber: true,
      status: true,
      repairPath: true,
      externalTechFee: true,
      externalTechBill: true,
      brand: true,
      model: true,
    },
  });

  const payouts = await getJobPayoutsByIds(jobs.map((job) => job.id), orgId ?? undefined).catch(readFailed("(app)/dashboard/sections/ExternalTechDashboard.tsx", new Map()));
  const payoutTotals = await getTechnicianPayoutTotalsByJobIds(jobs.map((job) => job.id), orgId ?? undefined).catch(readFailed("(app)/dashboard/sections/ExternalTechDashboard.tsx", new Map()));

  const currency = await loadOrgBaseCurrency(orgId);
  const openCount = jobs.filter((job) => isOpenJobStatus(job.status)).length;
  const completedCount = jobs.filter((job) => job.status === "COMPLETED").length;
  const paidForJob = (job: typeof jobs[number]) => {
    const cost = resolveTechCost(payouts.get(job.id)?.externalTechFee ?? job.externalTechFee, job.externalTechBill);
    return Math.max(payoutTotals.get(job.id)?.paidAmount ?? 0, payouts.get(job.id)?.externalPaid && cost > 0 ? cost : 0);
  };
  const paidTotal = jobs.reduce((sum, job) => {
    const cost = resolveTechCost(payouts.get(job.id)?.externalTechFee ?? job.externalTechFee, job.externalTechBill);
    return sum + Math.min(cost, paidForJob(job));
  }, 0);
  // Due by the Payables rule (lib/finance/payables.ts): from Ready for pickup
  // on, cost less payouts, and nothing on a job marked paid.
  const dueStatuses: readonly string[] = TECH_COST_DUE_STATUSES;
  const outstandingTotal = jobs
    .filter((job) => job.repairPath === "EXTERNAL" && dueStatuses.includes(job.status))
    .reduce((sum, job) => sum + technicianAmountDue(
      {
        externalPaid: Boolean(payouts.get(job.id)?.externalPaid),
        externalTechFee: payouts.get(job.id)?.externalTechFee ?? job.externalTechFee,
        externalTechBill: job.externalTechBill,
      },
      payoutTotals.get(job.id)?.paidAmount ?? 0,
    ), 0);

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
        title="My work"
        summary={`${jobs.length} assigned · ${openCount} open · ${completedCount} completed · ${formatMoneyCompact(outstandingTotal, currency)} payout pending`}
        primaryHref="/jobs"
        primaryLabel="My jobs"
        secondaryHref="/technicians/payouts"
        secondaryLabel={routeLabel("/technicians/payouts")}
        icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>}
      />

      {/* Tiles at every width (they were 2xl-only, which left a laptop with an
          empty page), numbers in plain ink: none of them is a problem. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Assigned", value: String(jobs.length), href: "/jobs" },
          { label: "Open", value: String(openCount), href: "/jobs" },
          { label: "Completed", value: String(completedCount), href: "/jobs?status=COMPLETED" },
          { label: "Payout pending", value: formatMoneyCompact(outstandingTotal, currency), href: "/technicians/payouts", sub: `${formatMoneyCompact(paidTotal, currency)} paid to date` },
        ].map((t) => (
          <Link key={t.label} href={t.href} className="dc-card block px-4 py-3.5 transition hover:border-[var(--accent)]/40">
            <p className="text-[0.75rem] text-[var(--ink-muted)]">{t.label} <span className="opacity-70">· {selectedPeriodLabelText}</span></p>
            <p className="mt-1 text-[1.375rem] font-bold tabular-nums tracking-[-0.02em] text-[var(--ink)]">{t.value}</p>
            {t.sub ? <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{t.sub}</p> : null}
          </Link>
        ))}
      </div>

      <section className="dc-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <p className="text-[0.875rem] font-semibold text-[var(--ink)]">Assigned jobs</p>
          <Link href="/jobs" className="text-[0.75rem] font-semibold text-[var(--accent)]">All my jobs</Link>
        </div>
        {jobs.length === 0 ? (
          <p className="px-4 py-6 text-[0.875rem] text-[var(--ink-muted)]">No jobs assigned to you in this period.</p>
        ) : (
          <ul className="divide-y divide-[var(--line)]/60">
            {jobs.slice(0, 8).map((job) => {
              const cost = resolveTechCost(payouts.get(job.id)?.externalTechFee ?? job.externalTechFee, job.externalTechBill);
              const paid = paidForJob(job);
              const payState = cost > 0 && paid >= cost ? "Paid" : paid > 0 ? "Part paid" : "Unpaid";
              return (
                <li key={job.id}>
                  <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="flex items-center gap-3 px-4 py-3 transition hover:bg-[var(--panel-strong)]/50">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.875rem] font-semibold text-[var(--ink)]">{shownDeviceName(job.brand, job.model) || job.jobNumber}</span>
                      <span className="mono block truncate text-[0.75rem] text-[var(--ink-muted)]">{docNo(job.jobNumber)}</span>
                      <span className="block truncate text-[0.75rem] text-[var(--ink-muted)] sm:hidden">{statusLabel[job.status as keyof typeof statusLabel] ?? job.status}</span>
                    </span>
                    <span className="shrink-0 text-[0.75rem] text-[var(--ink-muted)] max-sm:hidden">{statusLabel[job.status as keyof typeof statusLabel] ?? job.status}</span>
                    <span className="shrink-0 text-right sm:w-28">
                      <span className="block text-[0.8125rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoney(cost, currency)}</span>
                      <span className={`block text-[0.75rem] ${payState === "Paid" ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--ink-muted)]"}`}>{payState}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

export const dynamic = "force-dynamic";

import { canFollow } from "@/lib/nav/page-guards";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { pageAdmits } from "@/lib/nav/page-guards";
import { linkRef } from "@/lib/routing/short-ref";
import { loadRevenueByPerson } from "@/lib/targets/person-revenue";
import Link from "next/link";
import type { ReactNode } from "react";
import { MoreDetail } from "@/components/shared/MoreDetail";
import { ToneNote, rateTone } from "@/components/insights/severity";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";

import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { MonthSelectForm } from "@/components/shared/MonthSelectForm";
import { DataTable } from "@/components/ui/DataTable";
import { StatCards, type StatCardTone } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { getClientBill } from "@/lib/billing";
import { formatMoneyCompact } from "@/lib/currency";
import { formatEATMonthLabel } from "@/lib/date-eat";
import { calendarDateIn, startOfDayIn, endOfMonthIn, monthLabel, monthRange, recentMonths, startOfMonthIn, yearRange } from "@/lib/date-ranges";
import { loadReceivablesTotal } from "@/lib/finance/reconciliation";
import { loadMoneyReceived, loadMoneyReceivedSeries } from "@/lib/finance/staff-revenue";
import { ACTIVE_JOB_STATUSES, UI_JOB_STATUSES, JobStatus, normalizeJobStatus, COMPLETED_JOB_STATUSES, isCompletedJobStatus } from "@/lib/job-status";
import { isPostgresEngine } from "@/lib/db/search";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { loadPayables } from "@/lib/finance/payables";
import { loadPeriodFigures } from "@/lib/finance/period-figures";
import { requireModule, OrgModule } from "@/lib/module-access";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { quoteAcceptance } from "@/lib/reports/quote-acceptance";
import { barWidthPct, percentOfTarget, revenueTargetsForPeriod, targetPeriodKeys } from "@/lib/targets/target-math";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";
import { staffStatusWords } from "@/lib/trades/status-words";

type SearchParams = { month?: string; year?: string; period?: string; tab?: string; branch?: string };

function parseMonth(monthParam: string | undefined, zone: string) {
  const [y, m] = (monthParam ?? "").split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    const { year, month } = calendarDateIn(new Date(), zone);
    return { year, month };
  }
  return { year: y, month: m };
}

function monthOptions(count: number, zone: string) {
  return recentMonths(count, zone).map(({ year, month }) => ({
    value: monthLabel(year, month),
    label: formatEATMonthLabel(year, month),
  }));
}

function yearOptions(startYear: number, endYear: number) {
  const safeStart = Math.min(startYear, endYear);
  const safeEnd = Math.max(startYear, endYear);
  const out: Array<{ value: string; label: string }> = [];
  for (let year = safeEnd; year >= safeStart; year--) {
    out.push({ value: String(year), label: `${year}, full year` });
  }
  return out;
}

/**
 * Which jobs count as "open" pipeline / aging. Uses the canonical active list
 * so external-repair and waiting-parts jobs are not silently dropped (the old
 * six-status copy disagreed with the dashboard's own "open work" figure).
 *
 * Shared with the figure's link so the destination shows the same jobs the
 * figure counted. When the two drift the tile becomes a lie that is very hard
 * to notice, because both halves look right on their own.
 */
const OPEN_JOB_STATUSES = ACTIVE_JOB_STATUSES;


const deviceLabel: Record<string, string> = {
  PHONE_ANDROID: "Android phone",
  PHONE_IPHONE: "iPhone",
  TABLET: "Tablet",
  WINDOWS_PC: "Windows PC",
  MAC: "Mac",
  OTHER: "Other",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const headLinkClass = "shrink-0 font-semibold text-[var(--accent)] hover:underline";
const lossText = "text-red-600 dark:text-red-400";

const LEAD_STAGES = [
  { key: "NEW", label: "New" },
  { key: "CONTACTED", label: "Contacted" },
  { key: "QUALIFIED", label: "Qualified" },
  { key: "PROPOSAL_SENT", label: "Proposal sent" },
  { key: "WON", label: "Won" },
  { key: "LOST", label: "Lost" },
  { key: "STALE", label: "Gone quiet" },
] as const;

type Fact = {
  label: string;
  value: string | number;
  /** One short line under the label; the laptop card shows it as plain text. */
  sub?: string;
  /** The same line with its state dot, for the rows; falls back to `sub`. */
  note?: ReactNode;
  href?: string;
  loss?: boolean;
  tone?: StatCardTone;
};

function CardHead({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className={`flex items-center justify-between gap-3 ${cardHeadClass}`}>
      <h2 className="min-w-0">{children}</h2>
      {aside}
    </div>
  );
}

/** Facts as rows: a name on the left, its figure on the right. */
function FactRows({ items }: { items: Fact[] }) {
  return (
    <div className="divide-y divide-[var(--line)]/50">
      {items.map((item) => {
        const body = (
          <>
            <div className="min-w-0">
              <p className="text-[0.8125rem] font-medium text-[var(--ink)]">{item.label}</p>
              {item.note ?? item.sub ? <div className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{item.note ?? item.sub}</div> : null}
            </div>
            <p className={`shrink-0 whitespace-nowrap text-[0.9375rem] font-bold tabular-nums ${item.loss ? lossText : "text-[var(--ink)]"}`}>{item.value}</p>
          </>
        );
        return item.href ? (
          <Link key={item.label} href={item.href} className="flex items-start justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--panel-strong)]">{body}</Link>
        ) : (
          <div key={item.label} className="flex items-start justify-between gap-3 px-4 py-3">{body}</div>
        );
      })}
    </div>
  );
}

/** A tab's four figures: the standard cards on a laptop, one card of rows on a phone. */
function Figures({ items }: { items: Fact[] }) {
  return (
    <>
      <StatCards
        columns={4}
        cards={items.map((item) => ({
          label: item.label,
          value: item.value,
          sub: item.sub,
          href: item.href,
          tone: item.tone,
          valueClass: item.loss ? lossText : undefined,
        }))}
      />
      <div className={`${cardClass} lg:hidden`}>
        <FactRows items={items} />
      </div>
    </>
  );
}

/** This tab's files, in one menu in the toolbar. */
function DownloadMenu({ items }: { items: { title: string; caption: string; href: string }[] }) {
  if (items.length === 0) return null;
  return (
    <details data-popup-menu className="group relative">
      <summary className="flex h-9 cursor-pointer list-none items-center rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 text-[0.8125rem] font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)] max-sm:h-10 [&::-webkit-details-marker]:hidden">
        Download
      </summary>
      <div className="absolute right-0 top-full z-20 mt-1 w-72 max-w-[calc(100vw-2.5rem)] rounded-xl border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg max-sm:fixed max-sm:left-4 max-sm:right-4 max-sm:top-auto max-sm:w-auto max-sm:max-w-none">
        {items.map((item) => (
          <a key={item.href} href={item.href} className="block rounded-lg px-3 py-2 transition-colors hover:bg-[var(--panel-strong)]">
            <span className="block text-[0.8125rem] font-semibold text-[var(--ink)]">{item.title}</span>
            <span className="block text-[0.75rem] text-[var(--ink-muted)]">{item.caption} (CSV file)</span>
          </a>
        ))}
      </div>
    </details>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireModule(OrgModule.REPORTS);
  const filters = await searchParams;
  const { user, orgId, org } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);
  // A trade (lib/trades) reports on its jobs; device types are repair's alone.
  const tradeJobs = org.tradeKey !== "repair";
  const statusLabel = staffStatusWords(org.tradeKey);
  if (!pageAdmits("/reports", user)) redirect("/dashboard");
  // ADR-012: a person limited to a branch gets that branch's figures; anyone
  // else every branch, or the one picked with ?branch=<id> (checked here).
  // Spread beside orgId on every model that has a branchId.
  const branchView = await resolveBranchView(orgId, user, filters.branch);
  const branch = branchView.where;
  const branchSql = branch.branchId ? Prisma.sql`AND "branchId" = ${branch.branchId}` : Prisma.empty;
  // Kept on every link that reloads this page or downloads its files.
  const keepBranch = branchQuery(branchView);

  const period: "month" | "year" = filters.period === "year" ? "year" : "month";
  const tab = ["business", "operations", "commercial", "team"].includes(filters.tab ?? "")
    ? (filters.tab as "business" | "operations" | "commercial" | "team")
    : "business";
  // Every period on this page is the organisation's calendar, not the server's.
  const tz = org.timezone;
  const today = calendarDateIn(new Date(), tz);
  const selectedMonth = parseMonth(filters.month, tz);
  const selectedYear = Number(filters.year) || today.year;
  const selectedRange =
    period === "year"
      ? yearRange(selectedYear, tz)
      : monthRange(selectedMonth.year, selectedMonth.month, tz);
  // Month 0 is the December before: monthRange carries it into the year before.
  const prevRange =
    period === "year"
      ? yearRange(selectedYear - 1, tz)
      : monthRange(selectedMonth.year, selectedMonth.month - 1, tz);
  const currency = org.baseCurrency;
  const selectedMonthString =
    period === "year" ? String(selectedYear) : monthLabel(selectedMonth.year, selectedMonth.month);
  // "November 2026" for people; selectedMonthString stays "2026-11" for URLs.
  const periodLabel = period === "year"
    ? String(selectedYear)
    : new Date(selectedMonth.year, selectedMonth.month - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const trendNow = new Date();

  // Rolling window for the all-jobs analyses (avg turnaround, common faults) so
  // they don't scan every completed job the org has ever had — the query grew
  // unbounded forever. Recent metrics are also more actionable than all-time.
  const rollingStart = startOfDayIn(trendNow, tz, -365);

  const [
    statusGroup,
    avgTurnaroundHours,
    completedSelected,
    completedPrev,
    openJobs,
    earliestJob,
    latestJob,
    periodJobs,
    approvalDelayJobs,
    salesByPeriod,
    salesTargetsForPeriod,
    leadFunnel,
    payables,
  ] = await Promise.all([
    prisma.job.groupBy({ by: ["status"], where: { orgId, ...branch }, _count: { status: true } }),
    // Turnaround average is a DB-side AVG over the rolling window (exact at
    // any volume — the old take:5000 silently dropped jobs past the cap).
    (async () => {
      if (isPostgresEngine()) {
        const rows = await prisma.$queryRaw<Array<{ avgH: number | null }>>`
          SELECT AVG(EXTRACT(EPOCH FROM ("completedAt" - "receivedAt")) / 3600) AS "avgH"
          FROM "Job" WHERE "orgId" = ${orgId} ${branchSql} AND "status"::text IN (${Prisma.join([...COMPLETED_JOB_STATUSES])}) AND "completedAt" >= ${rollingStart}`;
        return Number(rows[0]?.avgH ?? 0) || 0;
      }
      const rows = await prisma.$queryRaw<Array<{ avgH: number | null }>>`
        SELECT AVG((julianday("completedAt") - julianday("receivedAt")) * 24) AS "avgH"
        FROM "Job" WHERE "orgId" = ${orgId} ${branchSql} AND "status"::text IN (${Prisma.join([...COMPLETED_JOB_STATUSES])}) AND "completedAt" >= ${rollingStart}`;
      return Number(rows[0]?.avgH ?? 0) || 0;
    })(),
    prisma.job.findMany({
      where: { orgId, ...branch, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: selectedRange.start, lte: selectedRange.end } },
      // One scan serves revenue, margin AND staff-revenue below (same filter
      // as the old staffJobRevenue query, which this replaces).
      select: { clientBill: true, externalTechBill: true, createdById: true, createdBy: { select: { id: true, name: true } } },
    }),
    prisma.job.findMany({
      where: { orgId, ...branch, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: prevRange.start, lte: prevRange.end } },
      select: { clientBill: true },
    }),
    prisma.job.findMany({
      where: {
        orgId,
        ...branch,
        status: { in: [...OPEN_JOB_STATUSES] as JobStatus[] },
      },
      select: { id: true, jobNumber: true, status: true, receivedAt: true, updatedAt: true },
    }),
    prisma.job.findFirst({ where: { orgId, ...branch }, orderBy: { receivedAt: "asc" }, select: { receivedAt: true } }),
    prisma.job.findFirst({ where: { orgId, ...branch }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
    // One scan of the received-in-window set serves tech performance, device
    // insights AND the repeat-client rate below (replaces techPerfJobsRaw,
    // jobsInSelectedPeriod and periodJobClientRows).
    prisma.job.findMany({
      where: {
        orgId,
        ...branch,
        receivedAt: { gte: selectedRange.start, lte: selectedRange.end },
      },
      select: {
        deviceType: true,
        status: true,
        clientBill: true,
        completedAt: true,
        receivedAt: true,
        clientId: true,
        assignedTo: { select: { id: true, name: true, role: true } },
      },
    }),
    prisma.job.findMany({
      where: { orgId, ...branch, status: "AWAITING_APPROVAL" },
      select: {
        id: true,
        jobNumber: true,
        receivedAt: true,
        updatedAt: true,
        brand: true,
        model: true,
        deviceType: true,
      },
      orderBy: { updatedAt: "asc" },
      take: 10,
    }),
    prisma.sale
      .findMany({
        where: { orgId, ...branch, status: "PAID", paidAt: { gte: selectedRange.start, lte: selectedRange.end } },
        select: { totalAmount: true, createdById: true, createdBy: { select: { id: true, name: true } } },
      }),
    // A month matches its own targets; a year matches its own and those of its
    // twelve months (lib/targets/target-math.ts). Both ways a target is stored
    // are read: the period in `period`, or in `periodLabel`.
    prisma.salesTarget.findMany({
      where: { orgId, ...branch, OR: [{ period: { in: targetPeriodKeys(selectedMonthString) } }, { periodLabel: { in: targetPeriodKeys(selectedMonthString) } }] },
      select: { userId: true, departmentId: true, branchId: true, metric: true, period: true, periodLabel: true, targetRevenue: true, targetValue: true },
    }),
    prisma.lead
      .groupBy({ by: ["status"], where: { orgId, ...branch }, _count: { status: true } }),
    loadPayables(orgId, currency, undefined, branch.branchId, !can.viewSalaries(user)),
  ]);

  // The period's profit: one definition for every screen (lib/finance/period-figures.ts).
  // For the branch shown, like every other figure on the page (ADR-012).
  // The period before, by the same definition, so "up/down" under Money in
  // compares money in with money in. It used to compare completed-job revenue,
  // which read "Down 100%" under a month that had taken money.
  // Money in is money received less refunds (owner 2026-12-08), split by
  // channel by the same rule as the staff table and Targets.
  const [figures, prevFigures, received] = await Promise.all([
    loadPeriodFigures({ orgId, baseCurrency: org.baseCurrency, range: selectedRange, branchId: branch.branchId }),
    loadPeriodFigures({ orgId, baseCurrency: org.baseCurrency, range: prevRange, branchId: branch.branchId }),
    loadMoneyReceived({ orgId, baseCurrency: org.baseCurrency, range: selectedRange, branchId: branch.branchId }),
  ]);

  const [receivables, newClientsCount, quotationsByStatus] = await Promise.all([
    loadReceivablesTotal(orgId, org.baseCurrency, branch.branchId),
    prisma.client.count({ where: { orgId, createdAt: { gte: selectedRange.start, lte: selectedRange.end } } }),
    prisma.quotation
      .groupBy({ by: ["status"], where: { orgId, ...branch, createdAt: { gte: selectedRange.start, lte: selectedRange.end } }, _count: { status: true } }),
  ]);

  // YTD range = Jan 1 current year to today
  const ytdStart = yearRange(today.year, tz).start;
  // Last 6 months for sparkline
  const sparklineStart = startOfMonthIn(trendNow, tz, -5);

  const sparklineKey = (at: Date) => `${calendarDateIn(at, tz).year}-${calendarDateIn(at, tz).month}`;
  const [ytdFigures, sparklineMoney] = await Promise.all([
    loadPeriodFigures({ orgId, baseCurrency: org.baseCurrency, range: { start: ytdStart }, branchId: branch.branchId }),
    loadMoneyReceivedSeries({ orgId, baseCurrency: org.baseCurrency, range: { start: sparklineStart }, branchId: branch.branchId, bucketOf: sparklineKey }),
  ]);

  // Repeat client rate — needs unique client IDs from period first (sequential)
  const uniquePeriodClientIds = [...new Set(periodJobs.map((j) => j.clientId).filter(Boolean))] as string[];
  const returningClientRows = uniquePeriodClientIds.length > 0
    ? await prisma.job.groupBy({
        by: ["clientId"],
        where: { orgId, ...branch, clientId: { in: uniquePeriodClientIds }, receivedAt: { lt: selectedRange.start } },
        _count: { clientId: true },
      })
    : [];

  // ─── COMPUTE ────────────────────────────────────────────────────────────────

  const currentYear = today.year;
  const minYear = earliestJob?.receivedAt?.getFullYear() ?? currentYear;
  const maxYear = Math.max(currentYear, latestJob?.receivedAt?.getFullYear() ?? currentYear);
  const selectableMonths = period === "year" ? yearOptions(minYear, maxYear) : monthOptions(18, tz);

  const revenueFor = (jobs: Array<{ clientBill: number | null }>) =>
    jobs.filter((j) => getClientBill(j) !== null).reduce((s, j) => s + (getClientBill(j) ?? 0), 0);
  const revenueSelected = revenueFor(completedSelected);

  // Money in is the same figure the channel breakdown shows (incoming kinds
  // only, plus legacy job payments), so the two never disagree.
  const cashOutExternal = figures.technicianCost;

  const statusCount = new Map(
    statusGroup.map((s) => [normalizeJobStatus(s.status as JobStatus), s._count.status]),
  );
  const statusData = UI_JOB_STATUSES.map((status) => ({
    key: status,
    name: statusLabel[status],
    value: statusCount.get(status) ?? 0,
  }));

  const avgTurnaround = avgTurnaroundHours;

  const nowTs = new Date();
  const agingJobs = openJobs
    .map((j) => ({ ...j, ageDays: Math.floor((nowTs.getTime() - j.receivedAt.getTime()) / 86400000) }))
    .filter((j) => j.ageDays >= 3)
    .sort((a, b) => b.ageDays - a.ageDays);
  /**
   * The full count, kept apart from the rows.
   *
   * The scorecard reported `delayedJobs.length` while delayedJobs was already
   * sliced for the table below it, so the headline read "8 aging 3+ days"
   * whether eight jobs were stuck or eighty — and the worse the backlog got the
   * more reassuring the number looked, because it stopped moving.
   */
  const delayedJobs = agingJobs.slice(0, 8);

  const approvalDelays = approvalDelayJobs.map((j) => ({
    ...j,
    daysPending: Math.floor((nowTs.getTime() - j.updatedAt.getTime()) / 86400000),
  }));

  // Tech perf
  const techPerfMap = new Map<
    string,
    {
      name: string;
      role: string;
      total: number;
      completed: number;
      turnaroundSum: number;
      turnaroundCount: number;
      revenue: number;
    }
  >();
  for (const job of periodJobs) {
    if (!job.assignedTo) continue;
    const e = techPerfMap.get(job.assignedTo.id) ?? {
      name: job.assignedTo.name,
      role: job.assignedTo.role,
      total: 0,
      completed: 0,
      turnaroundSum: 0,
      turnaroundCount: 0,
      revenue: 0,
    };
    e.total += 1;
    // Delivered counts as finished, as everywhere else (finding 100).
    if (isCompletedJobStatus(job.status)) {
      e.completed += 1;
      if (job.completedAt) {
        e.turnaroundSum += (job.completedAt.getTime() - job.receivedAt.getTime()) / 36e5;
        e.turnaroundCount += 1;
      }
      const bill = getClientBill(job);
      if (typeof bill === "number") e.revenue += bill;
    }
    techPerfMap.set(job.assignedTo.id, e);
  }
  const techPerf = [...techPerfMap.values()]
    .map((t) => ({
      ...t,
      completionRate: t.total > 0 ? (t.completed / t.total) * 100 : 0,
      avgTurnaround: t.turnaroundCount > 0 ? t.turnaroundSum / t.turnaroundCount : 0,
    }))
    .sort((a, b) => b.total - a.total);

  // Revenue channels
  const posSalesTotal = received.pos;
  const invoicesPaidTotal = received.otherInvoices;
  const totalAllChannels = figures.moneyReceived;
  const moneyInPrev = prevFigures.moneyReceived;
  const moneyInChangePct = moneyInPrev > 0 ? Math.round(((totalAllChannels - moneyInPrev) / moneyInPrev) * 100) : null;
  const expensesTotal = figures.expenses;
  const bankChargesTotal = figures.bankCharges;
  const cogsTotal = figures.costOfGoods;
  const vatTotal = figures.vatCollected;

  // P&L derived
  const grossProfit = figures.grossProfit;
  const revenueExVat = totalAllChannels - vatTotal;
  const grossMarginPct = revenueExVat > 0 ? Math.round((grossProfit / revenueExVat) * 100) : 0;
  const netProfit = figures.netProfit;

  // YTD P&L
  const ytdRevenue = ytdFigures.moneyReceived;
  const ytdExpensesTotal = ytdFigures.expenses;
  const ytdBankChargesTotal = ytdFigures.bankCharges;
  const ytdCashOutExternal = ytdFigures.technicianCost;
  const ytdCogsTotal = ytdFigures.costOfGoods;
  const ytdVatTotal = ytdFigures.vatCollected;
  const ytdGrossProfit = ytdFigures.grossProfit;
  const ytdNetProfit = ytdFigures.netProfit;

  // 6-month revenue sparkline (monthly buckets)
  const sparklineMonths = Array.from({ length: 6 }, (_, i) => {
    const start = startOfMonthIn(trendNow, tz, i - 5);
    return {
      label: start.toLocaleString("en-GB", { month: "short", timeZone: tz }),
      start,
      end: endOfMonthIn(trendNow, tz, i - 5),
      revenue: 0,
    };
  });
  for (const m of sparklineMonths) m.revenue = sparklineMoney.get(sparklineKey(m.start))?.total ?? 0;

  // Avg job value + repeat client rate
  const avgJobValue = completedSelected.length > 0 ? Math.round(revenueSelected / completedSelected.length) : 0;
  const uniqueClientsCount = uniquePeriodClientIds.length;

  // Quotation pipeline
  const quotationCountMap = new Map<string, number>();
  for (const row of quotationsByStatus) quotationCountMap.set(row.status, row._count.status);
  // Accepted out of the quotations a client received; drafts are not counted
  // (lib/reports/quote-acceptance.ts).
  const quotes = quoteAcceptance(quotationCountMap);
  const quotationsSent = quotes.sent;
  const quotationsApproved = quotes.accepted;
  const quotationsExpired = quotes.expired;
  const quotationConversionPct = quotes.ratePct ?? 0;

  // Staff revenue: jobs, shop sales and invoice payments, each credited to its
  // person (lib/targets/person-revenue.ts), the same figures as Targets.
  const byPerson = await loadRevenueByPerson({ orgId, baseCurrency: currency, range: selectedRange, branchId: branch.branchId });
  const staffRevenueMap = new Map<
    string,
    { name: string; repairRev: number; posRev: number; invoiceRev: number; total: number; target: number }
  >();
  for (const [userId, r] of byPerson.people) {
    staffRevenueMap.set(userId, { name: r.name, repairRev: r.repair, posRev: r.pos, invoiceRev: r.invoice, total: r.total, target: 0 });
  }
  const periodTargets = revenueTargetsForPeriod(salesTargetsForPeriod, selectedMonthString);
  for (const [userId, target] of periodTargets.byUser) {
    const e = staffRevenueMap.get(userId);
    if (e) e.target = target;
  }
  const staffRevRows = [...staffRevenueMap.values()].sort((a, b) => b.total - a.total);
  // Money that names nobody, so the table adds up to money in (AK1h).
  const creditedSum = (pick: (r: (typeof staffRevRows)[number]) => number) => staffRevRows.reduce((sum, r) => sum + pick(r), 0);
  const notCredited = {
    name: "Not credited to anyone",
    repairRev: Math.max(0, received.repairs - creditedSum((r) => r.repairRev)),
    posRev: Math.max(0, received.pos - creditedSum((r) => r.posRev)),
    invoiceRev: Math.max(0, received.otherInvoices - creditedSum((r) => r.invoiceRev)),
    total: 0,
    target: 0,
  };
  notCredited.total = notCredited.repairRev + notCredited.posRev + notCredited.invoiceRev;
  const staffRevTableRows = notCredited.total > 0 && staffRevRows.length > 0 ? [...staffRevRows, notCredited] : staffRevRows;
  const teamTargetRevenue = periodTargets.team;
  // Measured on revenue (money received less refunds), as every target is.
  const teamTargetPct = percentOfTarget(byPerson.total, teamTargetRevenue);

  // Device insights
  const deviceMap = new Map<string, { total: number; completed: number; revenue: number }>();
  for (const job of periodJobs) {
    const d = deviceLabel[job.deviceType] ?? job.deviceType;
    const e = deviceMap.get(d) ?? { total: 0, completed: 0, revenue: 0 };
    e.total += 1;
    // Delivered counts as finished, as everywhere else (finding 100).
    if (isCompletedJobStatus(job.status)) {
      e.completed += 1;
      const b = getClientBill(job);
      if (typeof b === "number") e.revenue += b;
    }
    deviceMap.set(d, e);
  }
  const deviceRows = [...deviceMap.entries()]
    .map(([device, v]) => ({
      device,
      ...v,
      completionRate: v.total > 0 ? (v.completed / v.total) * 100 : 0,
    }))
    .sort((a, b) => b.total - a.total);

  const payablesOutstanding = payables.bills.total;

  // Leads
  const leadCountMap = new Map<string, number>();
  for (const row of leadFunnel) leadCountMap.set(row.status, row._count.status);
  const totalLeads = [...leadCountMap.values()].reduce((s, v) => s + v, 0);
  const wonLeads = leadCountMap.get("WON") ?? 0;
  const leadConversion = totalLeads > 0 ? Math.round((wonLeads / totalLeads) * 100) : 0;

  // Export items per tab — permission-gated
  const businessExports = !can.exportData(user) ? [] : [
    ...(can.runFinancialReports(user) ? [{ title: "Expenses", caption: "Expenses paid this period, and unpaid ones recorded in it", href: `/api/reports/export?type=expenses&month=${selectedMonthString}${keepBranch}` }] : []),
    ...(can.approveInvoices(user) ? [{ title: "Invoices", caption: "All invoices issued this period", href: `/api/reports/export?type=invoices&month=${selectedMonthString}${keepBranch}` }] : []),
  ];
  const operationsExports = !can.exportData(user) ? [] : [
    { title: "Open jobs by age", caption: "Open jobs by stage and how long they have been open", href: `/api/reports/export?type=pipeline-aging${keepBranch}` },
    ...(tradeJobs ? [] : [{ title: "Device types", caption: "Jobs finished, money and time taken for each device type", href: `/api/reports/export?type=device-performance&month=${selectedMonthString}${keepBranch}` }]),
    ...(can.runFinancialReports(user) ? [{ title: `Money left on ${sw.works}`, caption: `What each job was billed and what the ${sw.worker} cost`, href: `/api/reports/export?type=revenue-variance&month=${selectedMonthString}${keepBranch}` }] : []),
    ...(can.reviewExternalBills(user) ? [{ title: tradeJobs ? "Outside partner pay" : "Outside technician pay", caption: tradeJobs ? "What outside partners are owed and have been paid" : "What outside technicians are owed and have been paid", href: `/api/reports/export?type=external-payouts${keepBranch}` }] : []),
    ...(can.manageBuying(user) ? [{ title: "Stock levels", caption: "Every stock item with how many are left", href: `/api/reports/export?type=inventory-stock` }] : []),
  ];
  const commercialExports = !can.exportData(user) ? [] : [
    ...(can.viewAllSales(user) ? [{ title: "Shop sales", caption: "Paid shop sales this period", href: `/api/reports/export?type=pos-sales&month=${selectedMonthString}${keepBranch}` }] : []),
    ...(can.viewAllSales(user) ? [{ title: "Sales by person", caption: "Money brought in by each person, with targets", href: `/api/reports/export?type=staff-sales&month=${selectedMonthString}${keepBranch}` }] : []),
    ...(can.viewAllSales(user) || can.createLeads(user) ? [{ title: "Leads", caption: "All leads with their stage and expected value", href: `/api/reports/export?type=leads${keepBranch}` }] : []),
  ];
  const teamExports = !can.exportData(user) ? [] : [
    { title: `Work by each ${sw.worker}`, caption: "Jobs given in this period and how many were finished", href: `/api/reports/export?type=technician-performance&month=${selectedMonthString}${keepBranch}` },
  ];

  // The finished-jobs list, limited to the days this page counted: the first
  // and last day of the period in the business's calendar.
  const dayKey = (at: Date) => {
    const d = calendarDateIn(at, tz);
    return `${monthLabel(d.year, d.month)}-${String(d.day).padStart(2, "0")}`;
  };
  const finishedJobsHref = `/jobs?status=COMPLETED&dateField=completedAt&from=${dayKey(selectedRange.start)}&to=${dayKey(selectedRange.end)}`;

  // Tab nav helper
  const tabHref = (t: string) =>
    `/reports?period=${period}&${period === "year" ? `year=${selectedYear}` : `month=${selectedMonthString}`}&tab=${t}${keepBranch}`;

  const TABS = [
    { key: "business",    label: "Money" },
    { key: "operations",  label: tradeJobs ? "Jobs" : "Repairs" },
    { key: "commercial",  label: "Sales" },
    { key: "team",        label: "Team" },
  ] as const;

  const turnaroundLabel = (hrs: number) => {
    const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
    if (hrs < 24) return plural(Math.round(hrs), "hour");
    // "2.5 days", not "2 days 12 hrs", which ran out of its card (AK1e).
    const d = Math.round((hrs / 24) * 10) / 10;
    return `${d} ${d === 1 ? "day" : "days"}`;
  };

  const tabExports = tab === "business" ? businessExports : tab === "operations" ? operationsExports : tab === "commercial" ? commercialExports : teamExports;

  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  const netMarginPct = totalAllChannels > 0 ? Math.round((netProfit / totalAllChannels) * 100) : 0;
  const quoteWord = quotationConversionPct >= 60 ? "strong" : quotationConversionPct >= 40 ? "fair" : "low";
  const moneyInNote =
    moneyInChangePct === null
      ? `${sw.Works}, shop sales and invoices`
      : moneyInChangePct === 0
        ? "Same as the period before"
        : `${moneyInChangePct > 0 ? "Up" : "Down"} ${Math.abs(moneyInChangePct)}% on the period before`;
  const hideBelowXl = "hidden xl:table-cell";

  return (
    <div className="space-y-4">
      {/* ── Toolbar: period, month and this tab's files in one row; the four tabs under it ── */}
      <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)]">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <div className="flex h-9 items-stretch rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-0.5 max-sm:h-10">
            <Link
              href={`/reports?period=month&month=${selectedMonthString}&tab=${tab}${keepBranch}`}
              aria-current={period === "month" ? "page" : undefined}
              className={`flex items-center rounded-md px-3 text-[0.75rem] font-semibold transition max-sm:!min-h-0 ${period === "month" ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
            >
              Month
            </Link>
            <Link
              href={`/reports?period=year&year=${selectedYear}&tab=${tab}${keepBranch}`}
              aria-current={period === "year" ? "page" : undefined}
              className={`flex items-center rounded-md px-3 text-[0.75rem] font-semibold transition max-sm:!min-h-0 ${period === "year" ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
            >
              Year
            </Link>
          </div>
          <MonthSelectForm
            options={selectableMonths}
            name={period === "year" ? "year" : "month"}
            value={period === "year" ? String(selectedYear) : selectedMonthString}
            hiddenFields={branchView.picked ? { period, tab, branch: branchView.picked } : { period, tab }}
            className="max-sm:order-last max-sm:basis-full"
          />
          {branchView.showPicker ? (
            <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:order-last max-sm:basis-full" />
          ) : branchView.showLimitNote && branchView.branchName ? (
            <BranchNote name={branchView.branchName} />
          ) : null}
          <div className="ml-auto">
            <DownloadMenu items={tabExports} />
          </div>
        </div>
        <nav aria-label="Report sections" className="flex flex-wrap items-center gap-x-0.5 border-t border-[var(--line)] px-2">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={tabHref(t.key)}
              aria-current={tab === t.key ? "page" : undefined}
              className={`relative inline-flex items-center whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
                tab === t.key
                  ? "text-[var(--ink)] after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </div>

      {/* Each tab is four figures and one table. Everything else waits under
          "More detail", so the page answers its main question on one screen. */}

      {tab === "business" && (
        <>
          <Figures
            items={[
              { label: "Money in", value: formatMoneyCompact(totalAllChannels, currency), href: "/finance", sub: moneyInNote },
              { label: "Money out", value: formatMoneyCompact(totalAllChannels - netProfit, currency), sub: vatTotal !== 0 ? "Costs, expenses and VAT owed" : "Costs and expenses" },
              {
                label: "Profit",
                value: formatMoneyCompact(netProfit, currency),
                loss: netProfit < 0,
                href: "/finance/reports/pl",
                // The profit's own share of money in: the caption used to be the
                // margin after direct costs, 100% over a profit of 18% (AK1a).
                sub: netProfit < 0 ? "More went out than came in" : `${netMarginPct}% of money in`,
              },
              {
                label: "Owed to you",
                value: formatMoneyCompact(receivables.total, currency),
                href: "/documents/invoices",
                sub: receivables.invoiceCount + receivables.saleCount === 0 ? "Nothing is unpaid" : `${receivables.invoiceCount + receivables.saleCount} unpaid`,
              },
            ]}
          />

          <section className={cardClass}>
            <CardHead aside={<Link href="/finance/reports/pl" className={headLinkClass}>Full profit and loss</Link>}>
              Where the money went
            </CardHead>
            {(() => {
              type PlRow = {
                key: string;
                label: string;
                hint?: string;
                period: number;
                ytd: number;
                kind: "negative" | "subtotal" | "total";
              };
              const plRows: PlRow[] = [
                { key: "revenue", label: "Money in", hint: `${sw.Works}, shop sales and invoices, less refunds`, period: totalAllChannels, ytd: ytdRevenue, kind: "subtotal" },
                ...(vatTotal !== 0 || ytdVatTotal !== 0
                  ? [{ key: "vat", label: "VAT owed to the tax office", hint: "The VAT inside money in; not yours to keep", period: vatTotal, ytd: ytdVatTotal, kind: "negative" } as PlRow]
                  : []),
                ...(cashOutExternal > 0 || ytdCashOutExternal > 0
                  ? [{ key: "externalCost", label: tradeJobs ? "Outside work" : "External repairs", period: cashOutExternal, ytd: ytdCashOutExternal, kind: "negative" } as PlRow]
                  : []),
                ...(cogsTotal > 0 || ytdCogsTotal > 0
                  ? [{ key: "cogs", label: "Cost of goods sold", hint: "What the stock you sold cost you", period: cogsTotal, ytd: ytdCogsTotal, kind: "negative" } as PlRow]
                  : []),
                { key: "grossProfit", label: "Left after direct costs", hint: vatTotal !== 0 || ytdVatTotal !== 0 ? `${grossMarginPct}% of money in less VAT` : `${grossMarginPct}% of money in`, period: grossProfit, ytd: ytdGrossProfit, kind: "subtotal" },
                ...(expensesTotal > 0 || ytdExpensesTotal > 0
                  ? [{ key: "expenses", label: "Expenses", period: expensesTotal, ytd: ytdExpensesTotal, kind: "negative" } as PlRow]
                  : []),
                ...(bankChargesTotal > 0 || ytdBankChargesTotal > 0
                  ? [{ key: "bankCharges", label: "Bank and transfer charges", hint: "Fees on payments to suppliers", period: bankChargesTotal, ytd: ytdBankChargesTotal, kind: "negative" } as PlRow]
                  : []),
                { key: "netProfit", label: "Profit", hint: "Money in less every cost", period: netProfit, ytd: ytdNetProfit, kind: "total" },
              ];
              const yearSoFarLabel = `${new Date().getFullYear()} so far`;

              /**
               * Costs are marked by the minus sign, not by being red. Loss keeps
               * its red, because a negative figure on a subtotal or on Profit is
               * the one thing on this table that needs to be seen at once.
               */
              function amountCell(row: PlRow, value: number) {
                if (row.kind === "negative") {
                  return (
                    <span className="tabular-nums text-[var(--ink-muted)]">
                      &minus; {formatMoneyCompact(value, currency)}
                    </span>
                  );
                }
                const weight = row.kind === "total" ? "font-black" : "font-bold";
                const ink = value < 0 ? lossText : "text-[var(--ink)]";
                // One minus sign on the page: a loss prints "− UGX 505K", as the
                // cost lines do, not "-UGX 505K" (AK1c).
                return <span className={`${weight} tabular-nums ${ink}`}>{value < 0 ? "− " : ""}{formatMoneyCompact(Math.abs(value), currency)}</span>;
              }

              return (
                <DataTable
                  frameless
                  rows={plRows}
                  getRowKey={(row) => row.key}
                  rowClassName={(row) =>
                    row.kind === "subtotal" && row.key !== "revenue"
                      ? "bg-[var(--panel-strong)]/50"
                      : row.kind === "total"
                        ? "border-t-2 border-[var(--line)]"
                        : undefined
                  }
                  renderMobileCard={(row) => (
                    <div className={`px-4 py-3 ${row.kind === "subtotal" && row.key !== "revenue" ? "bg-[var(--panel-strong)]/50" : ""}`}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className={`min-w-0 text-[0.875rem] ${row.kind === "negative" ? "text-[var(--ink-muted)]" : "font-semibold text-[var(--ink)]"}`}>{row.label}</p>
                        <p className="shrink-0 whitespace-nowrap text-[0.875rem]">{amountCell(row, row.period)}</p>
                      </div>
                      {row.hint || period !== "year" ? (
                        <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem] text-[var(--ink-muted)]">
                          <p className="min-w-0">{row.hint ?? ""}</p>
                          {period !== "year" ? (
                            <p className="shrink-0 whitespace-nowrap tabular-nums">
                              {yearSoFarLabel}: {row.kind === "negative" || row.ytd < 0 ? "− " : ""}{formatMoneyCompact(Math.abs(row.ytd), currency)}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  )}
                  columns={[
                    {
                      key: "label",
                      header: "Line",
                      cell: (row) => (
                        <>
                          <p className={`${row.kind === "negative" ? "text-[var(--ink-muted)]" : "font-bold text-[var(--ink)]"}`}>{row.label}</p>
                          {row.hint ? <p className="text-[0.75rem] text-[var(--ink-muted)]">{row.hint}</p> : null}
                        </>
                      ),
                    },
                    /**
                     * Each line as a share of money in, drawn, so the shape is
                     * seen before the figures are read. Everything is scaled
                     * against money in, so bars compare down the column.
                     */
                    {
                      key: "share",
                      header: "Share of money in",
                      className: "w-40",
                      cell: (row) => {
                        if (totalAllChannels <= 0 || row.key === "revenue") return null;
                        const pct = Math.min(100, (Math.abs(row.period) / totalAllChannels) * 100);
                        if (pct <= 0) return <span className="text-[0.75rem] text-[var(--ink-muted)]">—</span>;
                        const cost = row.kind === "negative";
                        return (
                          <span className="flex items-center gap-2">
                            <span className="block h-1.5 w-full overflow-hidden rounded-full bg-[var(--panel-strong)] ring-1 ring-inset ring-[var(--line)]">
                              <span
                                className={`block h-full rounded-full ${cost ? "bg-[var(--ink-muted)]/60" : row.period < 0 ? "bg-red-500" : "bg-[var(--accent)]"}`}
                                style={{ width: `${Math.max(3, pct)}%` }}
                              />
                            </span>
                            <span className="w-9 shrink-0 text-right text-[0.6875rem] tabular-nums text-[var(--ink-muted)]">
                              {Math.round(pct)}%
                            </span>
                          </span>
                        );
                      },
                    },
                    {
                      key: "period",
                      header: periodLabel,
                      align: "right",
                      className: "w-32 whitespace-nowrap tabular-nums",
                      cell: (row) => amountCell(row, row.period),
                    },
                    // A whole year beside "this year so far" is the same column twice.
                    ...(period === "year" ? [] : [{
                      key: "ytd",
                      header: yearSoFarLabel,
                      align: "right" as const,
                      className: "w-32 whitespace-nowrap tabular-nums",
                      cell: (row: (typeof plRows)[number]) => amountCell(row, row.ytd),
                    }]),
                  ]}
                />
              );
            })()}
          </section>

          <MoreDetail>
            {teamTargetRevenue > 0 && (
              <section className={cardClass}>
                <CardHead
                  aside={
                    <StatusBadge tone={teamTargetPct !== null && teamTargetPct >= 100 ? "success" : teamTargetPct !== null && teamTargetPct >= 80 ? "warning" : "danger"}>
                      {teamTargetPct ?? 0}%
                    </StatusBadge>
                  }
                >
                  Money in against target
                </CardHead>
                <div className="space-y-1.5 px-4 py-3">
                  <div className="flex justify-between gap-3 text-[0.8125rem] text-[var(--ink-muted)]">
                    <span className="tabular-nums">{formatMoneyCompact(totalAllChannels, currency)} in</span>
                    <span className="tabular-nums">Target: {formatMoneyCompact(teamTargetRevenue, currency)}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--panel-strong)]">
                    <div
                      className={`h-full rounded-full ${(teamTargetPct ?? 0) >= 100 ? "bg-emerald-500" : (teamTargetPct ?? 0) >= 80 ? "bg-amber-500" : "bg-red-500"}`}
                      style={{ width: `${barWidthPct(teamTargetPct)}%` }}
                    />
                  </div>
                  {(teamTargetPct ?? 0) < 100 && (
                    <p className="text-[0.8125rem] tabular-nums text-[var(--ink-muted)]">
                      {formatMoneyCompact(Math.max(0, teamTargetRevenue - totalAllChannels), currency)} to go
                    </p>
                  )}
                </div>
              </section>
            )}
            <section className={cardClass}>
              <CardHead>You owe suppliers</CardHead>
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
                <p className="text-[1.125rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(payablesOutstanding, currency)}</p>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem] font-semibold">
                  {canFollow("/inventory/supplier-bills", user) ? <Link href="/inventory/supplier-bills" className="text-[var(--accent)] hover:underline">Supplier bills</Link> : null}
                  <Link href="/finance/reports/balance-sheet" className="text-[var(--accent)] hover:underline">Balance sheet</Link>
                  <Link href="/finance/bank" className="text-[var(--accent)] hover:underline">Bank accounts</Link>
                </div>
              </div>
            </section>
          </MoreDetail>
        </>
      )}

      {tab === "operations" && (
        <>
          <Figures
            items={[
              {
                label: "Jobs finished",
                value: completedSelected.length,
                href: finishedJobsHref,
                sub: completedPrev.length > 0 ? `${Math.abs(completedSelected.length - completedPrev.length)} ${completedSelected.length >= completedPrev.length ? "more" : "fewer"} than the period before` : "In this period",
              },
              {
                label: tradeJobs ? "Money from jobs" : "Money from repairs",
                value: formatMoneyCompact(revenueSelected, currency),
                sub: avgJobValue > 0 ? `About ${formatMoneyCompact(avgJobValue, currency)} a job` : "No finished jobs yet",
              },
              {
                label: "Jobs in progress",
                value: openJobs.length,
                href: `/jobs?status=${OPEN_JOB_STATUSES.join(",")}`,
                sub: agingJobs.length > 0 ? `${agingJobs.length} open more than 3 days` : "None open more than 3 days",
                note: agingJobs.length > 0 ? <ToneNote tone={agingJobs.length >= 5 ? "critical" : "serious"}>{agingJobs.length} open more than 3 days</ToneNote> : undefined,
                tone: agingJobs.length >= 5 ? "crit" : agingJobs.length > 0 ? "warn" : undefined,
              },
              { label: "Usual time to finish", value: avgTurnaround > 0 ? turnaroundLabel(avgTurnaround) : "—", sub: "Jobs finished in the last 12 months" },
            ]}
          />

          <section className={cardClass}>
            <CardHead aside={<Link href="/jobs" className={headLinkClass}>All jobs</Link>}>
              Jobs open more than 3 days{agingJobs.length > delayedJobs.length ? `, oldest ${delayedJobs.length} of ${agingJobs.length}` : ""}
            </CardHead>
            <DataTable
              frameless
              dense
              rows={delayedJobs}
              getRowKey={(job) => job.id}
              empty="No job has been open more than 3 days."
              renderMobileCard={(job) => (
                <div className="px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="mono min-w-0 text-[0.875rem] font-semibold text-[var(--ink)] hover:underline">{docNo(job.jobNumber)}</Link>
                    <StatusBadge tone={job.ageDays >= 8 ? "danger" : "warning"}>{days(job.ageDays)}</StatusBadge>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{statusLabel[normalizeJobStatus(job.status as JobStatus)]}</p>
                </div>
              )}
              columns={[
                {
                  key: "job",
                  header: "Job",
                  cell: (job) => (
                    <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="mono font-semibold text-[var(--ink)] hover:underline">{docNo(job.jobNumber)}</Link>
                  ),
                },
                {
                  key: "status",
                  header: "Stage",
                  className: "text-[var(--ink-muted)]",
                  cell: (job) => statusLabel[normalizeJobStatus(job.status as JobStatus)],
                },
                {
                  key: "age",
                  header: "Open for",
                  align: "right",
                  cell: (job) => <StatusBadge tone={job.ageDays >= 8 ? "danger" : "warning"}>{days(job.ageDays)}</StatusBadge>,
                },
              ]}
            />
          </section>

          <MoreDetail>
            <section className={cardClass}>
              <CardHead>Jobs by stage now</CardHead>
              <DataTable
                frameless
                dense
                rows={statusData}
                getRowKey={(s) => s.key}
                renderMobileCard={(s) => (
                  <Link href={`/jobs?status=${s.key}`} className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--panel-strong)]">
                    <span className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)]">{s.name}</span>
                    <span className="shrink-0 text-[0.875rem] font-bold tabular-nums text-[var(--ink)]">{s.value}</span>
                  </Link>
                )}
                columns={[
                  {
                    key: "stage",
                    header: "Stage",
                    cell: (s) => <Link href={`/jobs?status=${s.key}`} className="font-medium text-[var(--ink)] hover:underline">{s.name}</Link>,
                  },
                  { key: "jobs", header: "Jobs", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (s) => s.value },
                ]}
              />
            </section>
            {/* Device types are repair's alone: a trade's jobs are all Other. */}
            {tradeJobs ? null : (
            <section className={cardClass}>
              <CardHead>Device types</CardHead>
              <DataTable
                frameless
                dense
                rows={deviceRows}
                getRowKey={(row) => row.device}
                empty="No jobs in this period."
                renderMobileCard={(row) => (
                  <div className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)]">{row.device}</p>
                      <p className="shrink-0 whitespace-nowrap text-[0.875rem] font-bold tabular-nums text-[var(--ink)]">{row.revenue > 0 ? formatMoneyCompact(row.revenue, currency) : "—"}</p>
                    </div>
                    <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                      {row.total} {row.total === 1 ? "job" : "jobs"}, {row.completed} finished ({Math.round(row.completionRate)}%)
                    </p>
                  </div>
                )}
                columns={[
                  { key: "device", header: "Device", className: "font-medium text-[var(--ink)]", cell: (row) => row.device },
                  { key: "total", header: "Jobs", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (row) => row.total },
                  { key: "done", header: "Finished", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (row) => row.completed },
                  { key: "rate", header: "Share finished", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (row) => `${Math.round(row.completionRate)}%` },
                  { key: "revenue", header: "Money", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (row) => (row.revenue > 0 ? formatMoneyCompact(row.revenue, currency) : "—") },
                ]}
              />
            </section>
            )}
          </MoreDetail>
        </>
      )}

      {tab === "commercial" && (
        <>
          <Figures
            items={[
              { label: "Shop sales", value: formatMoneyCompact(posSalesTotal, currency), href: "/pos", sub: `${salesByPeriod.length} ${salesByPeriod.length === 1 ? "sale" : "sales"} in this period` },
              {
                label: "New clients",
                value: newClientsCount,
                href: "/clients",
                // Added in the period; the clients served are a different group, so they
                // are counted as such (AK1f).
                sub: uniqueClientsCount > 0 ? `${uniqueClientsCount} served, ${returningClientRows.length} of them before` : "Added in this period",
              },
              {
                label: "Leads won",
                value: totalLeads > 0 ? `${leadConversion}%` : "—",
                href: "/sales/leads",
                sub: totalLeads > 0 ? `${wonLeads} won of ${totalLeads} ${totalLeads === 1 ? "lead" : "leads"}` : "No leads yet",
                note: totalLeads > 0 ? <ToneNote tone={rateTone(leadConversion, 50, 25)}>{wonLeads} won of {totalLeads} {totalLeads === 1 ? "lead" : "leads"}</ToneNote> : undefined,
              },
              {
                label: "Quotes accepted",
                value: quotationsApproved,
                href: "/documents/quotations",
                sub: quotationsSent > 0 ? `${quotationConversionPct}% of quotes sent` : "No quotes sent in this period",
              },
            ]}
          />

          <section className={cardClass}>
            <CardHead aside={teamTargetRevenue > 0 ? <span className="font-normal tabular-nums text-[var(--ink-muted)]">Team target: {formatMoneyCompact(teamTargetRevenue, currency)}</span> : null}>
              Money brought in by each person
            </CardHead>
            {(() => {
              const ofTarget = (row: (typeof staffRevRows)[number]) => {
                const pct = percentOfTarget(row.total, row.target);
                return pct !== null ? (
                  <StatusBadge tone={pct >= 100 ? "success" : "warning"} className="tabular-nums">
                    <span aria-hidden>{pct >= 100 ? "✓" : "↓"}</span>
                    <span className="sr-only">{pct >= 100 ? "Target met, " : "Below target, "}</span>
                    {pct}%
                  </StatusBadge>
                ) : (
                  <span className="text-[0.75rem] text-[var(--ink-muted)]">—</span>
                );
              };
              return (
                <DataTable
                  frameless
                  dense
                  rows={staffRevTableRows}
                  getRowKey={(row) => row.name}
                  empty="Nobody has brought in money in this period yet."
                  renderMobileCard={(row) => (
                    <div className="px-4 py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{row.name}</p>
                        <p className="shrink-0 whitespace-nowrap text-[0.875rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(row.total, currency)}</p>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem] text-[var(--ink-muted)]">
                        <p className="min-w-0 tabular-nums">{sw.Works} {formatMoneyCompact(row.repairRev, currency)}, shop sales {formatMoneyCompact(row.posRev, currency)}, invoices {formatMoneyCompact(row.invoiceRev, currency)}</p>
                        {row.target > 0 ? <span className="shrink-0">{ofTarget(row)}</span> : null}
                      </div>
                    </div>
                  )}
                  columns={[
                    { key: "name", header: "Name", className: "font-medium text-[var(--ink)]", cell: (row) => row.name },
                    { key: "repairs", header: tradeJobs ? "Jobs" : "Repairs", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (row) => formatMoneyCompact(row.repairRev, currency) },
                    { key: "pos", header: "Shop sales", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (row) => formatMoneyCompact(row.posRev, currency) },
                    { key: "invoices", header: "Invoices", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (row) => formatMoneyCompact(row.invoiceRev, currency) },
                    { key: "total", header: "Total", align: "right", className: "whitespace-nowrap tabular-nums font-semibold text-[var(--ink)]", cell: (row) => formatMoneyCompact(row.total, currency) },
                    { key: "target", header: "Target", align: "right", className: `${hideBelowXl} whitespace-nowrap tabular-nums text-[var(--ink-muted)]`, headerClassName: hideBelowXl, cell: (row) => (row.target > 0 ? formatMoneyCompact(row.target, currency) : "—") },
                    { key: "pct", header: "Of target", align: "right", cell: (row) => ofTarget(row) },
                  ]}
                />
              );
            })()}
          </section>

          <MoreDetail>
            <section className={cardClass}>
              <CardHead>Leads by stage, all time</CardHead>
              {totalLeads > 0 ? (
                <DataTable
                  frameless
                  dense
                  rows={LEAD_STAGES.map((stage) => ({ ...stage, count: leadCountMap.get(stage.key) ?? 0 }))}
                  getRowKey={(stage) => stage.key}
                  renderMobileCard={(stage) => (
                    <Link href={`/sales?tab=leads&status=${stage.key}`} className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--panel-strong)]">
                      <span className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)]">{stage.label}</span>
                      <span className="shrink-0 text-[0.875rem] font-bold tabular-nums text-[var(--ink)]">{stage.count}</span>
                    </Link>
                  )}
                  columns={[
                    {
                      key: "stage",
                      header: "Stage",
                      cell: (stage) => <Link href={`/sales?tab=leads&status=${stage.key}`} className="font-medium text-[var(--ink)] hover:underline">{stage.label}</Link>,
                    },
                    { key: "leads", header: "Leads", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (stage) => stage.count },
                  ]}
                />
              ) : (
                <p className="px-4 py-8 text-center text-[0.8125rem] text-[var(--ink-muted)]">No leads recorded yet.</p>
              )}
            </section>
            <section className={cardClass}>
              <CardHead>Quotes in this period</CardHead>
              <FactRows
                items={[
                  { label: "Sent", value: quotationsSent },
                  { label: "Accepted", value: quotationsApproved },
                  { label: "Expired", value: quotationsExpired },
                  {
                    label: "Accepted of sent",
                    value: quotes.ratePct === null ? "—" : `${quotationConversionPct}%`,
                    note: quotes.ratePct === null ? undefined : <ToneNote tone={rateTone(quotationConversionPct, 60, 40)}>{quoteWord}</ToneNote>,
                  },
                ]}
              />
            </section>
          </MoreDetail>
        </>
      )}

      {tab === "team" && (
        <>
          <Figures
            items={[
              { label: "People with jobs", value: techPerf.length, href: "/technicians", sub: techPerf.length > 0 ? `Most jobs: ${techPerf[0].name}` : "Nobody was given a job" },
              { label: "Jobs given out", value: techPerf.reduce((sum, t) => sum + t.total, 0), sub: "In this period" },
              {
                label: "Jobs finished",
                value: techPerf.reduce((sum, t) => sum + t.completed, 0),
                sub: techPerf.length > 0 ? `${techPerf.filter((t) => t.completionRate >= 80).length} of ${techPerf.length} finished 80% or more of their jobs` : "In this period",
              },
              {
                label: "Waiting on a client",
                value: approvalDelays.length,
                href: "/jobs?status=AWAITING_APPROVAL",
                sub: approvalDelays.length > 0 ? "Need the client's yes" : "No job is waiting",
              },
            ]}
          />

          <section className={cardClass}>
            <CardHead>Work by each person</CardHead>
            {(() => {
              const finishedShare = (t: (typeof techPerf)[number]) => (
                <StatusBadge tone={t.completionRate >= 80 ? "success" : t.completionRate >= 50 ? "warning" : "danger"} className="tabular-nums">
                  <span aria-hidden>{t.completionRate >= 80 ? "✓" : t.completionRate >= 50 ? "~" : "↓"}</span>
                  <span className="sr-only">{t.completionRate >= 80 ? "On track, " : t.completionRate >= 50 ? "Mixed, " : "Behind, "}</span>
                  {Math.round(t.completionRate)}%
                </StatusBadge>
              );
              const roleWord = (t: (typeof techPerf)[number]) => (t.role === "TECHNICIAN_EXTERNAL" ? "Outside" : "In-house");
              return (
                <DataTable
                  frameless
                  dense
                  rows={techPerf}
                  getRowKey={(t) => t.name}
                  empty="Nobody was given a job in this period."
                  renderMobileCard={(t) => (
                    <div className="px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{t.name}</p>
                        <span className="shrink-0">{finishedShare(t)}</span>
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem] text-[var(--ink-muted)]">
                        <p className="min-w-0 tabular-nums">{roleWord(t)}, {t.total} given, {t.completed} finished</p>
                        <p className="shrink-0 whitespace-nowrap tabular-nums">{t.revenue > 0 ? formatMoneyCompact(t.revenue, currency) : "—"}</p>
                      </div>
                    </div>
                  )}
                  columns={[
                    { key: "name", header: "Name", className: "font-medium text-[var(--ink)]", cell: (t) => t.name },
                    { key: "role", header: "Works", className: `${hideBelowXl} text-[var(--ink-muted)]`, headerClassName: hideBelowXl, cell: (t) => roleWord(t) },
                    { key: "total", header: "Jobs given", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (t) => t.total },
                    { key: "done", header: "Finished", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (t) => t.completed },
                    { key: "rate", header: "Share finished", align: "right", cell: (t) => finishedShare(t) },
                    { key: "avgTime", header: "Usual time", align: "right", className: `${hideBelowXl} whitespace-nowrap tabular-nums text-[var(--ink-muted)]`, headerClassName: hideBelowXl, cell: (t) => (t.avgTurnaround > 0 ? turnaroundLabel(t.avgTurnaround) : "—") },
                    { key: "revenue", header: "Money", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (t) => (t.revenue > 0 ? formatMoneyCompact(t.revenue, currency) : "—") },
                  ]}
                />
              );
            })()}
          </section>

          {approvalDelays.length > 0 ? (
            <MoreDetail>
              <section className={cardClass}>
                <CardHead aside={<Link href="/jobs?status=AWAITING_APPROVAL" className={headLinkClass}>Open these jobs</Link>}>
                  Waiting for the client to say yes
                </CardHead>
                <DataTable
                  frameless
                  dense
                  rows={approvalDelays}
                  getRowKey={(job) => job.id}
                  renderMobileCard={(job) => (
                    <div className="px-4 py-3">
                      <div className="flex items-center justify-between gap-3">
                        <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="mono min-w-0 text-[0.875rem] font-semibold text-[var(--ink)] hover:underline">{docNo(job.jobNumber)}</Link>
                        <StatusBadge tone={job.daysPending >= 3 ? "danger" : "warning"}>{days(job.daysPending)}</StatusBadge>
                      </div>
                      <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{[deviceLabel[job.deviceType] ?? job.deviceType, shownDeviceName(job.brand, job.model)].filter(Boolean).join(", ")}</p>
                    </div>
                  )}
                  columns={[
                    {
                      key: "job",
                      header: "Job",
                      cell: (job) => (
                        <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="mono font-semibold text-[var(--ink)] hover:underline">{docNo(job.jobNumber)}</Link>
                      ),
                    },
                    {
                      key: "device",
                      header: tradeJobs ? sw.Item : "Device",
                      className: "text-[var(--ink-muted)]",
                      cell: (job) => [deviceLabel[job.deviceType] ?? job.deviceType, shownDeviceName(job.brand, job.model)].filter(Boolean).join(", "),
                    },
                    {
                      key: "pending",
                      header: "Waiting for",
                      align: "right",
                      cell: (job) => <StatusBadge tone={job.daysPending >= 3 ? "danger" : "warning"}>{days(job.daysPending)}</StatusBadge>,
                    },
                  ]}
                />
              </section>
            </MoreDetail>
          ) : null}
        </>
      )}
    </div>
  );
}

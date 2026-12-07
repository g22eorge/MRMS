// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { loadRevenueByPerson, targetPeriodRange } from "@/lib/targets/person-revenue";
import { redirect } from "next/navigation";
import { TargetMetric } from "@prisma/client";

import { formatMoney } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { DataTable } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { calendarDateIn } from "@/lib/date-ranges";
import {
  barWidthPct,
  isTargetPeriodLabel,
  percentOfTarget,
  plainTargetPeriod as plainPeriod,
  shiftTargetPeriodLabel,
  targetPeriodLabel,
  type ShownTargetPeriod,
} from "@/lib/targets/target-math";
import { branchLimit } from "@/lib/branches/scope";
import { targetBranchWhere, targetPeopleWhere } from "@/lib/targets/branch-scope";
import { SetTargetDialog } from "./SetTargetDialog";

type SearchParams = Promise<{ period?: string; label?: string; q?: string }>;

const METRIC_LABELS: Record<TargetMetric, string> = {
  REVENUE: "Revenue",
  JOBS_COMPLETED: "Jobs finished",
  LEADS_CONVERTED: "Leads won",
  QUOTATIONS_SENT: "Quotations sent",
  POS_SALES: "POS sales",
  SALES_COUNT: "Number of sales",
  CUSTOMER_SATISFACTION: "Customer rating",
  RESPONSE_TIME_HOURS: "Hours to reply",
};

const PERIOD_OPTIONS: { value: ShownTargetPeriod; label: string; one: string }[] = [
  { value: "MONTHLY", label: "Monthly", one: "month" },
  { value: "QUARTERLY", label: "Quarterly", one: "quarter" },
  { value: "ANNUAL", label: "Annual", one: "year" },
];

function progressColor(pct: number): string {
  if (pct >= 100) return "bg-emerald-500";
  if (pct >= 70) return "bg-amber-400";
  return "bg-red-500";
}

function progressTextColor(pct: number): string {
  if (pct >= 100) return "text-emerald-600 dark:text-emerald-400";
  if (pct >= 70) return "text-amber-600 dark:text-amber-400";
  return "text-red-600 dark:text-red-400";
}

function formatValue(metric: TargetMetric, value: number, currency: string): string {
  if (metric === "REVENUE") return formatMoney(value, currency);
  return value.toLocaleString();
}

type TargetRecord = {
  id: string;
  entityName: string;
  metric: TargetMetric;
  targetValue: number;
  actualValue: number;
};

type TargetRow = TargetRecord & { kind: string };

// The share done is the real figure, however far past the target it is
// (lib/targets/target-math.ts); only the bar stops at full.
function progressOf(target: TargetRecord) {
  // Colour and the Reached count still go by the unrounded share, as before.
  const rawPct = target.targetValue > 0 ? (target.actualValue / target.targetValue) * 100 : 0;
  return { pct: barWidthPct(rawPct), rawPct, shown: String(percentOfTarget(target.actualValue, target.targetValue) ?? 0) };
}

export default async function TargetsPage({ searchParams }: { searchParams: SearchParams }) {
  const { user, orgId, org } = await requireOrgSession();

  const canSet = can.setTargets(user);
  const canView = can.viewTeamTargets(user);

  if (!canSet && !canView) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const periodOption = PERIOD_OPTIONS.find((o) => o.value === params.period) ?? PERIOD_OPTIONS[0];
  const period = periodOption.value;
  // The current period is the business's, not the server's. A label that is
  // not a period of this kind (a month's label on the Annual tab) is ignored.
  const currentLabel = targetPeriodLabel(period, calendarDateIn(new Date(), org.timezone));
  const label = isTargetPeriodLabel(period, params.label) ? params.label : currentLabel;
  const currency = org.baseCurrency;
  const ownBranch = branchLimit(user);

  const [rawTargets, allUsers, departments, branches] = await Promise.all([
    prisma.salesTarget.findMany({
      // Targets stored as Yearly are the same period as Annual, so they show on that tab.
      // Someone limited to a branch sees their branch's people's targets and
      // those not tied to one person (ADR-012).
      where: { orgId, ...targetBranchWhere(user), period: period === "ANNUAL" ? { in: ["ANNUAL", "YEARLY"] } : period, periodLabel: label },
      include: {
        user: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "asc" },
    }).catch(() => []),
    canSet
      ? prisma.user.findMany({
          where: { orgId, ...targetPeopleWhere(user), isActive: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([] as { id: string; name: string }[]),
    canSet
      ? prisma.department.findMany({
          where: { orgId },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        }).catch(() => [] as { id: string; name: string }[])
      : Promise.resolve([] as { id: string; name: string }[]),
    canSet
      ? prisma.branch.findMany({
          // Someone limited to a branch can set a branch target for theirs only.
          where: { orgId, ...(ownBranch ? { id: ownBranch } : {}), isActive: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([] as { id: string; name: string }[]),
  ]);

  // A revenue target's actual is worked out from the records: the person's
  // jobs, shop sales and invoice payments in the period, or the branch's, or
  // the department's people's (lib/targets/person-revenue.ts). Other measures
  // show the figure stored on the target.
  const revenueTargets = rawTargets.filter((t) => t.metric === "REVENUE");
  const range = revenueTargets.length ? targetPeriodRange(label, org.timezone) : null;
  const revenue = range ? await loadRevenueByPerson({ orgId, baseCurrency: currency, range }) : null;
  const branchIds = [...new Set(revenueTargets.flatMap((t) => (t.entityType === "BRANCH" && t.branchId ? [t.branchId] : [])))];
  const departmentIds = [...new Set(revenueTargets.flatMap((t) => (t.entityType === "DEPARTMENT" && t.departmentId ? [t.departmentId] : [])))];
  const [branchRevenue, departmentPeople] = range
    ? await Promise.all([
        Promise.all(branchIds.map(async (id) => [id, (await loadRevenueByPerson({ orgId, baseCurrency: currency, range, branchId: id })).total] as const)).then((rows) => new Map(rows)),
        departmentIds.length
          ? prisma.user.findMany({ where: { orgId, departmentId: { in: departmentIds } }, select: { id: true, departmentId: true } })
          : Promise.resolve([] as { id: string; departmentId: string | null }[]),
      ])
    : [new Map<string, number>(), [] as { id: string; departmentId: string | null }[]];
  const actualOf = (t: (typeof rawTargets)[number]): number => {
    if (t.metric !== "REVENUE" || !revenue) return t.actualValue;
    if (t.entityType === "BRANCH") return t.branchId ? branchRevenue.get(t.branchId) ?? 0 : 0;
    if (t.entityType === "DEPARTMENT") {
      return departmentPeople
        .filter((u) => u.departmentId === t.departmentId)
        .reduce((sum, u) => sum + (revenue.people.get(u.id)?.total ?? 0), 0);
    }
    if (t.userId) return revenue.people.get(t.userId)?.total ?? 0;
    return revenue.total;
  };

  const userTargets: TargetRecord[] = rawTargets
    .filter((t) => t.entityType === "USER" && t.user)
    .map((t) => ({
      id: t.id,
      entityName: t.user!.name,
      metric: t.metric,
      targetValue: t.targetValue,
      actualValue: actualOf(t),
    }));

  const departmentTargets: TargetRecord[] = rawTargets
    .filter((t) => t.entityType === "DEPARTMENT" && t.department)
    .map((t) => ({
      id: t.id,
      entityName: t.department!.name,
      metric: t.metric,
      targetValue: t.targetValue,
      actualValue: actualOf(t),
    }));

  const branchTargets: TargetRecord[] = rawTargets
    .filter((t) => t.entityType === "BRANCH" && t.branch)
    .map((t) => ({
      id: t.id,
      entityName: t.branch!.name,
      metric: t.metric,
      targetValue: t.targetValue,
      actualValue: actualOf(t),
    }));

  // One list, in the order the page has always used: people, departments, branches.
  const allRows: TargetRow[] = [
    ...userTargets.map((t) => ({ ...t, kind: "Person" })),
    ...departmentTargets.map((t) => ({ ...t, kind: "Department" })),
    ...branchTargets.map((t) => ({ ...t, kind: "Branch" })),
  ];

  // The search box narrows the rows already loaded; the cards count them all.
  const q = (params.q ?? "").trim();
  const needle = q.toLowerCase();
  const rows = needle
    ? allRows.filter((t) =>
        [t.entityName, t.kind, METRIC_LABELS[t.metric]].some((text) => text.toLowerCase().includes(needle)),
      )
    : allRows;

  const reached = allRows.filter((t) => progressOf(t).rawPct >= 100).length;
  const close = allRows.filter((t) => {
    const { rawPct } = progressOf(t);
    return rawPct >= 70 && rawPct < 100;
  }).length;
  const behind = allRows.length - reached - close;

  const periodHref = (value: ShownTargetPeriod) => {
    const next = new URLSearchParams({ period: value });
    if (q) next.set("q", q);
    return `/targets?${next.toString()}`;
  };
  // The page for one period of the kind being shown; the current one needs no label.
  const labelHref = (nextLabel: string, keepSearch: boolean) => {
    const next = new URLSearchParams({ period });
    if (nextLabel !== currentLabel) next.set("label", nextLabel);
    if (keepSearch && q) next.set("q", q);
    return `/targets?${next.toString()}`;
  };
  const clearSearchHref = labelHref(label, false);
  const stepClass =
    "btn-premium-secondary inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg !p-0 text-xs max-sm:h-10 max-sm:w-10";

  // The period each kind of target is in today, for the form's "How often" box.
  const todayInZone = calendarDateIn(new Date(), org.timezone);
  const currentLabels = {
    MONTHLY: targetPeriodLabel("MONTHLY", todayInZone),
    QUARTERLY: targetPeriodLabel("QUARTERLY", todayInZone),
    ANNUAL: targetPeriodLabel("ANNUAL", todayInZone),
  };

  const doneOfTarget = (t: TargetRow) =>
    `${formatValue(t.metric, t.actualValue, currency)} of ${formatValue(t.metric, t.targetValue, currency)}`;

  return (
    <section className="space-y-4">
      <StatCards
        columns={4}
        cards={[
          { key: "all", label: "Targets", value: allRows.length, sub: `for ${plainPeriod(label)}`, muted: allRows.length === 0 },
          { key: "reached", label: "Reached", value: reached, tone: "good" as const, muted: reached === 0 },
          { key: "close", label: "Nearly there", value: close, sub: "70% or more done", muted: close === 0 },
          { key: "behind", label: "Behind", value: behind, sub: "less than 70% done", muted: behind === 0 },
        ]}
      />

      {/* Which month, quarter or year: back and forward one at a time. */}
      <nav aria-label={`Choose the ${periodOption.one}`} className="flex flex-wrap items-center gap-2">
        <Link href={labelHref(shiftTargetPeriodLabel(period, label, -1), true)} className={stepClass} aria-label={`Previous ${periodOption.one}`} title={`Previous ${periodOption.one}`}>
          <span aria-hidden>←</span>
        </Link>
        <p aria-live="polite" className="min-w-[9rem] text-center text-[0.875rem] font-semibold text-[var(--ink)] max-sm:flex-1">{plainPeriod(label)}</p>
        <Link href={labelHref(shiftTargetPeriodLabel(period, label, 1), true)} className={stepClass} aria-label={`Next ${periodOption.one}`} title={`Next ${periodOption.one}`}>
          <span aria-hidden>→</span>
        </Link>
        {label !== currentLabel ? (
          <Link href={labelHref(currentLabel, true)} className="text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline max-sm:basis-full max-sm:text-center">
            Back to this {periodOption.one}
          </Link>
        ) : null}
      </nav>

      <DocListToolbar
        action="/targets"
        q={q}
        hidden={{ period, label: label === currentLabel ? "" : label }}
        clearHref={clearSearchHref}
        label="Search targets"
        placeholder="Search by name or what is measured"
        phonePlaceholder="Search targets"
        navLabel="Choose how often"
        tabs={PERIOD_OPTIONS.map((opt) => ({
          key: opt.value,
          label: opt.label,
          href: periodHref(opt.value),
          active: period === opt.value,
        }))}
        primary={canSet ? (
          <SetTargetDialog
            users={allUsers}
            departments={departments}
            branches={branches}
            period={period}
            periodLabel={label}
            currentPeriodLabels={currentLabels}
            triggerClassName="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold"
          />
        ) : undefined}
        phonePrimary={canSet ? (
          <SetTargetDialog
            users={allUsers}
            departments={departments}
            branches={branches}
            period={period}
            periodLabel={label}
            currentPeriodLabels={currentLabels}
            triggerClassName="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold"
          />
        ) : undefined}
      />

      <DataTable
        stickyHeader
        rows={rows}
        getRowKey={(t) => t.id}
        empty={
          q ? (
            <>No targets match. <Link href={clearSearchHref} className="text-[var(--accent)] hover:underline">Show all targets</Link></>
          ) : (
            <>No targets set for {plainPeriod(label)}.{canSet ? " Use Set target above to add the first one." : ""}</>
          )
        }
        renderMobileCard={(t) => {
          const { rawPct, shown } = progressOf(t);
          return (
            <div className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{t.entityName}</p>
                <span className={`shrink-0 text-[0.8125rem] font-semibold tabular-nums ${progressTextColor(rawPct)}`}>{shown}%</span>
              </div>
              <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                {METRIC_LABELS[t.metric]}: {doneOfTarget(t)}
              </p>
            </div>
          );
        }}
        columns={[
          {
            key: "who",
            header: "Who it is for",
            cell: (t) => (
              <div className="min-w-0">
                <p className="truncate font-semibold text-[var(--ink)]">{t.entityName}</p>
                <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">{t.kind}</p>
              </div>
            ),
          },
          {
            key: "what",
            header: "What is measured",
            className: "text-[0.8125rem] text-[var(--ink)]",
            cell: (t) => METRIC_LABELS[t.metric],
          },
          {
            key: "done",
            header: "Done so far",
            align: "right" as const,
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap tabular-nums xl:table-cell",
            cell: (t) => formatValue(t.metric, t.actualValue, currency),
          },
          {
            key: "target",
            header: "Target",
            align: "right" as const,
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap tabular-nums xl:table-cell",
            cell: (t) => formatValue(t.metric, t.targetValue, currency),
          },
          {
            key: "progress",
            header: "Progress",
            cell: (t) => {
              const { pct, rawPct, shown } = progressOf(t);
              return (
                <div className="min-w-[10rem]">
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--line)]">
                      <div className={`h-1.5 rounded-full ${progressColor(rawPct)}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className={`w-12 shrink-0 text-right text-[0.8125rem] font-semibold tabular-nums ${progressTextColor(rawPct)}`}>{shown}%</span>
                  </div>
                  {/* Below xl the two figure columns are hidden, so they are said here. */}
                  <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)] xl:hidden">{doneOfTarget(t)}</p>
                </div>
              );
            },
          },
        ]}
      />
    </section>
  );
}

// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { TargetMetric, TargetPeriod } from "@prisma/client";

import { formatMoney } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { DataTable } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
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

const PERIOD_OPTIONS: { value: TargetPeriod; label: string }[] = [
  { value: "MONTHLY", label: "Monthly" },
  { value: "QUARTERLY", label: "Quarterly" },
  { value: "ANNUAL", label: "Annual" },
];

function currentPeriodLabel(period: TargetPeriod): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const quarter = Math.ceil((now.getMonth() + 1) / 3);
  if (period === "QUARTERLY") return `${year}-Q${quarter}`;
  if (period === "ANNUAL") return `${year}`;
  return `${year}-${month}`;
}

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

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// "December 2026" for the stored "2026-12", "Quarter 4, 2026" for "2026-Q4".
// Anything else is shown as it is stored.
function plainPeriod(label: string): string {
  const month = /^(\d{4})-(\d{2})$/.exec(label);
  if (month && MONTHS[Number(month[2]) - 1]) return `${MONTHS[Number(month[2]) - 1]} ${month[1]}`;
  const quarter = /^(\d{4})-Q([1-4])$/.exec(label);
  if (quarter) return `Quarter ${quarter[2]}, ${quarter[1]}`;
  return label;
}

// The same two figures the page has always drawn: the bar stops at 100, and
// the colour goes by the uncapped share.
function progressOf(target: TargetRecord) {
  const pct = target.targetValue > 0 ? Math.min(Math.round((target.actualValue / target.targetValue) * 100), 100) : 0;
  const rawPct = target.targetValue > 0 ? (target.actualValue / target.targetValue) * 100 : 0;
  return { pct, rawPct, shown: rawPct >= 100 ? "100" : rawPct.toFixed(0) };
}

export default async function TargetsPage({ searchParams }: { searchParams: SearchParams }) {
  const { user, orgId, org } = await requireOrgSession();

  const canSet = can.setTargets(user);
  const canView = can.viewTeamTargets(user);

  if (!canSet && !canView) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const period = (PERIOD_OPTIONS.find((o) => o.value === params.period)?.value ?? "MONTHLY") as TargetPeriod;
  const label = params.label ?? currentPeriodLabel(period);
  const currency = org.baseCurrency;

  const [rawTargets, allUsers, departments, branches] = await Promise.all([
    prisma.salesTarget.findMany({
      where: { orgId, period, periodLabel: label },
      include: {
        user: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "asc" },
    }).catch(() => []),
    canSet
      ? prisma.user.findMany({
          where: { orgId, isActive: true },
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
          where: { orgId, isActive: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([] as { id: string; name: string }[]),
  ]);

  const userTargets: TargetRecord[] = rawTargets
    .filter((t) => t.entityType === "USER" && t.user)
    .map((t) => ({
      id: t.id,
      entityName: t.user!.name,
      metric: t.metric,
      targetValue: t.targetValue,
      actualValue: t.actualValue,
    }));

  const departmentTargets: TargetRecord[] = rawTargets
    .filter((t) => t.entityType === "DEPARTMENT" && t.department)
    .map((t) => ({
      id: t.id,
      entityName: t.department!.name,
      metric: t.metric,
      targetValue: t.targetValue,
      actualValue: t.actualValue,
    }));

  const branchTargets: TargetRecord[] = rawTargets
    .filter((t) => t.entityType === "BRANCH" && t.branch)
    .map((t) => ({
      id: t.id,
      entityName: t.branch!.name,
      metric: t.metric,
      targetValue: t.targetValue,
      actualValue: t.actualValue,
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

  const periodHref = (value: TargetPeriod) => {
    const next = new URLSearchParams({ period: value });
    if (q) next.set("q", q);
    return `/targets?${next.toString()}`;
  };
  const clearSearchHref = (() => {
    const next = new URLSearchParams({ period });
    if (params.label) next.set("label", params.label);
    return `/targets?${next.toString()}`;
  })();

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

      <DocListToolbar
        action="/targets"
        q={q}
        hidden={{ period, label: params.label ?? "" }}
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
            triggerClassName="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold"
          />
        ) : undefined}
        phonePrimary={canSet ? (
          <SetTargetDialog
            users={allUsers}
            departments={departments}
            branches={branches}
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
                    <span className={`w-10 shrink-0 text-right text-[0.8125rem] font-semibold tabular-nums ${progressTextColor(rawPct)}`}>{shown}%</span>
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

export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";

import { DataTable } from "@/components/ui/DataTable";
import { formatMoneyCompact } from "@/lib/currency";
import { calendarDateIn, monthRange } from "@/lib/date-ranges";
import { emptyLeadProgress, loadLeadProgressByPerson } from "@/lib/leads/person-progress";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { loadTargetActuals } from "@/lib/targets/actuals";
import { targetPeopleWhere } from "@/lib/targets/branch-scope";
import { loadRevenueByPerson } from "@/lib/targets/person-revenue";
import { isTargetPeriodLabel, percentOfTarget, plainTargetPeriod, shiftTargetPeriodLabel, targetPeriodLabel } from "@/lib/targets/target-math";

/**
 * Every employee's progress for a month, on one page: their open leads, what
 * they won and lost, the sales credited to them (shop sales and invoice
 * payments; repairs are left out, owner 2026-12-07), and how far along their
 * revenue and leads-won targets are. Someone limited to a branch sees their
 * branch's people (ADR-012).
 */
export default async function TeamProgressPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  if (!can.viewSalesLeaderboard(user) && !can.setTargets(user)) redirect("/dashboard");
  // Only people who can open Targets get the link back to it.
  const canOpenTargets = can.setTargets(user) || can.viewTeamTargets(user);

  const zone = org.timezone;
  const currency = org.baseCurrency;
  const current = targetPeriodLabel("MONTHLY", calendarDateIn(new Date(), zone));
  const requested = (await searchParams).month;
  const month = isTargetPeriodLabel("MONTHLY", requested) ? requested : current;
  const range = monthRange(Number(month.slice(0, 4)), Number(month.slice(5, 7)), zone);

  const people = await prisma.user.findMany({
    where: { orgId, isActive: true, role: { not: "TECHNICIAN_EXTERNAL" }, ...targetPeopleWhere(user) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  const ids = people.map((p) => p.id);

  const [leads, revenue, targets] = await Promise.all([
    loadLeadProgressByPerson({ orgId, range, userIds: ids }),
    loadRevenueByPerson({ orgId, baseCurrency: currency, range }),
    prisma.salesTarget.findMany({
      where: { orgId, userId: { in: ids }, period: "MONTHLY", periodLabel: month, metric: { in: ["REVENUE", "LEADS_CONVERTED"] } },
      select: { metric: true, entityType: true, userId: true, branchId: true, departmentId: true, targetValue: true, actualValue: true },
    }),
  ]);
  const actualOf = await loadTargetActuals({ orgId, baseCurrency: currency, zone, label: month, targets });
  const targetOf = (userId: string, metric: string) => {
    const t = targets.find((row) => row.userId === userId && row.metric === metric);
    return t ? { target: t.targetValue, actual: actualOf(t) } : null;
  };

  const rows = people
    .map((p) => {
      const l = leads.people.get(p.id) ?? emptyLeadProgress();
      return {
        id: p.id,
        name: p.name,
        open: l.openTotal,
        won: l.won,
        lost: l.lost,
        // Sales only: a repair counts for whoever booked the job, usually the
        // front desk, so it would put them on a sales chart.
        money: (revenue.people.get(p.id)?.pos ?? 0) + (revenue.people.get(p.id)?.invoice ?? 0),
        revenueTarget: targetOf(p.id, "REVENUE"),
        leadsTarget: targetOf(p.id, "LEADS_CONVERTED"),
      };
    })
    // People with nothing to show and no target are left off, so the page is
    // the sales team rather than every account in the business.
    .filter((r) => r.open || r.won || r.lost || r.money || r.revenueTarget || r.leadsTarget)
    .sort((a, b) => b.money - a.money || b.won - a.won || a.name.localeCompare(b.name));

  const progress = (t: { target: number; actual: number } | null, money: boolean) => {
    if (!t) return <span className="text-[var(--ink-muted)]">No target</span>;
    const pct = percentOfTarget(t.actual, t.target) ?? 0;
    const shown = money ? formatMoneyCompact(t.target, currency) : t.target.toLocaleString();
    return (
      <span className="tabular-nums">
        <span className={pct >= 100 ? "font-semibold text-[var(--success,#16a34a)]" : pct >= 70 ? "font-semibold text-[var(--ink)]" : "font-semibold text-[var(--danger,#dc2626)]"}>{pct}%</span>
        <span className="text-[var(--ink-muted)]"> of {shown}</span>
      </span>
    );
  };

  const stepClass = "btn-premium-secondary inline-flex h-9 w-9 items-center justify-center rounded-lg !p-0 text-xs";

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {canOpenTargets ? <Link href="/targets" className="text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">← Targets</Link> : null}
        <h1 className="text-[1.0625rem] font-bold text-[var(--ink)] max-sm:basis-full">Team progress</h1>
      </div>

      <nav aria-label="Choose the month" className="flex items-center gap-2">
        <Link href={`/targets/team?month=${shiftTargetPeriodLabel("MONTHLY", month, -1)}`} className={stepClass} aria-label="Previous month">←</Link>
        <p aria-live="polite" className="min-w-[9rem] text-center text-[0.875rem] font-semibold text-[var(--ink)]">{plainTargetPeriod(month)}</p>
        <Link href={`/targets/team?month=${shiftTargetPeriodLabel("MONTHLY", month, 1)}`} className={stepClass} aria-label="Next month">→</Link>
        {month !== current ? <Link href="/targets/team" className="text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">This month</Link> : null}
      </nav>

      <div className="grid gap-4 lg:grid-cols-2">
        <Leaderboard
          title={`Sales, ${plainTargetPeriod(month)}`}
          rows={rows.filter((r) => r.money > 0 || r.revenueTarget).sort((a, b) => b.money - a.money)}
          value={(r) => r.money}
          target={(r) => r.revenueTarget?.target ?? null}
          format={(n) => formatMoneyCompact(n, currency)}
          me={user.id}
        />
        <Leaderboard
          title={`Leads won, ${plainTargetPeriod(month)}`}
          rows={rows.filter((r) => r.won > 0 || r.open > 0 || r.leadsTarget).sort((a, b) => b.won - a.won || b.money - a.money)}
          value={(r) => r.won}
          target={(r) => r.leadsTarget?.target ?? null}
          format={(n) => n.toLocaleString()}
          me={user.id}
        />
      </div>

      <p className="text-[0.8125rem] text-[var(--ink-muted)]">
        Open leads are as of today. Won, lost and sales are for {plainTargetPeriod(month)}: sales are shop sales rung up and invoice payments received for the salesperson. Repairs are not on this page&apos;s chart; a revenue target still counts them.
      </p>

      <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
        <DataTable
          frameless
          dense
          rows={rows}
          getRowKey={(r) => r.id}
          empty="Nobody has leads, sales or targets this month yet."
          renderMobileCard={(r) => (
            <div className="space-y-1 px-4 py-3 text-[0.8125rem]">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-semibold text-[var(--ink)]">{r.name}</p>
                <p className="font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(r.money, currency)}</p>
              </div>
              <p className="text-[var(--ink-muted)]">{r.open} open leads · {r.won} won · {r.lost} lost</p>
              <p>Revenue: {progress(r.revenueTarget, true)}</p>
              <p>Leads won: {progress(r.leadsTarget, false)}</p>
            </div>
          )}
          columns={[
            { key: "name", header: "Person", className: "font-medium text-[var(--ink)]", cell: (r) => r.name },
            { key: "open", header: "Open leads", align: "right", className: "tabular-nums", cell: (r) => r.open },
            { key: "won", header: "Won", align: "right", className: "tabular-nums", cell: (r) => r.won },
            { key: "lost", header: "Lost", align: "right", className: "tabular-nums text-[var(--ink-muted)]", cell: (r) => r.lost },
            { key: "money", header: "Sales", align: "right", className: "whitespace-nowrap tabular-nums font-semibold text-[var(--ink)]", cell: (r) => formatMoneyCompact(r.money, currency) },
            { key: "rev", header: "Revenue target", align: "right", className: "whitespace-nowrap", cell: (r) => progress(r.revenueTarget, true) },
            { key: "leads", header: "Leads won target", align: "right", className: "whitespace-nowrap", cell: (r) => progress(r.leadsTarget, false) },
          ]}
        />
      </div>
    </section>
  );
}

type LeaderRow = { id: string; name: string };

/**
 * One measure, everyone ranked: a bar per person from a shared zero, the
 * value at its end, and a tick where their target sits. The signed-in person
 * is marked so they can find themselves. The table below is the same data.
 */
function Leaderboard<R extends LeaderRow>({
  title, rows, value, target, format, me,
}: {
  title: string;
  rows: R[];
  value: (r: R) => number;
  target: (r: R) => number | null;
  format: (n: number) => string;
  me: string;
}) {
  const max = Math.max(1, ...rows.map((r) => Math.max(value(r), target(r) ?? 0)));
  const at = (n: number) => `${Math.max(0, Math.min(100, (n / max) * 100))}%`;
  return (
    <figure className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
      <figcaption className="text-[0.875rem] font-semibold text-[var(--ink)]">{title}</figcaption>
      {rows.length === 0 ? (
        <p className="mt-3 text-[0.8125rem] text-[var(--ink-muted)]">Nothing yet this month.</p>
      ) : (
        <ol className="mt-3 space-y-[2px]">
          {rows.map((r, i) => {
            const v = value(r);
            const t = target(r);
            const mine = r.id === me;
            return (
              <li
                key={r.id}
                className="grid grid-cols-[1.5rem_minmax(5rem,9rem)_1fr] items-center gap-2 rounded-md px-1 py-1 hover:bg-[var(--panel-strong)]"
                title={`${r.name}: ${format(v)}${t ? ` of ${format(t)} target` : ""}`}
              >
                <span className="text-right text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{i + 1}</span>
                <span className={`truncate text-[0.8125rem] ${mine ? "font-semibold text-[var(--ink)]" : "text-[var(--ink)]"}`}>
                  {r.name}{mine ? " (you)" : ""}
                </span>
                <span className="relative flex h-5 items-center">
                  <span
                    className="h-3 rounded-r-[4px] bg-[var(--accent)]"
                    style={{ width: at(v), opacity: mine ? 1 : 0.75 }}
                  />
                  <span className="ml-2 shrink-0 text-[0.75rem] tabular-nums text-[var(--ink)]">{format(v)}</span>
                  {t ? (
                    <span
                      aria-hidden
                      className="absolute top-0 h-5 w-[2px] rounded bg-[var(--ink-muted)]"
                      style={{ left: at(t) }}
                    />
                  ) : null}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-2 text-[0.6875rem] text-[var(--ink-muted)]">The grey tick is the person&apos;s target.</p>
    </figure>
  );
}

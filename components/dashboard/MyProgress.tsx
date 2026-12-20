import Link from "next/link";

import { formatMoney } from "@/lib/currency";
import { calendarDateIn, monthRange } from "@/lib/date-ranges";
import { LEAD_STAGE_LABELS, OPEN_LEAD_STAGES, loadLeadProgressByPerson } from "@/lib/leads/person-progress";
import { prisma } from "@/lib/prisma";
import { loadTargetActuals } from "@/lib/targets/actuals";
import { targetPeriodRange } from "@/lib/targets/person-revenue";
import { barWidthPct, percentOfTarget, plainTargetPeriod, targetPeriodLabel } from "@/lib/targets/target-math";

/**
 * The signed-in person's own leads and targets, on their dashboard: their open
 * leads by stage, what they won and lost this month, and each of their current
 * targets with how far along they are. Shows nothing for someone with neither.
 */

const METRIC_LABELS: Record<string, string> = {
  REVENUE: "Revenue",
  JOBS_COMPLETED: "Jobs completed",
  LEADS_CONVERTED: "Leads won",
  SALES_COUNT: "Number of sales",
  QUOTATIONS_SENT: "Quotations sent",
  POS_SALES: "POS sales",
  CUSTOMER_SATISFACTION: "Customer satisfaction",
  RESPONSE_TIME_HOURS: "Response time (hours)",
};

export async function MyProgress({
  orgId,
  userId,
  baseCurrency,
  zone,
}: {
  orgId: string;
  userId: string;
  baseCurrency: string;
  zone: string;
}) {
  const today = calendarDateIn(new Date(), zone);
  const labels = {
    MONTHLY: targetPeriodLabel("MONTHLY", today),
    QUARTERLY: targetPeriodLabel("QUARTERLY", today),
    ANNUAL: targetPeriodLabel("ANNUAL", today),
  };

  const [targets, leads] = await Promise.all([
    prisma.salesTarget.findMany({
      where: {
        orgId,
        userId,
        OR: [
          { period: "MONTHLY", periodLabel: labels.MONTHLY },
          { period: "QUARTERLY", periodLabel: labels.QUARTERLY },
          { period: { in: ["ANNUAL", "YEARLY"] }, periodLabel: labels.ANNUAL },
        ],
      },
      select: { id: true, metric: true, period: true, periodLabel: true, entityType: true, userId: true, branchId: true, departmentId: true, targetValue: true, actualValue: true },
      orderBy: { createdAt: "asc" },
    }),
    loadLeadProgressByPerson({ orgId, range: monthRange(today.year, today.month, zone), userIds: [userId] }),
  ]);

  // Each period's targets are measured over that period.
  const byLabel = new Map<string, typeof targets>();
  for (const t of targets) {
    const key = t.periodLabel ?? "";
    byLabel.set(key, [...(byLabel.get(key) ?? []), t]);
  }
  const actuals = new Map<string, number>();
  for (const [label, rows] of byLabel) {
    const actualOf = await loadTargetActuals({ orgId, baseCurrency, zone, label, targets: rows });
    for (const t of rows) actuals.set(t.id, actualOf(t));
  }

  const mine = leads.people.get(userId);
  if (targets.length === 0 && !mine) return null;

  const show = (metric: string, value: number) => (metric === "REVENUE" ? formatMoney(value, baseCurrency) : value.toLocaleString());

  // Plain advice for one target: what is still needed, at what pace, and
  // where the current pace ends up.
  const DAY = 86_400_000;
  const now = Date.now();
  const advice = (metric: string, label: string, actual: number, target: number): string | null => {
    if (!(target > 0)) return null;
    if (actual >= target) return "Reached. Anything more still counts on the team chart.";
    const range = targetPeriodRange(label, zone);
    if (!range) return null;
    const total = range.end.getTime() - range.start.getTime();
    const elapsed = Math.min(Math.max(now - range.start.getTime(), DAY), total);
    const daysLeft = Math.max(1, Math.ceil((range.end.getTime() - now) / DAY));
    const needed = target - actual;
    const perDay = needed / daysLeft;
    const pace = Math.round(((actual / elapsed) * total / target) * 100);
    const perDayText = metric === "REVENUE"
      ? formatMoney(Math.ceil(perDay), baseCurrency)
      : perDay >= 1 ? `${Math.ceil(perDay)}` : `1 every ${Math.max(1, Math.floor(1 / perDay))} days`;
    const needText = show(metric, needed);
    const paceText = actual <= 0
      ? " Nothing counted yet: start with your open leads."
      : pace >= 100
        ? ` You are on pace to reach it (about ${pace}% by the end).`
        : ` At this pace you finish at about ${pace}%: you need to speed up.`;
    return `${needText} to go: about ${perDayText}${perDay >= 1 || metric === "REVENUE" ? " a day" : ""} for the ${daysLeft} day${daysLeft === 1 ? "" : "s"} left.${paceText}`;
  };

  return (
    <section className="dc-card p-4 sm:p-5" aria-labelledby="my-progress-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="my-progress-heading" className="text-[0.9375rem] font-semibold text-[var(--ink)]">My leads and targets</h2>
        <Link href="/targets/team" className="text-[0.75rem] font-semibold text-[var(--accent)]">How the team is doing</Link>
      </div>

      {mine ? (
        <div className="mt-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {OPEN_LEAD_STAGES.map((stage) => (
              <Link
                key={stage}
                href={`/sales?tab=leads&status=${stage}`}
                className="rounded-lg border border-[var(--line)] px-3 py-2 hover:bg-[var(--panel-strong)]"
              >
                <span className="block text-[0.75rem] text-[var(--ink-muted)]">{LEAD_STAGE_LABELS[stage]}</span>
                <span className="block text-lg font-semibold tabular-nums text-[var(--ink)]">{mine.open[stage]}</span>
              </Link>
            ))}
          </div>
          <p className="mt-2 text-[0.8125rem] text-[var(--ink-muted)]">
            {mine.openTotal} open. This month: <span className="font-semibold text-[var(--ink)]">{mine.won} won</span>, {mine.lost} lost.
          </p>
          {mine.open.PROPOSAL_SENT > 0 ? (
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">
              {mine.open.PROPOSAL_SENT} {mine.open.PROPOSAL_SENT === 1 ? "lead has" : "leads have"} a proposal waiting: these are the closest to a win, so follow them up first.
            </p>
          ) : mine.open.NEW > 0 ? (
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">
              {mine.open.NEW} new {mine.open.NEW === 1 ? "lead has" : "leads have"} not been contacted yet.
            </p>
          ) : null}
        </div>
      ) : null}

      {targets.length > 0 ? (
        <ul className={`grid gap-3 sm:grid-cols-2 xl:grid-cols-3 ${mine ? "mt-4" : "mt-3"}`}>
          {targets.map((t) => {
            const actual = actuals.get(t.id) ?? t.actualValue;
            const pct = percentOfTarget(actual, t.targetValue) ?? 0;
            const reached = pct >= 100;
            const tip = advice(t.metric, t.periodLabel ?? "", actual, t.targetValue);
            return (
              <li key={t.id} className="flex flex-col rounded-xl border border-[var(--line)] px-3.5 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0 text-[0.8125rem] font-semibold text-[var(--ink)]">
                    {METRIC_LABELS[t.metric] ?? t.metric}
                    <span className="block text-[0.75rem] font-normal text-[var(--ink-muted)]">{plainTargetPeriod(t.periodLabel ?? "")}</span>
                  </p>
                  <span className={`shrink-0 text-[1.25rem] font-bold leading-none tabular-nums ${reached ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--ink)]"}`}>{pct}%</span>
                </div>
                <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-[var(--panel-strong)]" role="progressbar" aria-label={`${METRIC_LABELS[t.metric] ?? t.metric}, ${pct}% of target`} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                  <div className={`h-full rounded-full ${reached ? "bg-emerald-500" : "bg-[var(--accent)]"}`} style={{ width: `${barWidthPct(pct)}%` }} />
                </div>
                <p className="mt-1.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                  {show(t.metric, actual)} of {show(t.metric, t.targetValue)}
                </p>
                {/* A person's revenue is their share of money in (lib/finance/staff-revenue.ts),
                    not the business's: without this it sat on the dashboard as a second,
                    smaller "revenue" for the month beside the business's own. */}
                {t.metric === "REVENUE" && t.entityType !== "BRANCH" && t.entityType !== "DEPARTMENT" ? (
                  <p className="mt-1 text-[0.75rem] leading-snug text-[var(--ink-muted)]">Yours: money in on jobs you booked, sales you rang up and invoices in your name.</p>
                ) : null}
                {tip ? <p className="mt-1.5 text-[0.75rem] leading-snug text-[var(--ink-muted)]">{tip}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}

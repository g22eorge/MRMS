import Link from "next/link";

import { formatMoney } from "@/lib/currency";
import { StatCards } from "@/components/ui/StatCards";
import { planLabel } from "@/lib/plan-labels";
import { plural } from "@/lib/plural";
import { PLATFORM_ROUTES, type PlatformOrgTab } from "@/lib/platform/routes";

/**
 * The top of the platform console: what needs the operator, then how the
 * business is doing. Who is on which plan (PlanMix) sits under the list.
 *
 * It replaced eleven equal tiles (total, paid, trialing, past due, cancelled,
 * users, two revenue figures and a tile per plan). Those answered "how many of
 * each" and left the operator to work out the three things they opened the
 * page for: is anyone about to be lost, what is coming in each month, and is
 * anybody actually using it. Each block below answers one of those.
 *
 * Everything here counts active organisations only; the caller filters.
 */
export type AttentionItem = {
  id: string;
  name: string;
  /** The part of the business's page that deals with it. */
  tab?: PlatformOrgTab;
  /** Sorted by severity: 0 first. */
  rank: 0 | 1 | 2;
  reason: string;
  detail: string;
  /** Worth knowing, not urgent: folded into one line under the rest. */
  minor?: boolean;
};

export type PlanSlice = { plan: string; count: number };

const PLAN_BAR: Record<string, string> = {
  STARTER: "bg-[var(--ink-muted)]/35",
  STANDARD: "bg-sky-500",
  GROWTH: "bg-amber-500",
  PREMIUM: "bg-violet-500",
  ENTERPRISE: "bg-fuchsia-500",
};
const RANK_MARK = ["bg-red-500", "bg-amber-500", "bg-sky-500"] as const;

function AttentionRow({ item }: { item: AttentionItem }) {
  return (
      <li>
        <Link
          href={PLATFORM_ROUTES.org(item.id, item.tab)}
          className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-[var(--panel-strong)]"
        >
          <span className={`h-8 w-[3px] shrink-0 rounded-full ${RANK_MARK[item.rank]}`} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[0.8125rem] font-semibold text-[var(--ink)]">{item.name}</span>
            <span className="block text-[0.75rem] text-[var(--ink-muted)] sm:truncate">{item.detail}</span>
          </span>
          <span className="shrink-0 text-[0.75rem] font-semibold text-[var(--ink)]">{item.reason}</span>
          <span className="shrink-0 text-[var(--ink-muted)]" aria-hidden>→</span>
        </Link>
      </li>
  );
}

export function PlatformOverview({
  attention,
  mrr,
  payingCount,
  atRiskMrr,
  collectedThisMonth,
  collectedAllTime,
  onFreePlan,
  trialsRunning,
  trialsEndingSoon,
  trialsExpired,
  signedInThisWeek,
  activeOrgCount,
  totalUsers,
  newThisMonth,
  errorsToday = 0,
}: {
  attention: AttentionItem[];
  mrr: number;
  payingCount: number;
  atRiskMrr: number;
  collectedThisMonth: number;
  collectedAllTime: number;
  onFreePlan: number;
  trialsRunning: number;
  trialsEndingSoon: number;
  trialsExpired: number;
  signedInThisWeek: number | null;
  activeOrgCount: number;
  totalUsers: number;
  newThisMonth: number;
  /** Server errors recorded in the last 24 hours. */
  errorsToday?: number;
}) {
  const urgent = attention.filter((item) => !item.minor).sort((a, b) => a.rank - b.rank);
  const minor = attention.filter((item) => item.minor);
  const toLookAt = urgent.length + (errorsToday > 0 ? 1 : 0);

  return (
    <div className="space-y-4">
      {/* ── 1. Needs attention ── */}
      <section className="rounded-xl border border-[var(--line)] bg-[var(--panel)]">
        <div className="flex items-baseline justify-between border-b border-[var(--line)] px-4 py-2.5">
          <h2 className="text-[0.8125rem] font-semibold text-[var(--ink)]">Needs attention</h2>
          <p className={`text-[0.75rem] font-semibold ${toLookAt > 0 ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>
            {toLookAt > 0 ? `${toLookAt} to look at` : "All clear"}
          </p>
        </div>
        {errorsToday > 0 ? (
          <Link
            href={PLATFORM_ROUTES.errors}
            className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-2.5 transition hover:bg-[var(--panel-strong)]"
          >
            <span className="h-8 w-[3px] shrink-0 rounded-full bg-red-500" aria-hidden />
            <span className="min-w-0 flex-1 text-[0.8125rem] font-semibold text-[var(--ink)]">
              {errorsToday} server {errorsToday === 1 ? "error" : "errors"} in the last 24 hours
            </span>
            <span className="shrink-0 text-[0.75rem] font-semibold text-[var(--ink)]">See errors</span>
            <span className="shrink-0 text-[var(--ink-muted)]" aria-hidden>→</span>
          </Link>
        ) : null}
        {urgent.length === 0 ? (
          <p className="px-4 py-4 text-[0.8125rem] text-[var(--ink-muted)]">
            No payment is overdue, and no trial is ending or lapsed.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {urgent.map((item) => <AttentionRow key={`${item.id}-${item.reason}`} item={item} />)}
          </ul>
        )}
        {minor.length > 0 ? (
          <details className="group border-t border-[var(--line)]">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-[0.8125rem] text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] [&::-webkit-details-marker]:hidden">
              <span className="h-5 w-[3px] shrink-0 rounded-full bg-sky-500" aria-hidden />
              <span className="min-w-0 flex-1">{plural(minor.length, "business uses", "businesses use")} modules above what the plan covers</span>
              <span className="shrink-0 text-[0.75rem] font-semibold text-[var(--ink)] group-open:hidden">Show</span>
              <span className="hidden shrink-0 text-[0.75rem] font-semibold text-[var(--ink)] group-open:inline">Hide</span>
            </summary>
            <ul className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
              {minor.map((item) => <AttentionRow key={`${item.id}-${item.reason}`} item={item} />)}
            </ul>
          </details>
        ) : null}
      </section>

      {/* ── 2. How the business is doing ── */}
      <StatCards
        phone="compact"
        cards={[
          {
            label: "Monthly recurring",
            value: formatMoney(mrr),
            sub: `${payingCount} paying ${payingCount === 1 ? "customer" : "customers"}${atRiskMrr > 0 ? `, ${formatMoney(atRiskMrr)} more is overdue` : ""}`,
          },
          { label: "Collected this month", value: formatMoney(collectedThisMonth), sub: `${formatMoney(collectedAllTime)} in total`, href: PLATFORM_ROUTES.payments },
          {
            label: "Trials",
            value: String(trialsRunning),
            sub: `${trialsEndingSoon > 0 ? `${trialsEndingSoon} end within 7 days` : "None ending this week"}${trialsExpired > 0 ? `, ${trialsExpired} ended without converting` : ""}, ${onFreePlan} on the free plan`,
          },
          {
            label: "Signed in this week",
            value: signedInThisWeek === null ? "—" : `${signedInThisWeek} of ${activeOrgCount}`,
            sub: `${totalUsers} users, ${newThisMonth > 0 ? `${newThisMonth} new ${newThisMonth === 1 ? "business" : "businesses"} this month` : "no new businesses this month"}`,
          },
        ]}
      />
    </div>
  );
}

/** Who is on which plan: one bar, not a tile per plan. */
export function PlanMix({ planMix }: { planMix: PlanSlice[] }) {
  const planTotal = planMix.reduce((sum, slice) => sum + slice.count, 0);
  return (
    <section className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3.5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[0.8125rem] font-semibold text-[var(--ink)]">Plans</h2>
        <p className="text-[0.75rem] text-[var(--ink-muted)]">{planTotal} active</p>
      </div>
      {planTotal > 0 ? (
        <div className="mt-2.5 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Active businesses by plan">
          {planMix.filter((slice) => slice.count > 0).map((slice) => (
            <span
              key={slice.plan}
              className={PLAN_BAR[slice.plan] ?? "bg-[var(--ink-muted)]/35"}
              style={{ width: `${(slice.count / planTotal) * 100}%` }}
            />
          ))}
        </div>
      ) : null}
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5">
        {planMix.map((slice) => (
          <li key={slice.plan} className="flex items-center gap-1.5 text-[0.8125rem]">
            <span className={`h-2 w-2 rounded-full ${PLAN_BAR[slice.plan] ?? "bg-[var(--ink-muted)]/35"}`} aria-hidden />
            <span className="text-[var(--ink-muted)]">{planLabel(slice.plan)}</span>
            <span className={`font-semibold tabular-nums ${slice.count > 0 ? "text-[var(--ink)]" : "text-[var(--ink-muted)]/50"}`}>{slice.count}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

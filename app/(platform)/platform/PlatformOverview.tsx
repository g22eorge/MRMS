import { AttentionList, type AttentionLine } from "@/components/platform/AttentionList";
import { formatMoney } from "@/lib/currency";
import { StatCards } from "@/components/ui/StatCards";
import { attentionKey } from "@/lib/platform/attention-closed";
import type { MessageTrouble } from "@/lib/platform/message-health";
import { planLabel } from "@/lib/plan-labels";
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
  /** What would make this a new matter, such as the date a trial ended: a closed row comes back when it changes. */
  since?: string | number | null;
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
  lastErrorAt = null,
  closed = [],
  messagesInTrouble = { channels: "", which: "" },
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
  /** When the newest of them happened. */
  lastErrorAt?: number | null;
  /** Rows the reader closed (lib/platform/attention-closed.ts). */
  closed?: string[];
  /** Email, WhatsApp or SMS failing for a business; null when that could not be checked. */
  messagesInTrouble?: MessageTrouble | null;
}) {
  const lines: AttentionLine[] = [
    // Faults of the platform itself come above anything about one business.
    ...(messagesInTrouble?.channels !== "" ? [{
      key: attentionKey("messages", messagesInTrouble ? messagesInTrouble.which : `unchecked ${new Date().toDateString()}`), href: PLATFORM_ROUTES.messages, rank: 0 as const,
      title: messagesInTrouble ? `Messages are not going out: ${messagesInTrouble.channels}` : "Messages could not be checked", reason: "See messages",
    }] : []),
    ...(errorsToday > 0 ? [{
      key: attentionKey("errors", lastErrorAt), href: PLATFORM_ROUTES.errors, rank: 0 as const,
      title: `${errorsToday} server ${errorsToday === 1 ? "error" : "errors"} in the last 24 hours`, reason: "See errors",
    }] : []),
    ...[...attention].sort((a, b) => a.rank - b.rank).map((item) => ({
      key: attentionKey(item.id, item.reason, item.since), href: PLATFORM_ROUTES.org(item.id, item.tab),
      title: item.name, detail: item.detail, reason: item.reason, rank: item.rank, minor: item.minor,
    })),
  ];

  return (
    <div className="space-y-4">
      {/* ── 1. Needs attention ── */}
      <AttentionList lines={lines} closed={closed} />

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

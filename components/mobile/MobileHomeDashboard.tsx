/**
 * MobileHomeDashboard: the admin home screen below the lg breakpoint.
 *
 * Read top to bottom the way a phone is used:
 *   1. How is today going? One revenue figure, with the month and what is owed.
 *   2. The four things people tap most, within thumb reach.
 *   3. Today's flow of jobs in one quiet line.
 *   4. What needs doing: the same rows as the desktop "Needs action" card,
 *      the first few shown and the rest one tap away, so the phone and the
 *      desktop never disagree about what is waiting.
 *   5. The last jobs touched.
 *
 * Colour is kept for state (red, amber) and the brand accent; counts that are
 * merely informative stay in ink.
 */
import type { ReactNode } from "react";
import Link from "next/link";

import { MessagingAlertBar } from "@/app/(app)/dashboard/sections/MessagingAlertBar";
import type { NeedRow, NeedsActionData } from "@/app/(app)/dashboard/sections/needs-action-data";
import { formatMoneyCompact } from "@/lib/currency";
import { revenueBreakdown } from "@/lib/dashboard/revenue-breakdown";

type MobileQuickAction = {
  href: string;
  label: string;
  bg: string;
  icon: React.ReactNode;
};

export type MobileHomeProps = {
  userName: string;
  orgName: string;

  // Today
  receivedToday: number;
  completedToday: number;
  cashTodayValue: number;       // repairs collected today
  cashYesterdayValue: number;   // everything collected yesterday
  salesTodayValue: number;      // products (POS) today
  revenueTodayValue: number;    // everything collected today

  activeJobsCount: number;
  readyForPickupCount: number;

  // Month / financial
  revenueMtd: number;
  outstandingValue: number;

  currency: string;
  /**
   * "Good morning" and so on, worked out by the dashboard in the org's own
   * timezone so this screen and the desktop one always agree. It used to be
   * computed here in East Africa Time, which disagreed with the desktop
   * greeting for any org in another timezone.
   */
  greeting: string;
  /** Shown straight under the greeting: setup steps, Ask Duukar, own targets. */
  belowGreeting?: ReactNode;
  needsAction: NeedsActionData;
  quickActions?: MobileQuickAction[];
  recentJobs?: { id: string; device: string; statusLabel: string; dot: string; ago: string }[];
  /**
   * False for a business without the repair module: job counts and recent
   * jobs are left out and the money figures stand on their own.
   */
  showRepairs?: boolean;
  /** What the job money is called: Jobs for a business with a trade. */
  repairsLabel?: string;
};

/** Rows shown before "Show more". */
const NEEDS_VISIBLE = 4;

const SEV_BAR: Record<NeedRow["sev"], string> = {
  crit: "bg-red-400",
  warn: "bg-amber-400",
  info: "bg-[var(--line)]",
};
const SEV_TEXT: Record<NeedRow["sev"], string> = {
  crit: "text-red-400",
  warn: "text-amber-400",
  info: "text-[var(--ink)]",
};

function pct(cur: number, prev: number) {
  if (prev === 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

function NeedLink({ row, currency }: { row: NeedRow; currency: string }) {
  return (
    <Link href={row.href} className="flex items-center gap-3 px-4 py-3 active:bg-[var(--panel-strong)]">
      <span className={`h-8 w-[3px] shrink-0 rounded-full ${SEV_BAR[row.sev]}`} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.875rem] font-medium text-[var(--ink)]">{row.label}</span>
        <span className="block truncate text-[0.75rem] text-[var(--ink-muted)]">{row.sub}</span>
      </span>
      <span className={`shrink-0 font-bold tabular-nums ${SEV_TEXT[row.sev]} ${row.amount ? "text-[0.875rem]" : "text-[1rem]"}`}>
        {row.amount ? formatMoneyCompact(row.amount, currency) : row.count}
      </span>
    </Link>
  );
}

export function MobileHomeDashboard(p: MobileHomeProps) {
  const greeting = p.greeting;
  const firstName = p.userName.split(" ")[0];
  const revPct = pct(p.revenueTodayValue, p.cashYesterdayValue);
  const quickActions = p.quickActions ?? [];
  const showRepairs = p.showRepairs ?? true;

  // The top row of each group first, then the second of each, and so on, so the
  // few rows visible on a phone cover customers, money, stock and sales rather
  // than four rows from the first group.
  const liveGroups = p.needsAction.groups.map((g) => g.rows.filter((r) => r.count > 0));
  const depth = Math.max(0, ...liveGroups.map((r) => r.length));
  const rows = Array.from({ length: depth }, (_, i) => liveGroups.flatMap((g) => (g[i] ? [g[i]] : []))).flat();
  const shown = rows.slice(0, NEEDS_VISIBLE);
  const more = rows.slice(NEEDS_VISIBLE);
  const needsNote = showRepairs
    ? p.needsAction.jobsNeedingAction > 0 ? `${p.needsAction.jobsNeedingAction} ${p.needsAction.jobsNeedingAction === 1 ? "job" : "jobs"}` : null
    : rows.length > 0 ? `${rows.length} to do` : null;

  const flow = showRepairs
    ? [
        { label: "Active", value: p.activeJobsCount, href: "/jobs" },
        { label: "Ready", value: p.readyForPickupCount, href: "/jobs?status=READY_FOR_PICKUP" },
        { label: "In today", value: p.receivedToday, href: "/jobs" },
        { label: "Done today", value: p.completedToday, href: "/jobs?status=COMPLETED" },
      ]
    : [];

  return (
    <div className="lg:hidden -mx-4 space-y-4 px-4 pb-4">

      {/* ── Greeting ── */}
      <div className="pt-1">
        <p className="text-[1.25rem] font-bold leading-tight tracking-[-0.01em] text-[var(--ink)]">
          {greeting}, {firstName}
        </p>
        <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
          {new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Kampala" })}
          {" · "}<span className="font-semibold text-[var(--accent)]">{p.orgName}</span>
        </p>
      </div>
      {p.belowGreeting}

      {/* ── Today's money ── */}
      <Link href="/documents/receipts" className="block rounded-2xl border border-[var(--line)] bg-[var(--panel)] px-4 pb-3 pt-4 active:bg-[var(--panel-strong)]">
        <div className="flex items-center justify-between">
          <p className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">Revenue today</p>
          {revPct !== null ? (
            <span className={`rounded-full px-2 py-0.5 text-[0.6875rem] font-bold ${revPct >= 0 ? "bg-emerald-500/10 text-emerald-400" : "bg-red-500/10 text-red-400"}`}>
              {revPct >= 0 ? "↑" : "↓"} {Math.abs(revPct)}% vs yesterday
            </span>
          ) : null}
        </div>
        <p className="mt-1.5 text-[2rem] font-bold leading-none tracking-[-0.03em] tabular-nums text-[var(--accent)]">
          {formatMoneyCompact(p.revenueTodayValue, p.currency)}
        </p>
        <p className="mt-1.5 text-[0.75rem] text-[var(--ink-muted)]">
          {revenueBreakdown({ total: p.revenueTodayValue, repairs: p.cashTodayValue, products: p.salesTodayValue, showRepairs, repairsLabel: p.repairsLabel })
            .map((part) => `${part.label} ${formatMoneyCompact(part.amount, p.currency)}`)
            .join(" · ")}
        </p>
        <div className="mt-3 grid grid-cols-2 border-t border-[var(--line)] pt-3">
          <div>
            <p className="text-[0.6875rem] text-[var(--ink-muted)]">This month</p>
            <p className="text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(p.revenueMtd, p.currency)}</p>
          </div>
          <div className="border-l border-[var(--line)] pl-4">
            <p className="text-[0.6875rem] text-[var(--ink-muted)]">Owed to you</p>
            <p className={`text-[0.9375rem] font-bold tabular-nums ${p.outstandingValue > 0 ? "text-amber-400" : "text-[var(--ink)]"}`}>
              {formatMoneyCompact(p.outstandingValue, p.currency)}
            </p>
          </div>
        </div>
      </Link>

      {/* ── Quick actions, within thumb reach ── */}
      {quickActions.length > 0 ? (
        <div className={`grid gap-2 ${quickActions.length >= 4 ? "grid-cols-4" : quickActions.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {quickActions.map((a) => (
            <Link key={a.href} href={a.href} className="flex flex-col items-center gap-1.5 rounded-xl py-1 active:opacity-70">
              <span className={`flex h-12 w-12 items-center justify-center rounded-xl ${a.bg}`}>{a.icon}</span>
              <span className="text-[0.6875rem] font-semibold text-[var(--ink-muted)]">{a.label}</span>
            </Link>
          ))}
        </div>
      ) : null}

      {/* ── Today's flow of jobs ── */}
      {flow.length > 0 ? (
        <div className="grid grid-cols-4 divide-x divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--panel)]">
          {flow.map((f) => (
            <Link key={f.label} href={f.href} className="flex flex-col items-center py-3 active:bg-[var(--panel-strong)]">
              <span className={`text-[1.125rem] font-bold leading-none tabular-nums ${f.value > 0 ? "text-[var(--ink)]" : "text-[var(--ink-muted)]/40"}`}>{f.value}</span>
              <span className="mt-1 text-[0.6875rem] text-[var(--ink-muted)]">{f.label}</span>
            </Link>
          ))}
        </div>
      ) : null}

      {/* ── Messaging warning (closable) ── */}
      {p.needsAction.alert ? <MessagingAlertBar alert={p.needsAction.alert} variant="mobile" /> : null}

      {/* ── Needs action ── */}
      <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
        <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-2.5">
          <p className="text-[0.875rem] font-semibold text-[var(--ink)]">Needs action</p>
          {rows.length === 0 ? (
            <span className="text-[0.75rem] font-semibold text-emerald-400">all clear</span>
          ) : needsNote ? (
            <span className="text-[0.75rem] font-semibold text-amber-400">{needsNote}</span>
          ) : null}
        </div>
        {rows.length === 0 ? (
          <p className="px-4 py-4 text-[0.8125rem] text-[var(--ink-muted)]">Nothing is waiting on you.</p>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {shown.map((row) => <NeedLink key={row.key} row={row} currency={p.currency} />)}
            {more.length > 0 ? (
              // No JavaScript needed to expand: the rest sit in a <details>.
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-center gap-1.5 px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--accent)] active:bg-[var(--panel-strong)] [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">Show {more.length} more</span>
                  <span className="hidden group-open:inline">Show less</span>
                  <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="transition group-open:rotate-180">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </summary>
                <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
                  {more.map((row) => <NeedLink key={row.key} row={row} currency={p.currency} />)}
                </div>
              </details>
            ) : null}
          </div>
        )}
      </div>

      {/* ── Recent jobs ── */}
      {showRepairs && (p.recentJobs?.length ?? 0) > 0 ? (
        <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
            <p className="text-[0.875rem] font-semibold text-[var(--ink)]">Recent jobs</p>
            <Link href="/jobs" className="text-[0.75rem] font-semibold text-[var(--accent)]">All jobs</Link>
          </div>
          <div className="divide-y divide-[var(--line)]">
            {p.recentJobs!.map((j) => (
              <Link key={j.id} href={`/jobs/${j.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-[var(--panel-strong)]">
                <span className={`h-2 w-2 shrink-0 rounded-full ${j.dot}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.875rem] font-medium text-[var(--ink)]">{j.device || (p.repairsLabel ? "Unnamed job" : "Unnamed device")}</span>
                  <span className="block text-[0.75rem] text-[var(--ink-muted)]">{j.statusLabel}</span>
                </span>
                <span className="shrink-0 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{j.ago}</span>
              </Link>
            ))}
          </div>
        </div>
      ) : null}

    </div>
  );
}

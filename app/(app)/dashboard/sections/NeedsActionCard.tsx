import Link from "next/link";

import { formatMoneyCompact } from "@/lib/currency";

import { MessagingAlertBar } from "./MessagingAlertBar";
import type { NeedGroup, NeedRow, NeedsActionData } from "./needs-action-data";
import { Card, CardHead } from "./shared";

const SEV_MARK: Record<NeedRow["sev"], string> = {
  crit: "bg-[var(--dc-crit)]",
  warn: "bg-[var(--dc-warn)]",
  info: "bg-[var(--dc-line)]",
};
const SEV_TONE: Record<NeedRow["sev"], string> = {
  crit: "text-[var(--dc-crit)]",
  warn: "text-[var(--dc-warn)]",
  info: "text-[var(--dc-ink)]",
};

/**
 * Two columns of groups whose heights are as close as possible, each column
 * keeping the groups' original order. A group's height is its rows plus a
 * little for its heading. With four groups at most, trying every split is
 * cheap; the first best split wins, which keeps "Customers waiting" on the
 * left.
 */
export function splitEvenly<G extends { rows: unknown[] }>(groups: G[]): [G[], G[]] {
  const weight = (g: G) => g.rows.length + 0.5;
  let best: [G[], G[]] = [groups, []];
  let bestDiff = Infinity;
  for (let mask = 0; mask < 1 << groups.length; mask += 1) {
    if (mask & 1) continue; // the first group always opens the left column
    const left = groups.filter((_, i) => !(mask & (1 << i)));
    const right = groups.filter((_, i) => mask & (1 << i));
    const diff = Math.abs(left.reduce((n, g) => n + weight(g), 0) - right.reduce((n, g) => n + weight(g), 0));
    if (diff < bestDiff) {
      best = [left, right];
      bestDiff = diff;
    }
  }
  return best;
}

/**
 * "Needs action", grouped by what the reader will do: customers waiting,
 * money to collect, money out and stock, sales. Rows with nothing to do fold
 * into one "Also clear" line so the eye lands on real work, and broken
 * messaging is one warning with its cause rather than a count of history.
 */
export function NeedsActionCard({
  data,
  currency,
  showJobCount,
  className = "",
}: {
  data: NeedsActionData;
  currency: string;
  showJobCount: boolean;
  className?: string;
}) {
  const live = data.groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => r.count > 0) }))
    .filter((g) => g.rows.length > 0);
  const clear = data.groups.flatMap((g) => g.rows.filter((r) => r.count === 0).map((r) => r.label));
  const openRows = live.reduce((n, g) => n + g.rows.length, 0);
  const startHere = live[0]?.rows[0]?.key ?? null;

  const note = showJobCount
    ? data.jobsNeedingAction > 0 ? `${data.jobsNeedingAction} ${data.jobsNeedingAction === 1 ? "job" : "jobs"}` : null
    : openRows > 0 ? `${openRows} to do` : null;
  const allClear = openRows === 0 && !data.alert;

  const renderGroup = (group: NeedGroup) => (
    <div key={group.key} className="mb-3">
      <p className="px-2 pb-1 text-[0.625rem] font-semibold uppercase tracking-[0.06em] text-[var(--dc-ink-3)]">{group.title}</p>
      <div className="space-y-0.5">
        {group.rows.map((row) => (
          <Link
            key={row.key}
            href={row.href}
            className="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-[var(--dc-panel-2)]"
          >
            <span className={`h-8 w-[3px] shrink-0 rounded-full ${SEV_MARK[row.sev]}`} />
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[0.8125rem] text-[var(--dc-ink)]">
                {row.label}
                {row.key === startHere ? (
                  <span className="rounded-full bg-[var(--dc-accent)]/15 px-1.5 py-px text-[0.625rem] font-semibold uppercase tracking-[0.04em] text-[var(--dc-accent-2)]">
                    Start here
                  </span>
                ) : null}
              </p>
              <p className="truncate text-[0.6875rem] text-[var(--dc-ink-3)]">{row.sub}</p>
            </div>
            {/* Money rows show the amount; one with nothing owed (a ready
                job already paid for) shows its count, not "UGX 0". */}
            <p className={`ml-auto shrink-0 text-right font-bold tabular-nums ${SEV_TONE[row.sev]} ${row.amount ? "text-[0.8125rem]" : "text-[0.9375rem]"}`}>
              {row.amount ? formatMoneyCompact(row.amount, currency) : row.count}
            </p>
          </Link>
        ))}
      </div>
    </div>
  );

  const split = splitEvenly(live);

  return (
    <Card className={`flex flex-col p-5 ${className}`}>
      <CardHead
        title="Needs action"
        href={showJobCount ? "/jobs" : "/documents/invoices"}
        hrefLabel={showJobCount ? "Jobs →" : "Invoices →"}
        note={
          <span className={`text-[0.65625rem] font-semibold ${allClear ? "text-[var(--dc-good)]" : "text-[var(--dc-warn)]"}`}>
            {allClear ? "all clear" : note}
          </span>
        }
      />

      {data.alert ? <MessagingAlertBar alert={data.alert} /> : null}

      {/* One column at xl, where the card is a narrow side column. Below that
          it is full width, so the groups go into two columns of even height. */}
      <div className="lg:max-xl:hidden">{live.map(renderGroup)}</div>
      <div className="hidden gap-x-6 lg:max-xl:grid lg:max-xl:grid-cols-2">
        {split.map((col, i) => (
          <div key={i}>{col.map(renderGroup)}</div>
        ))}
      </div>

      {clear.length > 0 ? (
        <p className="mt-auto border-t border-[var(--dc-line)] px-2 pt-2.5 text-[0.6875rem] leading-relaxed text-[var(--dc-ink-3)]">
          {live.length === 0 ? "Nothing waiting: " : "Also clear: "}
          {clear.map((label) => label.toLowerCase()).join(", ")}
        </p>
      ) : null}
    </Card>
  );
}

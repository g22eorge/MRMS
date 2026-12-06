/**
 * Which sources bring leads that are won, and why the lost ones were lost.
 * Pure: the page hands in two counts and gets rows to show.
 */
import type { LeadSource, LeadStatus } from "@prisma/client";

export type SourceRow = { source: LeadSource; leads: number; won: number; lost: number; open: number; winRate: number | null };

const OPEN: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT"];

/**
 * One row for each source that has any leads, most leads first. The win rate
 * is won out of those decided (won or lost): leads still open have not failed
 * yet, and counting them would mark a busy new source as a poor one. A source
 * with nothing decided has no rate.
 */
export function sourceBreakdown(counts: Array<{ source: LeadSource; status: LeadStatus; count: number }>): SourceRow[] {
  const rows = new Map<LeadSource, SourceRow>();
  for (const { source, status, count } of counts) {
    const row = rows.get(source) ?? { source, leads: 0, won: 0, lost: 0, open: 0, winRate: null };
    row.leads += count;
    if (status === "WON") row.won += count;
    else if (status === "LOST") row.lost += count;
    else if (OPEN.includes(status)) row.open += count;
    rows.set(source, row);
  }
  return [...rows.values()]
    .map((row) => ({ ...row, winRate: row.won + row.lost > 0 ? Math.round((row.won / (row.won + row.lost)) * 100) : null }))
    .sort((a, b) => b.leads - a.leads || a.source.localeCompare(b.source));
}

export type LostReasonRow = { reason: string; count: number; share: number };

/** Lost leads by the reason given, most common first. No reason is its own row. */
export function lostReasonBreakdown(counts: Array<{ reason: string | null; count: number }>): LostReasonRow[] {
  const byReason = new Map<string, number>();
  for (const { reason, count } of counts) {
    const key = reason?.trim() || "No reason given";
    byReason.set(key, (byReason.get(key) ?? 0) + count);
  }
  const total = [...byReason.values()].reduce((a, b) => a + b, 0);
  return [...byReason.entries()]
    .map(([reason, count]) => ({ reason, count, share: total > 0 ? Math.round((count / total) * 100) : 0 }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason));
}

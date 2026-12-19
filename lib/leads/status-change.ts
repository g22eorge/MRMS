import type { LeadStatus } from "@prisma/client";

/**
 * The dates a lead takes when its status is set. Shared by the sales actions
 * and the Claude connector so both close, win and reopen a lead the same way.
 *
 * Saving a lead at the status it already has keeps its dates, so a win stays
 * in the month it was won (targets count wins by `convertedAt`).
 * `lostReason` must already be cleaned by the caller.
 */
export function leadStatusData(
  previous: LeadStatus,
  next: LeadStatus,
  lostReason: string | null | undefined,
  now: Date = new Date(),
) {
  if (next === previous) return next === "LOST" && lostReason ? { lostReason } : {};
  if (next === "WON") return { convertedAt: now, closedAt: null, lostReason: null };
  if (next === "LOST") return { convertedAt: null, closedAt: now, lostReason: lostReason || null };
  if (next === "STALE") return { convertedAt: null, closedAt: now, lostReason: null };
  return { convertedAt: null, closedAt: null, lostReason: null };
}

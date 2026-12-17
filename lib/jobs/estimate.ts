/**
 * The most days a job's estimate allows, or null when it can't be told.
 * Reads the stored range when there is one, else the words staff typed
 * ("Same day", "2 days", "3-4 days", "6 hours", "1-2 weeks").
 */
export function estimateMaxDays(estimate: {
  repairTimeline?: string | null;
  timelineMaxMinutes?: number | null;
}): number | null {
  if (estimate.timelineMaxMinutes && estimate.timelineMaxMinutes > 0) {
    return Math.max(1, Math.ceil(estimate.timelineMaxMinutes / (60 * 24)));
  }
  const words = estimate.repairTimeline?.trim().toLowerCase();
  if (!words) return null;
  if (words === "same day" || words === "today") return 1;
  const match = words.match(/^(\d+)(?:\s*(?:-|–|to)\s*(\d+))?\s*(hour|hr|h|day|d|week|wk|w)s?$/);
  if (!match) return null;
  const most = Number(match[2] ?? match[1]);
  const unit = match[3];
  if (unit.startsWith("h")) return Math.max(1, Math.ceil(most / 24));
  if (unit.startsWith("w")) return most * 7;
  return most;
}

/** Whole days since receipt is more than the estimate allows. */
export function pastEstimate(
  ageDays: number,
  estimate: { repairTimeline?: string | null; timelineMaxMinutes?: number | null },
): boolean {
  const most = estimateMaxDays(estimate);
  return most !== null && ageDays > most;
}

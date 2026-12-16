import { eatDateKey } from "@/lib/date-eat";

/**
 * The Jobs list's Date dropdown. Each choice is a plain from/to range, the
 * same `from` and `to` the list already reads, so a report's link with its
 * own dates still works and shows as "Other dates".
 */
export type JobDateChoice = { key: string; label: string; from: string; to: string };

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function jobDateChoices(now: Date = new Date()): JobDateChoice[] {
  const today = eatDateKey(now);
  const [y, m] = today.split("-").map(Number);
  const lastMonthYear = m === 1 ? y - 1 : y;
  const lastMonth = m === 1 ? 12 : m - 1;
  const lastMonthDays = new Date(Date.UTC(lastMonthYear, lastMonth, 0)).getUTCDate();
  return [
    { key: "all", label: "All dates", from: "", to: "" },
    { key: "this_month", label: "This month", from: `${y}-${pad(m)}-01`, to: "" },
    { key: "last_month", label: "Last month", from: `${lastMonthYear}-${pad(lastMonth)}-01`, to: `${lastMonthYear}-${pad(lastMonth)}-${pad(lastMonthDays)}` },
    { key: "last_30", label: "Last 30 days", from: eatDateKey(new Date(now.getTime() - 29 * 86_400_000)), to: "" },
  ];
}

/** The choice the list's from/to match, or "other" for dates set elsewhere. */
export function activeJobDateChoice(choices: JobDateChoice[], from = "", to = ""): string {
  return choices.find((c) => c.from === from && c.to === to)?.key ?? "other";
}

import { DEFAULT_ZONE, zonedInstant, zonedParts } from "@/lib/zoned-time";

/**
 * Calendar ranges in a business's own time zone.
 *
 * "Today" and "this month" are the organisation's, not the server's: pass
 * `org.timezone` as `zone`. Left out, the zone is Kampala, which is what the
 * server runs on, so a business in East Africa sees the same boundaries either
 * way. A range is inclusive: it ends on the last millisecond of its last day.
 */
export type DateRange = { start: Date; end: Date };

/** The calendar year, month (1-12) and day of the instant `at`, in `zone`. */
export function calendarDateIn(at: Date, zone: string = DEFAULT_ZONE): { year: number; month: number; day: number } {
  const p = zonedParts(at, zone);
  return { year: p.year, month: p.month, day: p.day };
}

/** Midnight on the 1st of the month containing `at`, `offsetMonths` months away. */
export function startOfMonthIn(at: Date, zone: string = DEFAULT_ZONE, offsetMonths = 0): Date {
  const { year, month } = calendarDateIn(at, zone);
  return zonedInstant(year, month + offsetMonths, 1, 0, 0, 0, 0, zone);
}

/** The last millisecond of the month containing `at`, `offsetMonths` months away. */
export function endOfMonthIn(at: Date, zone: string = DEFAULT_ZONE, offsetMonths = 0): Date {
  return new Date(startOfMonthIn(at, zone, offsetMonths + 1).getTime() - 1);
}

/** Midnight at the start of the day containing `at`, `offsetDays` days away. */
export function startOfDayIn(at: Date, zone: string = DEFAULT_ZONE, offsetDays = 0): Date {
  const { year, month, day } = calendarDateIn(at, zone);
  return zonedInstant(year, month, day + offsetDays, 0, 0, 0, 0, zone);
}

/** The last millisecond of the day containing `at`, `offsetDays` days away. */
export function endOfDayIn(at: Date, zone: string = DEFAULT_ZONE, offsetDays = 0): Date {
  return new Date(startOfDayIn(at, zone, offsetDays + 1).getTime() - 1);
}

/** Inclusive calendar month range. `month` is 1-indexed (January = 1). */
export function monthRange(year: number, month: number, zone: string = DEFAULT_ZONE): DateRange {
  const start = zonedInstant(year, month, 1, 0, 0, 0, 0, zone);
  const end = new Date(zonedInstant(year, month + 1, 1, 0, 0, 0, 0, zone).getTime() - 1);
  return { start, end };
}

/** Month range containing the given instant. */
export function monthRangeFromDate(date: Date, zone: string = DEFAULT_ZONE): DateRange {
  return { start: startOfMonthIn(date, zone), end: endOfMonthIn(date, zone) };
}

export function previousMonthRange(date: Date, zone: string = DEFAULT_ZONE): DateRange {
  return { start: startOfMonthIn(date, zone, -1), end: endOfMonthIn(date, zone, -1) };
}

/**
 * Inclusive calendar day containing the given instant.
 *
 * The business's day, not UTC's: a shop closing at 8pm in Kampala and a UTC
 * day boundary disagree by three hours, and a day figure that silently
 * includes three hours of yesterday is worse than none.
 */
export function dayRange(date: Date, zone: string = DEFAULT_ZONE): DateRange {
  return { start: startOfDayIn(date, zone), end: endOfDayIn(date, zone) };
}

/** The calendar day before the one containing `date`. For "versus yesterday". */
export function previousDayRange(date: Date, zone: string = DEFAULT_ZONE): DateRange {
  return { start: startOfDayIn(date, zone, -1), end: endOfDayIn(date, zone, -1) };
}

/** Inclusive week containing the given instant, Monday to Sunday. */
export function weekRange(date: Date, zone: string = DEFAULT_ZONE): DateRange {
  const daysSinceMonday = (zonedParts(date, zone).weekday + 6) % 7;
  return { start: startOfDayIn(date, zone, -daysSinceMonday), end: endOfDayIn(date, zone, 6 - daysSinceMonday) };
}

export function yearRange(year: number, zone: string = DEFAULT_ZONE): DateRange {
  const start = zonedInstant(year, 1, 1, 0, 0, 0, 0, zone);
  const end = new Date(zonedInstant(year + 1, 1, 1, 0, 0, 0, 0, zone).getTime() - 1);
  return { start, end };
}

export function monthLabel(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function monthSequence(endYear: number, endMonth: number, count: number, zone: string = DEFAULT_ZONE) {
  return Array.from({ length: count }, (_, idx) => {
    // Date.UTC only normalises a month that runs past either end of the year.
    const d = new Date(Date.UTC(endYear, endMonth - 1 - (count - 1 - idx), 1));
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    return { key: monthLabel(year, month), ...monthRange(year, month, zone) };
  });
}

/** The month containing `now` and the `count - 1` before it, newest first. */
export function recentMonths(count: number, zone: string = DEFAULT_ZONE, now: Date = new Date()): Array<{ year: number; month: number }> {
  const { year, month } = calendarDateIn(now, zone);
  return Array.from({ length: count }, (_, index) => {
    const d = new Date(Date.UTC(year, month - 1 - index, 1));
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
  });
}

export function daysBetween(start: Date, end: Date) {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 86_400_000));
}

/**
 * The period a finance statement covers, and the one it is compared with, in
 * the organisation's calendar. "month" is the given month against the month
 * before; "ytd" is January to the end of the given month against the same
 * months of the year before.
 */
export function statementPeriod(year: number, month: number, mode: "month" | "ytd", zone: string = DEFAULT_ZONE) {
  if (mode === "ytd") {
    return {
      current: { start: yearRange(year, zone).start, end: monthRange(year, month, zone).end },
      prior: { start: yearRange(year - 1, zone).start, end: monthRange(year - 1, month, zone).end },
    };
  }
  return { current: monthRange(year, month, zone), prior: monthRange(year, month - 1, zone) };
}

/**
 * The period a report download covers, from its `month` parameter: "2026-11"
 * is that month and "2026" is that whole year, both in the business's time
 * zone. Anything else is the current month. A year used to fall through to
 * the current month, so the Reports page's Year view downloaded the wrong
 * period without saying so.
 */
export function periodFromParam(value: string | null | undefined, zone: string = DEFAULT_ZONE, now: Date = new Date()): DateRange & { label: string } {
  const text = (value ?? "").trim();
  if (/^\d{4}$/.test(text)) {
    const year = Number(text);
    return { ...yearRange(year, zone), label: String(year) };
  }
  const match = /^(\d{4})-(\d{1,2})$/.exec(text);
  let year = match ? Number(match[1]) : NaN;
  let month = match ? Number(match[2]) : NaN;
  if (!match || month < 1 || month > 12) ({ year, month } = calendarDateIn(now, zone));
  return { ...monthRange(year, month, zone), label: monthLabel(year, month) };
}

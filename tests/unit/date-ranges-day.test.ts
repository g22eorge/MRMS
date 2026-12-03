import { describe, it, expect } from "bun:test";

import { dayRange, previousDayRange, weekRange, monthRangeFromDate } from "@/lib/date-ranges";
import { zonedParts } from "@/lib/zoned-time";

/**
 * Day and week windows.
 *
 * Two things here are easy to break and expensive when broken, so they are
 * pinned rather than assumed: the boundaries are the BUSINESS's (its time
 * zone, Kampala when none is given, never UTC and never whatever clock the
 * server is on), and the week starts on Monday.
 */
const iso = (d: Date) => d.toISOString();
const kampala = (d: Date) => zonedParts(d, "Africa/Kampala");

describe("a day is the business's calendar day", () => {
  it("runs from midnight to the last millisecond of the day in Kampala", () => {
    const r = dayRange(new Date("2026-08-31T11:22:05Z"));
    expect(iso(r.start)).toBe("2026-08-30T21:00:00.000Z");
    expect(iso(r.end)).toBe("2026-08-31T20:59:59.999Z");
  });

  it("is not the UTC day", () => {
    // The failure this prevents: a shop closing at 8pm in Kampala against a UTC
    // day boundary disagree by three hours, so "today" would silently include
    // three hours of yesterday's takings. 22:00 UTC is already tomorrow there.
    const r = dayRange(new Date("2026-08-31T22:00:00Z"));
    expect(iso(r.start)).toBe("2026-08-31T21:00:00.000Z");
    expect(kampala(r.start).day).toBe(1);
    expect(kampala(r.start).month).toBe(9);
  });

  it("follows another business's zone", () => {
    const at = new Date("2026-08-31T22:00:00Z");
    expect(iso(dayRange(at, "Africa/Accra").start)).toBe("2026-08-31T00:00:00.000Z");
    expect(iso(dayRange(at, "Asia/Dubai").start)).toBe("2026-08-31T20:00:00.000Z");
  });

  it("is 23 or 25 hours long across a daylight-saving change", () => {
    const spring = dayRange(new Date("2026-03-29T12:00:00Z"), "Europe/London");
    expect(spring.end.getTime() - spring.start.getTime()).toBe(23 * 3_600_000 - 1);
    const autumn = dayRange(new Date("2026-10-25T12:00:00Z"), "Europe/London");
    expect(autumn.end.getTime() - autumn.start.getTime()).toBe(25 * 3_600_000 - 1);
  });

  it("covers an instant early in the morning and late at night alike", () => {
    for (const hour of ["21:30", "03:30", "09:30", "20:30"]) {
      const at = new Date(`2026-08-${hour === "21:30" ? "30" : "31"}T${hour}:00Z`);
      const r = dayRange(at);
      expect(kampala(r.start).day).toBe(31);
      expect(at.getTime()).toBeGreaterThanOrEqual(r.start.getTime());
      expect(at.getTime()).toBeLessThanOrEqual(r.end.getTime());
    }
  });

  it("rolls back across a month boundary", () => {
    const r = previousDayRange(new Date("2026-09-01T06:00:00Z"));
    expect(kampala(r.start).month).toBe(8);
    expect(kampala(r.start).day).toBe(31);
  });

  it("rolls back across a year boundary", () => {
    const r = previousDayRange(new Date("2026-01-01T06:00:00Z"));
    expect(kampala(r.start)).toMatchObject({ year: 2025, month: 12, day: 31 });
  });
});

describe("a week starts on Monday", () => {
  it("puts a Monday at the start of its own week", () => {
    const r = weekRange(new Date("2026-08-31T06:00:00Z")); // 31 Aug 2026 is a Monday
    expect(kampala(r.start)).toMatchObject({ month: 8, day: 31, weekday: 1 });
    expect(kampala(r.end)).toMatchObject({ month: 9, day: 6, weekday: 0 });
  });

  it("puts a Sunday at the END of the week, not the start", () => {
    // Sunday is weekday 0, so the naive arithmetic puts it at the start of the
    // following week and moves a whole day of takings into the wrong week.
    const r = weekRange(new Date("2026-09-06T06:00:00Z"));
    expect(kampala(r.start)).toMatchObject({ month: 8, day: 31 });
    expect(kampala(r.end)).toMatchObject({ month: 9, day: 6 });
  });

  it("spans exactly seven calendar days", () => {
    const r = weekRange(new Date("2026-09-03T06:00:00Z"));
    expect(r.end.getTime() - r.start.getTime()).toBe(7 * 86_400_000 - 1);
  });
});

describe("the windows nest the way a reader expects", () => {
  it("a day sits inside its month", () => {
    const at = new Date("2026-08-15T07:00:00Z");
    const day = dayRange(at);
    const month = monthRangeFromDate(at);
    expect(day.start.getTime()).toBeGreaterThanOrEqual(month.start.getTime());
    expect(day.end.getTime()).toBeLessThanOrEqual(month.end.getTime());
  });

  it("yesterday never overlaps today", () => {
    const at = new Date("2026-08-31T07:00:00Z");
    expect(previousDayRange(at).end.getTime()).toBeLessThan(dayRange(at).start.getTime());
  });
});

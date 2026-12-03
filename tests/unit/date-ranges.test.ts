import { describe, expect, it } from "bun:test";
import {
  calendarDateIn,
  daysBetween,
  endOfMonthIn,
  monthLabel,
  monthRange,
  monthRangeFromDate,
  monthSequence,
  previousMonthRange,
  startOfMonthIn,
  yearRange,
} from "../../lib/date-ranges";

// Ranges are the business's calendar, whatever clock the process is on. With no
// zone given they are Kampala's (UTC+3): midnight there is 21:00 UTC.
const iso = (d: Date) => d.toISOString();

describe("monthRange()", () => {
  it("returns inclusive January 2025 bounds in Kampala by default", () => {
    const { start, end } = monthRange(2025, 1);
    expect(iso(start)).toBe("2024-12-31T21:00:00.000Z");
    expect(iso(end)).toBe("2025-01-31T20:59:59.999Z");
  });

  it("follows the organisation's zone", () => {
    expect(iso(monthRange(2025, 1, "Africa/Accra").start)).toBe("2025-01-01T00:00:00.000Z");
    expect(iso(monthRange(2025, 1, "Asia/Dubai").start)).toBe("2024-12-31T20:00:00.000Z");
  });

  it("rolls December into the next year", () => {
    expect(iso(monthRange(2025, 12).end)).toBe("2025-12-31T20:59:59.999Z");
  });
});

describe("monthRangeFromDate()", () => {
  it("matches monthRange for the same calendar month", () => {
    expect(monthRangeFromDate(new Date("2025-06-15T09:00:00Z"))).toEqual(monthRange(2025, 6));
  });

  it("puts an instant in the month it falls in for that business", () => {
    // 22:30 UTC on 31 May is already 1 June in Kampala, still 31 May in Accra.
    const at = new Date("2025-05-31T22:30:00Z");
    expect(monthRangeFromDate(at)).toEqual(monthRange(2025, 6));
    expect(monthRangeFromDate(at, "Africa/Accra")).toEqual(monthRange(2025, 5, "Africa/Accra"));
    expect(calendarDateIn(at)).toEqual({ year: 2025, month: 6, day: 1 });
    expect(calendarDateIn(at, "Africa/Accra")).toEqual({ year: 2025, month: 5, day: 31 });
  });
});

describe("previousMonthRange()", () => {
  it("steps back one month", () => {
    expect(previousMonthRange(new Date("2025-03-10T09:00:00Z"))).toEqual(monthRange(2025, 2));
  });

  it("steps back across a year boundary", () => {
    expect(previousMonthRange(new Date("2025-01-10T09:00:00Z"))).toEqual(monthRange(2024, 12));
  });
});

describe("startOfMonthIn() and endOfMonthIn()", () => {
  it("offset by whole months", () => {
    const at = new Date("2025-03-10T09:00:00Z");
    expect(startOfMonthIn(at, "Africa/Kampala", -1)).toEqual(monthRange(2025, 2).start);
    expect(endOfMonthIn(at, "Africa/Kampala", -1)).toEqual(monthRange(2025, 2).end);
    expect(endOfMonthIn(at)).toEqual(monthRange(2025, 3).end);
    expect(startOfMonthIn(at, "Africa/Kampala", 10)).toEqual(monthRange(2026, 1).start);
  });
});

describe("yearRange()", () => {
  it("spans the full calendar year", () => {
    const { start, end } = yearRange(2024);
    expect(iso(start)).toBe("2023-12-31T21:00:00.000Z");
    expect(iso(end)).toBe("2024-12-31T20:59:59.999Z");
  });
});

describe("monthLabel()", () => {
  it("zero-pads month", () => {
    expect(monthLabel(2025, 3)).toBe("2025-03");
  });
});

describe("monthSequence()", () => {
  it("returns ascending months ending at the anchor", () => {
    const seq = monthSequence(2025, 3, 2);
    expect(seq.map((m) => m.key)).toEqual(["2025-02", "2025-03"]);
    expect(seq[1].start).toEqual(monthRange(2025, 3).start);
  });

  it("runs back across a year boundary", () => {
    expect(monthSequence(2025, 2, 4).map((m) => m.key)).toEqual(["2024-11", "2024-12", "2025-01", "2025-02"]);
  });
});

describe("daysBetween()", () => {
  it("counts whole days between instants", () => {
    const start = new Date("2025-01-01T00:00:00");
    const end = new Date("2025-01-04T00:00:00");
    expect(daysBetween(start, end)).toBe(3);
  });
});

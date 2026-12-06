import { describe, expect, test } from "bun:test";

import { periodFromParam } from "@/lib/date-ranges";

const zone = "Africa/Kampala";
const now = new Date("2026-12-06T10:00:00Z");

describe("the period a report download covers", () => {
  test("a month", () => {
    const p = periodFromParam("2026-11", zone, now);
    expect(p.label).toBe("2026-11");
    expect(p.start.toISOString()).toBe("2026-10-31T21:00:00.000Z");
    expect(p.end.toISOString()).toBe("2026-11-30T20:59:59.999Z");
  });

  test("a whole year, not the current month", () => {
    const p = periodFromParam("2025", zone, now);
    expect(p.label).toBe("2025");
    expect(p.start.toISOString()).toBe("2024-12-31T21:00:00.000Z");
    expect(p.end.toISOString()).toBe("2025-12-31T20:59:59.999Z");
  });

  test("the current month for anything else", () => {
    for (const value of [null, "", "2026-13", "last", "2026-11-05"]) {
      expect(periodFromParam(value, zone, now).label).toBe("2026-12");
    }
  });
});

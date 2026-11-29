import { describe, expect, test } from "bun:test";

import { daysSince, deviceName } from "@/app/(app)/dashboard/sections/WorkList";

describe("role home helpers", () => {
  const now = new Date("2026-11-29T12:00:00Z");

  test("days since reads as today, one day, or n days", () => {
    expect(daysSince(new Date("2026-11-29T08:00:00Z"), now)).toEqual({ days: 0, label: "today" });
    expect(daysSince(new Date("2026-11-28T08:00:00Z"), now)).toEqual({ days: 1, label: "1 day" });
    expect(daysSince(new Date("2026-11-19T12:00:00Z"), now)).toEqual({ days: 10, label: "10 days" });
  });

  test("a date in the future never counts negative", () => {
    expect(daysSince(new Date("2026-12-01T00:00:00Z"), now).days).toBe(0);
  });

  test("device name drops Unknown and falls back", () => {
    expect(deviceName("Apple", "A1398")).toBe("Apple A1398");
    expect(deviceName("Unknown", null, "EIS/JOB/1")).toBe("EIS/JOB/1");
    expect(deviceName(null, "Unknown")).toBe("Device");
  });
});

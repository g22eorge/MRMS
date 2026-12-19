import { describe, expect, test } from "bun:test";

import { leadStatusData } from "@/lib/leads/status-change";

const now = new Date("2026-12-19T08:00:00Z");

describe("leadStatusData", () => {
  test("keeps the dates when the status does not change", () => {
    expect(leadStatusData("WON", "WON", null, now)).toEqual({});
    expect(leadStatusData("LOST", "LOST", "Price", now)).toEqual({ lostReason: "Price" });
  });

  test("wins, loses, goes stale and reopens", () => {
    expect(leadStatusData("NEW", "WON", null, now)).toEqual({ convertedAt: now, closedAt: null, lostReason: null });
    expect(leadStatusData("NEW", "LOST", "Timing", now)).toEqual({ convertedAt: null, closedAt: now, lostReason: "Timing" });
    expect(leadStatusData("NEW", "LOST", "", now)).toEqual({ convertedAt: null, closedAt: now, lostReason: null });
    expect(leadStatusData("NEW", "STALE", "Price", now)).toEqual({ convertedAt: null, closedAt: now, lostReason: null });
    expect(leadStatusData("STALE", "CONTACTED", null, now)).toEqual({ convertedAt: null, closedAt: null, lostReason: null });
  });
});

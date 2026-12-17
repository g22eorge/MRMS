import { describe, expect, it } from "bun:test";

import { estimateMaxDays, pastEstimate } from "@/lib/jobs/estimate";

describe("estimateMaxDays", () => {
  it("reads the stored range first", () => {
    expect(estimateMaxDays({ repairTimeline: "3-4 days", timelineMaxMinutes: 2 * 24 * 60 })).toBe(2);
    expect(estimateMaxDays({ timelineMaxMinutes: 90 })).toBe(1);
  });

  it("reads the words staff typed", () => {
    expect(estimateMaxDays({ repairTimeline: "Same day" })).toBe(1);
    expect(estimateMaxDays({ repairTimeline: "1 day" })).toBe(1);
    expect(estimateMaxDays({ repairTimeline: "3-4 days" })).toBe(4);
    expect(estimateMaxDays({ repairTimeline: "5–7 days" })).toBe(7);
    expect(estimateMaxDays({ repairTimeline: "6 hours" })).toBe(1);
    expect(estimateMaxDays({ repairTimeline: "1-2 weeks" })).toBe(14);
  });

  it("gives up on anything else", () => {
    expect(estimateMaxDays({ repairTimeline: "after parts arrive" })).toBeNull();
    expect(estimateMaxDays({ repairTimeline: "" })).toBeNull();
    expect(estimateMaxDays({})).toBeNull();
  });
});

describe("pastEstimate", () => {
  it("is past only once more whole days have gone than the estimate allows", () => {
    expect(pastEstimate(16, { repairTimeline: "3-4 days" })).toBe(true);
    expect(pastEstimate(4, { repairTimeline: "3-4 days" })).toBe(false);
    expect(pastEstimate(5, { repairTimeline: "3-4 days" })).toBe(true);
    expect(pastEstimate(30, { repairTimeline: "when the part comes" })).toBe(false);
  });
});

import { describe, expect, it } from "bun:test";

import {
  dateFilterForDocumentPeriod,
  matchesDocumentPeriod,
} from "../../lib/documents/period-filters";

describe("dateFilterForDocumentPeriod()", () => {
  const now = new Date(2026, 6, 15, 12, 0, 0);

  it("returns undefined for all", () => {
    expect(dateFilterForDocumentPeriod("all", now)).toBeUndefined();
  });

  it("returns gte for this_month", () => {
    // Midnight on 1 July in Kampala, whatever clock the process is on.
    const filter = dateFilterForDocumentPeriod("this_month", now);
    expect(filter?.gte?.toISOString()).toBe("2026-06-30T21:00:00.000Z");
    expect(dateFilterForDocumentPeriod("this_month", now, "Africa/Accra")?.gte?.toISOString()).toBe("2026-07-01T00:00:00.000Z");
  });

  it("returns bounded range for last_month", () => {
    const filter = dateFilterForDocumentPeriod("last_month", now);
    expect(filter?.gte?.toISOString()).toBe("2026-05-31T21:00:00.000Z");
    expect(filter?.lte?.toISOString()).toBe("2026-06-30T20:59:59.999Z");
  });
});

describe("matchesDocumentPeriod()", () => {
  const now = new Date(2026, 6, 15, 12, 0, 0);

  it("matches all periods", () => {
    expect(matchesDocumentPeriod(new Date(2020, 0, 1), "all", now)).toBe(true);
  });

  it("filters this_month", () => {
    expect(matchesDocumentPeriod(new Date(2026, 6, 10), "this_month", now)).toBe(true);
    expect(matchesDocumentPeriod(new Date(2026, 5, 28), "this_month", now)).toBe(false);
  });
});

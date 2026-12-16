import { describe, expect, test } from "bun:test";

import { activeJobDateChoice, jobDateChoices } from "@/lib/jobs/date-choices";

describe("jobDateChoices", () => {
  test("ranges follow Uganda's calendar", () => {
    // 22:30 UTC on 31 Dec is already 1 Jan in Kampala.
    const choices = jobDateChoices(new Date("2026-12-31T22:30:00Z"));
    const by = Object.fromEntries(choices.map((c) => [c.key, c]));
    expect(by.this_month).toMatchObject({ from: "2027-01-01", to: "" });
    expect(by.last_month).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(by.last_30.from).toBe("2026-12-03");
  });

  test("last month knows February's length", () => {
    const by = Object.fromEntries(jobDateChoices(new Date("2028-03-10T09:00:00Z")).map((c) => [c.key, c]));
    expect(by.last_month).toMatchObject({ from: "2028-02-01", to: "2028-02-29" });
  });

  test("dates set elsewhere show as other", () => {
    const choices = jobDateChoices(new Date("2026-12-16T09:00:00Z"));
    expect(activeJobDateChoice(choices)).toBe("all");
    expect(activeJobDateChoice(choices, "2026-12-01")).toBe("this_month");
    expect(activeJobDateChoice(choices, "2026-11-05", "2026-11-09")).toBe("other");
  });
});

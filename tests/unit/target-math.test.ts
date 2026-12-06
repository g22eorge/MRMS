import { describe, expect, test } from "bun:test";

import {
  barWidthPct,
  isTargetPeriodLabel,
  percentOfTarget,
  plainTargetPeriod,
  revenueTargetsForPeriod,
  shiftTargetPeriodLabel,
  targetPeriodKeys,
  targetPeriodLabel,
  yearTarget,
  type StoredTarget,
} from "@/lib/targets/target-math";

const row = (over: Partial<StoredTarget>): StoredTarget => ({
  userId: null,
  departmentId: null,
  branchId: null,
  metric: "REVENUE",
  period: "2026-11",
  periodLabel: null,
  targetRevenue: 0,
  targetValue: 0,
  ...over,
});

describe("share of a target reached", () => {
  test("a target beaten by more is shown as more than 100", () => {
    expect(percentOfTarget(135, 100)).toBe(135);
    expect(percentOfTarget(2_700_000, 2_000_000)).toBe(135);
  });
  test("short of the target", () => {
    expect(percentOfTarget(50, 200)).toBe(25);
    expect(percentOfTarget(0, 200)).toBe(0);
  });
  test("no target, no percentage", () => {
    expect(percentOfTarget(50, 0)).toBeNull();
  });
  test("the bar stops at full while the number does not", () => {
    expect(barWidthPct(135)).toBe(100);
    expect(barWidthPct(40)).toBe(40);
    expect(barWidthPct(null)).toBe(0);
  });
});

describe("the target for a year", () => {
  test("is the monthly targets added up", () => {
    expect(yearTarget(0, [100, 200, 300])).toBe(600);
  });
  test("is the yearly target when one is set, not both added", () => {
    expect(yearTarget(5000, [100, 200, 300])).toBe(5000);
  });
  test("is nothing when none is set", () => {
    expect(yearTarget(0, [])).toBe(0);
  });
});

describe("which stored periods a report period matches", () => {
  test("a month matches itself", () => {
    expect(targetPeriodKeys("2026-11")).toEqual(["2026-11"]);
  });
  test("a year matches itself and its twelve months", () => {
    const keys = targetPeriodKeys("2026");
    expect(keys).toHaveLength(13);
    expect(keys[0]).toBe("2026");
    expect(keys[1]).toBe("2026-01");
    expect(keys[12]).toBe("2026-12");
  });
  test("anything else matches nothing", () => {
    expect(targetPeriodKeys("2026-Q4")).toEqual([]);
    expect(targetPeriodKeys("")).toEqual([]);
  });
});

describe("revenue targets for a report period", () => {
  const rows: StoredTarget[] = [
    row({ period: "2026-10", targetRevenue: 1000 }),
    row({ period: "2026-11", targetRevenue: 2000 }),
    row({ period: "2025-11", targetRevenue: 9999 }),
    row({ userId: "u1", period: "2026-10", targetRevenue: 300 }),
    row({ userId: "u1", period: "2026-11", targetRevenue: 400 }),
    // Set on the Targets page: the kind in `period`, the month in `periodLabel`.
    row({ userId: "u2", period: "MONTHLY", periodLabel: "2026-11", targetValue: 700 }),
    row({ userId: "u2", period: "ANNUAL", periodLabel: "2026", targetValue: 9000 }),
    // Not revenue, a quarter, a department: none of these is a person's or the team's money target.
    row({ userId: "u1", period: "MONTHLY", periodLabel: "2026-11", metric: "JOBS_COMPLETED", targetValue: 50 }),
    row({ userId: "u1", period: "QUARTERLY", periodLabel: "2026-Q4", targetValue: 800 }),
    row({ departmentId: "d1", period: "MONTHLY", periodLabel: "2026-11", targetValue: 5000 }),
  ];

  test("a month takes that month's targets only", () => {
    const month = revenueTargetsForPeriod(rows, "2026-11");
    expect(month.team).toBe(2000);
    expect(month.byUser.get("u1")).toBe(400);
    expect(month.byUser.get("u2")).toBe(700);
  });

  test("a year adds up its months", () => {
    const year = revenueTargetsForPeriod(rows, "2026");
    expect(year.team).toBe(3000);
    expect(year.byUser.get("u1")).toBe(700);
  });

  test("a year uses the yearly target when one is set", () => {
    expect(revenueTargetsForPeriod(rows, "2026").byUser.get("u2")).toBe(9000);
  });

  test("another year's targets are not counted", () => {
    const year = revenueTargetsForPeriod(rows, "2025");
    expect(year.team).toBe(9999);
    expect(year.byUser.size).toBe(0);
  });

  test("no targets, no figures", () => {
    const none = revenueTargetsForPeriod([], "2026");
    expect(none.team).toBe(0);
    expect(none.byUser.size).toBe(0);
  });
});

describe("stepping the Targets page through periods", () => {
  test("the label of the period a date is in", () => {
    expect(targetPeriodLabel("MONTHLY", { year: 2026, month: 12 })).toBe("2026-12");
    expect(targetPeriodLabel("MONTHLY", { year: 2026, month: 3 })).toBe("2026-03");
    expect(targetPeriodLabel("QUARTERLY", { year: 2026, month: 12 })).toBe("2026-Q4");
    expect(targetPeriodLabel("QUARTERLY", { year: 2026, month: 4 })).toBe("2026-Q2");
    expect(targetPeriodLabel("ANNUAL", { year: 2026, month: 12 })).toBe("2026");
  });

  test("months carry over the year end both ways", () => {
    expect(shiftTargetPeriodLabel("MONTHLY", "2026-12", 1)).toBe("2027-01");
    expect(shiftTargetPeriodLabel("MONTHLY", "2026-01", -1)).toBe("2025-12");
    expect(shiftTargetPeriodLabel("MONTHLY", "2026-06", -1)).toBe("2026-05");
  });

  test("quarters carry over the year end both ways", () => {
    expect(shiftTargetPeriodLabel("QUARTERLY", "2026-Q4", 1)).toBe("2027-Q1");
    expect(shiftTargetPeriodLabel("QUARTERLY", "2026-Q1", -1)).toBe("2025-Q4");
    expect(shiftTargetPeriodLabel("QUARTERLY", "2026-Q2", 1)).toBe("2026-Q3");
  });

  test("years step by one", () => {
    expect(shiftTargetPeriodLabel("ANNUAL", "2026", -1)).toBe("2025");
    expect(shiftTargetPeriodLabel("ANNUAL", "2026", 1)).toBe("2027");
  });

  test("a label of another kind is not a period of this kind", () => {
    expect(isTargetPeriodLabel("ANNUAL", "2026-11")).toBe(false);
    expect(isTargetPeriodLabel("MONTHLY", "2026-13")).toBe(false);
    expect(isTargetPeriodLabel("QUARTERLY", "2026-Q5")).toBe(false);
    expect(isTargetPeriodLabel("MONTHLY", undefined)).toBe(false);
    expect(isTargetPeriodLabel("QUARTERLY", "2026-Q4")).toBe(true);
    expect(shiftTargetPeriodLabel("ANNUAL", "2026-11", 1)).toBe("2026-11");
  });

  test("periods in plain words", () => {
    expect(plainTargetPeriod("2026-12")).toBe("December 2026");
    expect(plainTargetPeriod("2026-Q4")).toBe("Quarter 4, 2026");
    expect(plainTargetPeriod("2026")).toBe("2026");
  });
});

import { describe, expect, test } from "bun:test";

import { calculatePay, payeFor } from "@/lib/payroll/calculate";
import { currentPayMonth, isPayMonth, payMonthName, payTaxesDueAt, recentPayMonths, shiftMonth } from "@/lib/payroll/months";

describe("PAYE from July 2026", () => {
  // The worked examples published with the new law.
  test.each([
    [0, 0], [335_000, 0], [350_000, 3_000], [410_000, 15_000], [450_000, 25_000],
    [485_000, 33_750], [1_000_000, 188_250], [10_000_000, 2_888_250], [12_000_000, 3_688_250],
  ])("on %p is %p", (gross, tax) => expect(payeFor(gross, "2026-12")).toBe(tax));

  test("a month before the rates kept is refused, not guessed", () => {
    expect(() => payeFor(500_000, "2026-06")).toThrow();
  });
});

describe("a month's pay", () => {
  const base = { month: "2026-12", basicPay: 900_000, extraPay: 100_000, paye: true, nssf: true, advanceTaken: 50_000 };

  test("takes PAYE and NSSF from the whole pay, extras included", () => {
    expect(calculatePay(base)).toEqual({
      gross: 1_000_000, paye: 188_250, nssfEmployee: 50_000, nssfEmployer: 100_000,
      advanceLimit: 761_750, net: 711_750, cost: 1_100_000,
    });
  });

  test("with both switched off the person gets all of it", () => {
    const r = calculatePay({ ...base, paye: false, nssf: false, advanceTaken: 0 });
    expect([r.paye, r.nssfEmployee, r.nssfEmployer, r.net, r.cost]).toEqual([0, 0, 0, 1_000_000, 1_000_000]);
  });

  test("everything taken off adds back to the pay", () => {
    for (const basicPay of [123_457, 335_001, 409_999.5, 777_777, 10_000_001]) {
      const r = calculatePay({ ...base, basicPay, extraPay: 0, advanceTaken: 1_000 });
      expect(r.net + r.paye + r.nssfEmployee + 1_000).toBeCloseTo(r.gross, 2);
    }
  });
});

describe("pay months", () => {
  test("run from the first rates kept to this month", () => {
    expect(isPayMonth("2026-12", "2026-12")).toBe(true);
    expect(isPayMonth("2027-01", "2026-12")).toBe(false);
    expect(isPayMonth("2026-06", "2026-12")).toBe(false);
    expect(isPayMonth("2026-13", "2027-01")).toBe(false);
    expect(recentPayMonths("2026-08", 6)).toEqual(["2026-08", "2026-07"]);
  });

  test("cross the year, and the taxes are due on the 15th of the next one", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(payTaxesDueAt("2026-12").toISOString()).toBe("2027-01-15T12:00:00.000Z");
    expect(payMonthName("2026-12")).toBe("December 2026");
  });

  test("the month is Kampala's: late on the 31st in London is already January", () => {
    expect(currentPayMonth(new Date("2026-12-31T22:00:00Z"))).toBe("2027-01");
  });
});

import { describe, it, expect } from "bun:test";

import { expensePaidDateKey } from "@/lib/finance/expense-paid-date";

const todayKey = "2026-12-06";

describe("expensePaidDateKey", () => {
  it("is today when a payment method is chosen and the date is empty", () => {
    expect(expensePaidDateKey({ method: "CASH", paidAtRaw: "", todayKey })).toBe(todayKey);
    expect(expensePaidDateKey({ method: "MOBILE_MONEY", paidAtRaw: "   ", todayKey })).toBe(todayKey);
    expect(expensePaidDateKey({ method: "CASH", paidAtRaw: null, todayKey })).toBe(todayKey);
  });

  it("keeps the date the person chose", () => {
    expect(expensePaidDateKey({ method: "CASH", paidAtRaw: "2026-11-30", todayKey })).toBe("2026-11-30");
    expect(expensePaidDateKey({ method: null, paidAtRaw: "2026-11-30", todayKey })).toBe("2026-11-30");
  });

  it("is owed when neither a method nor a date is given", () => {
    expect(expensePaidDateKey({ method: null, paidAtRaw: "", todayKey })).toBeNull();
    expect(expensePaidDateKey({ method: "", paidAtRaw: undefined, todayKey })).toBeNull();
  });
});

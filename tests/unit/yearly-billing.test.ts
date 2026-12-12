import { describe, expect, test } from "bun:test";

import { paidPeriod } from "@/lib/billing/subscription";
import { buildMerchantRef, parseMerchantRef } from "@/lib/pesapal";
import { monthsBought, priceForCycle, YEARLY_MONTHS_CHARGED } from "@/lib/plan-price-table";

describe("yearly billing", () => {
  test("a year costs ten months and buys twelve", () => {
    expect(YEARLY_MONTHS_CHARGED).toBe(10);
    expect(priceForCycle(75_000, "YEARLY")).toBe(750_000);
    expect(priceForCycle(75_000, "MONTHLY")).toBe(75_000);
    expect(monthsBought("YEARLY")).toBe(12);
    expect(monthsBought("MONTHLY")).toBe(1);
  });

  test("the payment reference carries the cycle there and back", () => {
    const yearly = parseMerchantRef(buildMerchantRef("org_eis-2", "GROWTH", "YEARLY"));
    expect(yearly).toEqual({ orgId: "org_eis-2", plan: "GROWTH", cycle: "YEARLY" });
    const monthly = parseMerchantRef(buildMerchantRef("org_1", "PREMIUM"));
    expect(monthly).toEqual({ orgId: "org_1", plan: "PREMIUM", cycle: "MONTHLY" });
  });

  test("a reference made before yearly billing existed still reads as monthly", () => {
    expect(parseMerchantRef("org_1-lq2x4a12345-E")).toEqual({ orgId: "org_1", plan: "ENTERPRISE", cycle: "MONTHLY" });
  });

  test("a yearly payment extends from the end of the time already paid", () => {
    const now = new Date("2026-12-12T00:00:00Z");
    const paidTo = new Date("2027-01-20T00:00:00Z");
    expect(paidPeriod(paidTo, now, 12)).toEqual({ start: paidTo, end: new Date("2028-01-20T00:00:00Z") });
    expect(paidPeriod(null, now, 12).end).toEqual(new Date("2027-12-12T00:00:00Z"));
    expect(paidPeriod(null, now).end).toEqual(new Date("2027-01-12T00:00:00Z"));
  });
});

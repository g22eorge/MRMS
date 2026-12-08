import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

/**
 * A bar on the dashboard's revenue chart opens the invoices behind it. The bar
 * is money received in the month (owner 2026-12-08, lib/finance/staff-revenue.ts),
 * so the list is the invoices a payment was received on in that month, of any
 * kind, repairs included.
 */
describe("the invoices behind a revenue bar", () => {
  const page = readFileSync("app/(app)/documents/invoices/page.tsx", "utf8");
  const trend = readFileSync("app/(app)/dashboard/sections/data.ts", "utf8");

  it("the bar is money received, bucketed by the month it came in", () => {
    expect(trend).toContain("loadMoneyReceivedSeries({ orgId, baseCurrency: currency, range, branchId: branch.branchId, bucketOf: monthOf })");
  });

  it("lists invoices by the month money was received on them, refunds aside", () => {
    expect(page).toContain("where.AND = [{ payments: { some: { ...CASH_IN_PAYMENT, receivedAt: inMonth } } }];");
    expect(page).not.toContain("completedAt: inMonth");
  });

  it("is where the bars lead", () => {
    const dashboard = readFileSync("app/(app)/dashboard/sections/AdminDashboard.tsx", "utf8");
    expect(dashboard).toContain("/documents/invoices?revenue=${m.key.slice(0, 7)}");
  });
});

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { revenueBreakdown } from "@/lib/dashboard/revenue-breakdown";
import { expenseExportStatus, expenseExportWhere } from "@/lib/finance/expense-export";
import { posSalesTotals } from "@/lib/pos/sales-totals";

/**
 * Three figures that disagreed with what sat next to them on the running app:
 * the POS "Today's sales" card and its list, the dashboard revenue total and
 * its breakdown, and the expenses export and the month figure above it.
 */
describe("POS figures count sales by the day they were made", () => {
  const range = { todayStart: new Date("2026-12-04T00:00:00Z"), monthStart: new Date("2026-12-01T00:00:00Z") };
  const sale = (createdAt: string, totalAmount: number, status = "PAID") => ({ createdAt: new Date(createdAt), status, totalAmount, currency: "UGX", exchangeRateToBase: null });

  it("adds today's sales, and the month's, by sale date", () => {
    const totals = posSalesTotals(
      [sale("2026-12-04T09:00:00Z", 30000), sale("2026-12-04T10:00:00Z", 20000, "OPEN"), sale("2026-12-02T10:00:00Z", 100000), sale("2026-11-30T10:00:00Z", 999000)],
      range,
      "UGX",
    );
    expect(totals).toEqual({ today: 50000, month: 150000, monthCount: 3, average: 50000 });
  });

  it("leaves out void sales and does not count an empty sale in the average", () => {
    const totals = posSalesTotals([sale("2026-12-04T09:00:00Z", 30000), sale("2026-12-04T09:30:00Z", 80000, "VOID"), sale("2026-12-04T10:00:00Z", 0, "OPEN")], range, "UGX");
    expect(totals).toEqual({ today: 30000, month: 30000, monthCount: 1, average: 30000 });
  });

  it("converts a foreign-currency sale", () => {
    const totals = posSalesTotals([{ createdAt: new Date("2026-12-04T09:00:00Z"), status: "PAID", totalAmount: 10, currency: "USD", exchangeRateToBase: 3700 }], range, "UGX");
    expect(totals.today).toBe(37000);
  });

  it("is what the POS page shows", () => {
    const page = readFileSync("app/(app)/pos/page.tsx", "utf8");
    expect(page).toContain("posSalesTotals(");
    expect(page).toContain("Received today");
  });
});

describe("the dashboard revenue parts add up to the total", () => {
  it("names what is neither a repair nor a product sale", () => {
    expect(revenueBreakdown({ total: 570000, repairs: 0, products: 30000, showRepairs: true })).toEqual([
      { label: "Repairs", amount: 0 },
      { label: "Products", amount: 30000 },
      { label: "Other", amount: 540000 },
    ]);
  });

  it("adds no third part when the two cover the total", () => {
    expect(revenueBreakdown({ total: 80000, repairs: 50000, products: 30000, showRepairs: true })).toEqual([
      { label: "Repairs", amount: 50000 },
      { label: "Products", amount: 30000 },
    ]);
  });

  it("folds repairs into Other for a shop that does no repairs", () => {
    expect(revenueBreakdown({ total: 80000, repairs: 50000, products: 30000, showRepairs: false })).toEqual([
      { label: "Products", amount: 30000 },
      { label: "Other", amount: 50000 },
    ]);
  });

  it("is what the dashboard shows, on desktop and phone", () => {
    expect(readFileSync("app/(app)/dashboard/sections/AdminDashboard.tsx", "utf8")).toContain("revenueBreakdown(");
    expect(readFileSync("components/mobile/MobileHomeDashboard.tsx", "utf8")).toContain("revenueBreakdown(");
  });
});

describe("the expenses export lists what the page counts", () => {
  const month = { start: new Date("2026-12-01T00:00:00Z"), end: new Date("2026-12-31T23:59:59Z") };

  it("takes expenses paid in the month and unpaid ones recorded in it, never a void", () => {
    expect(expenseExportWhere("org_1", month)).toEqual({
      orgId: "org_1",
      voidedAt: null,
      OR: [
        { paidAt: { gte: month.start, lte: month.end } },
        { paidAt: null, createdAt: { gte: month.start, lte: month.end } },
      ],
    });
  });

  it("says which rows are still owed", () => {
    expect(expenseExportStatus({ paidAt: null })).toBe("Unpaid");
    expect(expenseExportStatus({ paidAt: new Date("2026-12-03T00:00:00Z") })).toBe("Paid");
  });

  it("is what the export uses", () => {
    const route = readFileSync("app/api/reports/export/route.ts", "utf8");
    expect(route).toContain("expenseExportWhere(orgId, month)");
    expect(route).toContain("expenseExportStatus(e)");
  });
});

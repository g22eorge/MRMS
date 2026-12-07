import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

/**
 * A bar on the dashboard's revenue chart opens the invoices behind it. The bar
 * counts a repair in the month its job was completed and any other invoice in
 * the month money was received on it; the list has to use the same two rules,
 * or it shows invoices that belong to other months' bars.
 */
describe("the invoices behind a revenue bar", () => {
  const page = readFileSync("app/(app)/documents/invoices/page.tsx", "utf8");
  const trend = readFileSync("app/(app)/dashboard/sections/data.ts", "utf8");

  it("lists repairs by the month the job was completed, as the bar counts them", () => {
    expect(trend).toContain("status: { in: [...COMPLETED_JOB_STATUSES] },\n      completedAt: {");
    expect(page).toContain("{ job: { status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: inMonth } }");
  });

  it("lists other invoices by the month money was received, refunds aside, as the bar counts them", () => {
    // `...branch` is the ADR-012 branch condition ({} for every branch).
    expect(trend).toContain("where: { orgId, ...branch, ...CASH_IN_PAYMENT, receivedAt: { gte: rangeStart, lte: rangeEnd } }");
    expect(page).toContain('{ invoiceType: { not: "REPAIR" }, payments: { some: { ...CASH_IN_PAYMENT, receivedAt: inMonth } } }');
  });

  it("does not list every invoice paid in the month, which is a different set", () => {
    expect(page).not.toContain("where.payments = { some:");
  });

  it("is where the bars lead", () => {
    const dashboard = readFileSync("app/(app)/dashboard/sections/AdminDashboard.tsx", "utf8");
    expect(dashboard).toContain("/documents/invoices?revenue=${m.key.slice(0, 7)}");
  });
});

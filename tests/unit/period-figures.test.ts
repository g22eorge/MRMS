import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { statementPeriod } from "../../lib/date-ranges";
import { loadPeriodFigures, loadTechnicianCost, profitFigures } from "../../lib/finance/period-figures";
import { prisma } from "../../lib/prisma";

const read = (p: string) => readFileSync(p, "utf8");

describe("profitFigures()", () => {
  it("is money in less external repairs and cost of goods, then expenses and refunds", () => {
    expect(profitFigures({ moneyIn: 1000, technicianCost: 200, costOfGoods: 300, expenses: 150, refunds: 50 })).toEqual({
      grossProfit: 500,
      netProfit: 300,
    });
  });
});

describe("statementPeriod()", () => {
  it("starts a month at midnight in the organisation's zone, not the server's", () => {
    const { current, prior } = statementPeriod(2026, 9, "month", "Africa/Kampala");
    expect(current.start.toISOString()).toBe("2026-08-31T21:00:00.000Z");
    expect(current.end.toISOString()).toBe("2026-09-30T20:59:59.999Z");
    expect(prior.start.toISOString()).toBe("2026-07-31T21:00:00.000Z");
  });
  it("year to date runs from January to the end of the month, against the year before", () => {
    const { current, prior } = statementPeriod(2026, 3, "ytd", "Africa/Kampala");
    expect(current.start.toISOString()).toBe("2025-12-31T21:00:00.000Z");
    expect(current.end.toISOString()).toBe("2026-03-31T20:59:59.999Z");
    expect(prior.end.toISOString()).toBe("2025-03-31T20:59:59.999Z");
  });
});

describe("loadPeriodFigures()", () => {
  const orgId = `org_pf_${Date.now().toString(36)}`;
  const range = { start: new Date("2031-03-01T00:00:00Z"), end: new Date("2031-03-31T23:59:59Z") };
  const inside = new Date("2031-03-10T10:00:00Z");
  const outside = new Date("2031-04-02T10:00:00Z");

  beforeAll(async () => {
    await prisma.organization.create({ data: { id: orgId, name: "Period figures", slug: orgId } });
    const user = await prisma.user.create({ data: { id: `${orgId}_u`, orgId, email: `${orgId}@example.test`, name: "PF", role: "ADMIN" } });
    const client = await prisma.client.create({ data: { orgId, fullName: "PF client", phone: "0700000000" } });
    const job = (n: number, data: Record<string, unknown>) =>
      prisma.job.create({
        data: {
          orgId, jobNumber: `${orgId}-J${n}`, clientId: client.id, createdById: user.id,
          deviceType: "PHONE_ANDROID", brand: "X", model: "Y", issueDescription: "Z",
          repairPath: "EXTERNAL", ...data,
        } as never,
      });
    // Marked paid in the period, no payout rows: full cost counts.
    await job(1, { externalPaid: true, externalPaidAt: inside, externalTechFee: 40_000 });
    // Marked paid in the period with payout rows: only the payouts count, when paid.
    const withPayouts = await job(2, { externalPaid: true, externalPaidAt: inside, externalTechFee: 100_000 });
    await prisma.technicianPayout.create({ data: { orgId, jobId: withPayouts.id, amount: 60_000, paidAt: inside } });
    await prisma.technicianPayout.create({ data: { orgId, jobId: withPayouts.id, amount: 40_000, paidAt: outside } });
    // Old job marked paid by the client, with no invoice: money in.
    await job(3, { clientPaid: true, clientPaidAt: inside, clientBill: 250_000 });
    await prisma.expense.create({
      data: { orgId, expenseNumber: `${orgId}-E1`, description: "Rent", amount: 30_000, category: "RENT", paidAt: inside, createdById: user.id } as never,
    });
    await prisma.expense.create({
      data: { orgId, expenseNumber: `${orgId}-E2`, description: "Later", amount: 99_000, category: "RENT", paidAt: outside, createdById: user.id } as never,
    });
  });

  afterAll(async () => {
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  });

  it("counts payouts when paid, and a marked job with no payouts at its full cost", async () => {
    expect(await loadTechnicianCost(orgId, range)).toBe(100_000);
  });

  it("puts the parts together under one rule", async () => {
    const f = await loadPeriodFigures({ orgId, baseCurrency: "UGX", range });
    expect(f.moneyIn).toBe(250_000);
    expect(f.technicianCost).toBe(100_000);
    expect(f.costOfGoods).toBe(0);
    expect(f.expenses).toBe(30_000);
    expect(f.refunds).toBe(0);
    expect(f.grossProfit).toBe(150_000);
    expect(f.netProfit).toBe(120_000);
  });
});

describe("one profit figure (issue #26)", () => {
  it("Reports, the finance home and the P&L headline read loadPeriodFigures", () => {
    for (const page of ["app/(app)/reports/page.tsx", "app/(app)/finance/page.tsx", "app/(app)/finance/reports/pl/page.tsx"]) {
      expect(read(page)).toContain("loadPeriodFigures(");
    }
    const reports = read("app/(app)/reports/page.tsx");
    expect(reports).not.toContain("loadCogsForRange");
    expect(reports).not.toMatch(/const netProfit = grossProfit -/);
  });

  it("the P&L and cash flow screens take their period from the organisation's calendar", () => {
    for (const page of ["app/(app)/finance/reports/pl/page.tsx", "app/(app)/finance/reports/cash-flow/page.tsx"]) {
      const src = read(page);
      expect(src).toContain("statementPeriod(year, month, mode, org.timezone)");
      expect(src).not.toMatch(/const from = .*new Date\(year/);
    }
  });

  it("cash flow counts what was paid to external technicians", () => {
    const src = read("app/(app)/finance/reports/cash-flow/page.tsx");
    expect(src).toContain("loadTechnicianCost(orgId, period.current)");
    expect(src).toMatch(/totalOutflow = expensesTotal \+ supplierPaymentsTotal \+ technicianTotal \+ refundsTotal/);
  });
});

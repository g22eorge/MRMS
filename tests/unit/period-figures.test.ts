import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { statementPeriod } from "../../lib/date-ranges";
import { loadCostOfGoodsEvents, loadCostOfGoodsSold, loadPeriodFigures, loadTechnicianCost, profitFigures } from "../../lib/finance/period-figures";
import { prisma } from "../../lib/prisma";
import { mainBranch } from "./helpers";

const read = (p: string) => readFileSync(p, "utf8");

describe("profitFigures()", () => {
  it("is money in less refunds, external repairs and cost of goods, then expenses", () => {
    expect(profitFigures({ moneyIn: 1000, technicianCost: 200, costOfGoods: 300, expenses: 150, refunds: 50 })).toEqual({
      grossProfit: 450,
      netProfit: 300,
    });
  });
  it("takes bank and transfer charges off after expenses", () => {
    expect(profitFigures({ moneyIn: 1000, technicianCost: 200, costOfGoods: 300, expenses: 150, refunds: 50, bankCharges: 25 }).netProfit).toBe(275);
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
    const job = async (n: number, data: Record<string, unknown>) =>
      prisma.job.create({
        data: {
          orgId, branchId: await mainBranch(prisma, orgId), jobNumber: `${orgId}-J${n}`, clientId: client.id, createdById: user.id,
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
      data: { orgId, branchId: await mainBranch(prisma, orgId), expenseNumber: `${orgId}-E1`, description: "Rent", amount: 30_000, category: "RENT", paidAt: inside, createdById: user.id } as never,
    });
    await prisma.expense.create({
      data: { orgId, branchId: await mainBranch(prisma, orgId), expenseNumber: `${orgId}-E2`, description: "Later", amount: 99_000, category: "RENT", paidAt: outside, createdById: user.id } as never,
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
    expect(f.moneyReceived).toBe(250_000);
    expect(f.grossProfit).toBe(150_000);
    expect(f.netProfit).toBe(120_000);
  });
});

describe("cost of goods, one rule", () => {
  it("the dashboard buckets the shared events instead of computing its own", () => {
    const src = read("app/(app)/dashboard/sections/data.ts");
    // Every cost of goods the profit and loss counts, parts used on jobs included.
    expect(src).toContain("loadCostOfGoodsEvents(orgId, range, { branchId: branch.branchId })");
    expect(src).not.toContain("costAtSale");
  });

  it("the P&L trend buckets ledger entries by the organisation's months", () => {
    const src = read("app/(app)/finance/reports/pl/page.tsx");
    expect(src).toContain("monthRange(y, m, org.timezone)");
    expect(src).not.toContain("d.getMonth()");
  });
});

describe("loadCostOfGoodsEvents()", () => {
  const orgId = `org_cg_${Date.now().toString(36)}`;
  const paidAt = new Date("2031-05-10T10:00:00Z");
  const range = { start: new Date("2031-05-01T00:00:00Z"), end: new Date("2031-05-31T23:59:59Z") };

  beforeAll(async () => {
    await prisma.organization.create({ data: { id: orgId, name: "COGS", slug: orgId } });
    const user = await prisma.user.create({ data: { id: `${orgId}_u`, orgId, email: `${orgId}@example.test`, name: "CG", role: "ADMIN" } });
    const part = await prisma.part.create({ data: { orgId, name: "Cable", sku: `${orgId}-SKU`, unitCost: 1_000, qtyOnHand: 10 } as never });
    const invoice = async (n: number, invoiceType: string) =>
      prisma.invoice.create({
        data: {
          orgId, branchId: await mainBranch(prisma, orgId), invoiceNumber: `${orgId}-INV${n}`, invoiceType, status: "PAID", paidAt, costOfGoodsAt: paidAt, totalAmount: 4_000, paidAmount: 4_000,
          lines: { create: [{ orgId, description: "Cable", quantity: 2, unitPrice: 2_000, lineTotal: 4_000, sourceType: "Part", sourceId: part.id, costAtSale: 900 }] },
        } as never,
        select: { id: true },
      });
    await invoice(1, "MERCHANDISE");
    const repair = await invoice(2, "REPAIR");
    // One unit came back on the repair invoice.
    await prisma.creditNote.create({
      data: {
        orgId, branchId: await mainBranch(prisma, orgId), invoiceId: repair.id, creditNoteNumber: `${orgId}-CN1`, totalAmount: 2_000, issuedAt: paidAt, itemsReceivedBackAt: paidAt, createdById: user.id,
        items: { create: [{ partId: part.id, description: "Cable", quantity: 1, unitPrice: 2_000, lineTotal: 2_000 }] },
      } as never,
    });
  });
  afterAll(async () => {
    await prisma.organization.delete({ where: { id: orgId } }).catch(() => {});
  });

  it("uses the cost when sold, and takes returns off at the cost they were sold at", async () => {
    const events = await loadCostOfGoodsEvents(orgId, range);
    // The repair invoice's part line is not its cost: a repair is costed from
    // the parts fitted on its job (finding 52), and this one has no job.
    expect(events.map((e) => e.cost).sort((a, b) => a - b)).toEqual([-900, 1_800]);
    expect(await loadCostOfGoodsSold(orgId, range)).toBe(900);
  });

  it("salesOnly leaves out repair invoices and the credit notes on them", async () => {
    const events = await loadCostOfGoodsEvents(orgId, range, { salesOnly: true });
    expect(events.map((e) => e.cost)).toEqual([1_800]);
  });
});

describe("one profit figure (issue #26)", () => {
  it("Reports, the finance home and the P&L headline read loadPeriodFigures", () => {
    for (const page of ["app/(app)/reports/page.tsx", "app/(app)/finance/page.tsx"]) {
      expect(read(page)).toContain("loadPeriodFigures(");
    }
    // The P&L page and its spreadsheet download read it through loadProfitAndLoss.
    expect(read("app/(app)/finance/reports/pl/page.tsx")).toContain("loadProfitAndLoss({ orgId, baseCurrency: currency, period, branchId })");
    expect(read("lib/finance/statement-figures.ts")).toContain("loadPeriodFigures({ orgId, baseCurrency, range: period.current, branchId })");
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
    // The page's figures are loadCashFlow, shared with its spreadsheet download.
    expect(read("app/(app)/finance/reports/cash-flow/page.tsx")).toContain("await loadCashFlow({ orgId, baseCurrency: currency, period, branchId: branchView.where.branchId })");
    const src = read("lib/finance/statement-figures.ts");
    expect(src).toContain("loadTechnicianCost(orgId, period.current, branchId)");
    expect(src).toMatch(/totalOutflow = expensesTotal \+ supplierPaymentsTotal \+ technicianTotal \+ refundsTotal/);
  });
});

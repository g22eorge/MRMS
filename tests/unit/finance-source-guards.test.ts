import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

/**
 * Source-level guards for finance, dashboard, receipt and campaign fixes whose
 * paths need a database to run.
 */

const read = (p: string) => readFileSync(p, "utf8");

describe("bank page", () => {
  const src = read("app/(app)/finance/bank/page.tsx");
  it("scopes the month totals to the org", () => {
    expect(src).not.toMatch(/prisma\.bankTransaction\.aggregate\(/);
    expect(src).toContain(`db.bankTransaction.aggregate({\n        where: { orgId, type: "CREDIT"`);
    expect(src).toContain(`db.bankTransaction.aggregate({\n        where: { orgId, type: "DEBIT"`);
  });
});

describe("receipt edit cap", () => {
  const src = read("app/(app)/documents/receipts/page.tsx");
  const fn = src.slice(src.indexOf("async function updateReceiptAction"), src.indexOf("async function deleteReceiptAction"));
  it("caps at what is owed without this payment, for invoices and sales", () => {
    expect(fn).toContain("documentOwed({ ...doc, paidAmount: doc.paidAmount - toBase(source.amount) }, baseCurrency).base.owed");
    expect(fn).toContain("db.sale.findFirst");
    expect(fn).not.toContain("nextPaidAmount > invoice.totalAmount");
  });
});

describe("invoice list KPI", () => {
  const src = read("app/(app)/documents/invoices/page.tsx");
  it("sums base-currency balances for Outstanding", () => {
    expect(src).toContain("outstanding.reduce((s, i) => s + i.balanceBase, 0)");
  });
});

// Campaign sending is checked by what it does, against the database, in
// tests/unit/campaign-send.test.ts: a contact is claimed before it is
// messaged, and a refused send puts it back to pending.

describe("campaign actions", () => {
  const src = read("app/(app)/sales/campaigns/page.tsx");
  for (const name of ["createCampaign", "updateStatus", "deleteCampaign", "updateContactStatus"]) {
    it(`${name} checks the role and uses the fresh session's org`, () => {
      const start = src.indexOf(`async function ${name}(`);
      expect(start).toBeGreaterThan(-1);
      const fn = src.slice(start, src.indexOf("revalidatePath", start));
      expect(fn).toContain("if (!canOpenPage(\"/sales/campaigns\", actor))");
      expect(fn).not.toMatch(/orgDb\(user\.orgId\)/);
    });
  }
  it("refuses to delete a campaign that has sent messages", () => {
    const fn = src.slice(src.indexOf("async function deleteCampaign("), src.indexOf("async function updateContactStatus("));
    expect(fn.indexOf("sentCount > 0")).toBeLessThan(fn.indexOf("db.campaign.delete"));
  });

  // Adding people, changing a draft and the test send live in their own file
  // and share one gate. Each must pass through it before anything else.
  const actions = read("app/(app)/sales/campaigns/actions.ts");
  it("the shared gate checks the page and takes the org from the fresh session", () => {
    const gate = actions.slice(actions.indexOf("async function campaignActor("), actions.indexOf("const back ="));
    expect(gate).toContain("await requireOrgSession()");
    expect(gate).toContain("if (!canOpenPage(\"/sales/campaigns\", user)) redirect(\"/dashboard\")");
    expect(gate).toContain("if (write) assertOrgCanMutate(");
  });
  for (const [name, write] of [["countAudienceAction", false], ["addAudienceAction", true], ["findPeopleAction", false], ["updateCampaignAction", true], ["sendTestAction", true]] as const) {
    it(`${name} goes through the gate first`, () => {
      const start = actions.indexOf(`export async function ${name}(`);
      expect(start).toBeGreaterThan(-1);
      const firstLine = actions.slice(actions.indexOf("{\n", start) + 2).split("\n")[0];
      expect(firstLine).toContain(`await campaignActor(${write})`);
    });
  }
});

describe("org base currency, not APP_CURRENCY", () => {
  for (const file of [
    "app/(app)/dashboard/sections/SalesDashboard.tsx",
    "app/(app)/dashboard/sections/SalesRoleDashboards.tsx",
    "app/(app)/dashboard/sections/ManagerDashboard.tsx",
    "app/(app)/dashboard/sections/OpsDashboard.tsx",
    "app/(app)/finance/reports/cash-flow/page.tsx",
  ]) {
    it(file, () => {
      const src = read(file);
      expect(src).not.toContain("getAppCurrency()");
      expect(src).not.toContain(`BASE_CURRENCY = "UGX"`);
    });
  }
  it("export route: org currency and no swallowed database errors", () => {
    const src = read("app/api/reports/export/route.ts");
    expect(src).not.toContain("const currency = getAppCurrency();");
    expect(src).not.toContain(".catch(() => [])");
    expect(src).toContain("currency: normalizeCurrency(inv.currency, currency)");
  });
});

describe("money in excludes refunds", () => {
  it("cash-flow payment queries filter to incoming kinds and subtract refunds", () => {
    // The page's figures are loadCashFlow, shared with its spreadsheet download.
    expect(read("app/(app)/finance/reports/cash-flow/page.tsx")).toContain("await loadCashFlow({ orgId, baseCurrency: currency, period, branchId: branchView.where.branchId })");
    const src = read("lib/finance/statement-figures.ts");
    expect(src.match(/\.\.\.CASH_IN_PAYMENT, (invoiceId|saleId): \{ not: null \}/g)?.length).toBe(4);
    expect(src).toContain("refundsTotal");
  });
  it("reports cash in agrees with the channel breakdown", () => {
    const src = read("app/(app)/reports/page.tsx");
    // "Money in" on the page is money received less refunds, the one rule
    // for revenue (owner 2026-12-08); refunds are already taken off it.
    expect(src).toContain("const totalAllChannels = figures.moneyReceived;");
    expect(src).not.toContain("cashOutRefunds");
    expect(read("lib/finance/period-figures.ts")).toContain("[...refunds, ...refundPayments]");
  });
});

describe("finance dashboard", () => {
  const src = read("app/(app)/dashboard/sections/FinanceDashboard.tsx");
  it("sums base paidAmount directly and dates collections by receivedAt", () => {
    expect(src).toContain("invoiceTotals.reduce((s, g) => s + Number(g._sum.paidAmount ?? 0), 0)");
    // Summed by the database, not by reading every invoice (owner, 2026-12-20).
    expect(src).toContain("prisma.invoice.groupBy({");
    expect(src).toContain("...CASH_IN_PAYMENT, receivedAt: { gte: mtdStart }");
  });
  // Second review, finding 91: owed, overdue and their ages come from the
  // one rule (lib/finance/reconciliation.ts), which counts issued invoices
  // (never drafts) and till sales with money owing.
  it("overdue is the shared overdue rule", () => {
    expect(src).toContain("loadOverdueInvoiceTotals(");
    expect(src).toContain("const overdueCount = overdue.count;");
  });
  it("outstanding is the shared owed-to-you total, never drafts", () => {
    expect(src).toContain("const totalOutstanding = receivables.total;");
    expect(src).toContain("loadReceivablesTotal(orgId, currency, branch.branchId)");
  });
});

describe("admin dashboard", () => {
  const src = read("app/(app)/dashboard/sections/admin-data.ts");
  it("shows repairs only beside products", () => {
    expect(src).toContain("const cashTodayValue    = collectionsToday.repairs;");
  });
});

describe("quotation View invoice link", () => {
  const src = read("app/(app)/documents/quotations/[id]/page.tsx");
  it("links to the converted invoice", () => {
    expect(src).not.toContain(`href="/documents/invoices"`);
    expect(src).toContain("`/documents/invoices/${convertedInvoice.id}`");
  });
});

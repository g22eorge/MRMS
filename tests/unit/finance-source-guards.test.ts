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

describe("campaign send", () => {
  const src = read("app/api/campaigns/[id]/send/route.ts");
  // The contact is claimed (marked SENT) before sending, so two Send requests
  // cannot both message it. What must hold is that a send that failed, or
  // threw, puts the contact back to PENDING.
  it("claims a pending contact before sending", () => {
    const claim = src.indexOf('where: { id: contact.id, orgId, status: "PENDING" }');
    expect(claim).toBeGreaterThan(-1);
    expect(claim).toBeLessThan(src.indexOf("await sendMessage("));
  });
  it("puts the contact back when delivery fails or throws", () => {
    const failed = src.indexOf('if (sent.status === "FAILED") {');
    expect(failed).toBeGreaterThan(-1);
    expect(src.slice(failed, failed + 80)).toContain("await unclaim();");
    const thrown = src.indexOf("} catch (err) {", failed);
    expect(src.slice(thrown, thrown + 60)).toContain("await unclaim();");
    expect(src).toContain('data: { status: "PENDING", sentAt: null }');
  });
});

describe("campaign actions", () => {
  const src = read("app/(app)/sales/campaigns/page.tsx");
  for (const name of ["createCampaign", "updateStatus", "deleteCampaign", "addLeadsToCampaign", "updateContactStatus"]) {
    it(`${name} checks the role and uses the fresh session's org`, () => {
      const start = src.indexOf(`async function ${name}(`);
      expect(start).toBeGreaterThan(-1);
      const fn = src.slice(start, src.indexOf("revalidatePath", start));
      expect(fn).toContain("if (!canOpenPage(\"/sales/campaigns\", actor))");
      expect(fn).not.toMatch(/orgDb\(user\.orgId\)/);
    });
  }
  it("refuses to delete a campaign that has sent messages", () => {
    const fn = src.slice(src.indexOf("async function deleteCampaign("), src.indexOf("async function addLeadsToCampaign("));
    expect(fn.indexOf("sentCount > 0")).toBeLessThan(fn.indexOf("db.campaign.delete"));
  });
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
    const src = read("app/(app)/finance/reports/cash-flow/page.tsx");
    expect(src.match(/\.\.\.INCOMING_PAYMENT, (invoiceId|saleId): \{ not: null \}/g)?.length).toBe(4);
    expect(src).toContain("refundsTotal");
  });
  it("reports cash in agrees with the channel breakdown", () => {
    const src = read("app/(app)/reports/page.tsx");
    // "Money in" on the page is this total; the old separate cashIn figure
    // went with the six-figure strip.
    expect(src).toContain("const totalAllChannels = collectionsByChannel.total;");
    // Refund documents and refund-kind payments are both money out; the
    // union lives with the profit rule now (#26).
    expect(src).toContain("const cashOutRefunds = figures.refunds;");
    expect(read("lib/finance/period-figures.ts")).toContain("[...refunds, ...refundPayments]");
  });
});

describe("finance dashboard", () => {
  const src = read("app/(app)/dashboard/sections/FinanceDashboard.tsx");
  it("sums base paidAmount directly and dates collections by receivedAt", () => {
    expect(src).toContain("invoices.reduce((s, i) => s + i.paidAmount, 0)");
    expect(src).toContain("...INCOMING_PAYMENT, receivedAt: { gte: mtdStart }");
  });
  it("overdue is ISSUED, past due and still owing", () => {
    expect(src).toContain(`i.status === "ISSUED" && i.dueDate != null && i.dueDate < today && balanceOf(i) > 0`);
  });
});

describe("admin dashboard", () => {
  const src = read("app/(app)/dashboard/sections/admin-data.ts");
  it("shows repairs only beside products", () => {
    expect(src).toContain("const cashTodayValue    = collectionsToday.repairs;");
  });
});

describe("quotation View invoice link", () => {
  const src = read("app/(app)/sales/quotations/[id]/page.tsx");
  it("links to the converted invoice", () => {
    expect(src).not.toContain(`href="/documents/invoices"`);
    expect(src).toContain("`/documents/invoices/${convertedInvoice.id}`");
  });
});

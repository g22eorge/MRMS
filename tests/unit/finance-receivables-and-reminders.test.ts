import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { sumOwedBase } from "../../lib/finance/reconciliation";
import { isRemindableInvoiceStatus, REMINDABLE_INVOICE_STATUSES } from "../../lib/commercial/invoice-reminders";

const read = (p: string) => readFileSync(p, "utf8");

describe("sumOwedBase()", () => {
  it("converts a foreign total and its credit notes to base before subtracting base paidAmount", () => {
    // USD 100 at 3,700 = 370,000 base; credited USD 20 = 74,000; paid 100,000 base.
    const rows = [
      {
        totalAmount: 100,
        paidAmount: 100_000,
        currency: "USD",
        exchangeRateToBase: 3700,
        creditNotes: [{ totalAmount: 20, currency: "USD", exchangeRateToBase: 3700 }],
      },
    ];
    expect(sumOwedBase(rows, "UGX")).toEqual({ total: 196_000, count: 1 });
  });

  it("uses the parent rate for a foreign credit note with no rate of its own", () => {
    const rows = [
      {
        totalAmount: 100,
        paidAmount: 0,
        currency: "USD",
        exchangeRateToBase: 3700,
        creditNotes: [{ totalAmount: 100, currency: "USD", exchangeRateToBase: null }],
      },
    ];
    expect(sumOwedBase(rows, "UGX")).toEqual({ total: 0, count: 0 });
  });

  it("needs no conversion for base-currency rows and floors credit in favour at zero", () => {
    const rows = [
      { totalAmount: 160_000, paidAmount: 80_000, currency: "UGX", exchangeRateToBase: null, creditNotes: [{ totalAmount: 80_000, currency: "UGX", exchangeRateToBase: null }] },
      { totalAmount: 50_000, paidAmount: 60_000, currency: null, exchangeRateToBase: null, creditNotes: [] },
      { totalAmount: 30_000, paidAmount: 10_000, currency: "UGX", exchangeRateToBase: null, creditNotes: [] },
    ];
    expect(sumOwedBase(rows, "UGX")).toEqual({ total: 20_000, count: 1 });
  });
});

describe("receivables and overdue SQL", () => {
  const src = read("lib/finance/reconciliation.ts");

  it("no longer subtracts base paidAmount from a document-currency total in SQL", () => {
    expect(src).not.toMatch(/"totalAmount" - i\."paidAmount"\s*\n?\s*- COALESCE/);
    expect(src).toContain("documentOwed(row, baseCurrency).base.owed");
  });

  it("counts issued invoices only, and sales only once money was taken on them", () => {
    expect(src).toContain(`COALESCE(i."dueDate", i."issuedAt" + make_interval(days => \${termsDays}::int)) < \${overdueAt}`);
    expect(src).toContain(`WHERE i."orgId" = \${orgId} AND i."status" = 'ISSUED'\n`);
    expect(src).not.toContain(`i."status" NOT IN ('VOID', 'DRAFT')`);
    expect(src).toContain(`s."status" NOT IN ('VOID', 'RETURNED')`);
    expect(src).toContain(`OR EXISTS (SELECT 1 FROM "Payment" p WHERE p."saleId" = s.id AND p."kind" NOT IN ('REFUND', 'ADJUSTMENT'))`);
    // Or once it was let go on the client's credit (ADR-015).
    expect(src).toContain(`AND (s."creditAt" IS NOT NULL`);
  });

  it("takes the org's base currency", () => {
    expect(src).toContain("export async function loadReceivablesTotal(orgId: string, baseCurrency: string, branchId?: string | null)");
  });
});

describe("overdue reminders skip drafts", () => {
  it("only ISSUED invoices are remindable", () => {
    expect([...REMINDABLE_INVOICE_STATUSES]).toEqual(["ISSUED"]);
    expect(isRemindableInvoiceStatus("ISSUED")).toBe(true);
    expect(isRemindableInvoiceStatus("DRAFT")).toBe(false);
    expect(isRemindableInvoiceStatus("PAID")).toBe(false);
    expect(isRemindableInvoiceStatus("VOID")).toBe(false);
    expect(isRemindableInvoiceStatus(null)).toBe(false);
  });

  it("the bulk query no longer selects DRAFT", () => {
    const src = read("lib/commercial/invoice-reminders.ts");
    expect(src).not.toContain(`status: { in: ["ISSUED", "DRAFT"] }`);
    expect(src).toContain("status: { in: [...REMINDABLE_INVOICE_STATUSES] }");
  });
});

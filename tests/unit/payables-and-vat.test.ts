import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { vatFigures } from "../../lib/finance/vat";

const read = (p: string) => readFileSync(p, "utf8");
const base = { currency: "UGX", exchangeRateToBase: null };
const usd = { currency: "USD", exchangeRateToBase: 3700 };

describe("vatFigures()", () => {
  it("converts foreign documents to base currency before adding", () => {
    const f = vatFigures(
      {
        sales: [{ ...base, totalAmount: 118_000, vatAmount: 18_000 }, { ...usd, totalAmount: 118, vatAmount: 18 }],
        invoices: [{ ...usd, totalAmount: 236, lines: [{ taxAmount: 18 }, { taxAmount: 18 }] }],
        credits: [],
        bills: [{ ...usd, subtotal: 100, taxAmount: 18 }],
      },
      "UGX",
    );
    expect(f.pos).toEqual({ gross: 118_000 + 118 * 3700, vat: 18_000 + 18 * 3700 });
    expect(f.invoices).toEqual({ gross: 236 * 3700, vat: 36 * 3700 });
    expect(f.purchases).toEqual({ net: 370_000, vat: 66_600 });
    expect(f.netPayable).toBe(f.output.vat - 66_600);
  });

  it("takes credit notes off the output side at the parent's tax share", () => {
    const f = vatFigures(
      {
        sales: [{ ...base, totalAmount: 118_000, vatAmount: 18_000 }],
        invoices: [],
        credits: [{ ...base, totalAmount: 59_000, parent: { ...base, totalAmount: 118_000, vatAmount: 18_000 } }],
        bills: [],
      },
      "UGX",
    );
    expect(f.credits).toEqual({ gross: 59_000, vat: 9_000, count: 1 });
    expect(f.output).toEqual({ gross: 59_000, vat: 9_000, net: 50_000 });
    expect(f.netPayable).toBe(9_000);
  });

  it("uses the parent's rate for a foreign credit note with none of its own, and no tax when the parent had none", () => {
    const f = vatFigures(
      {
        sales: [],
        invoices: [],
        credits: [
          { currency: "USD", exchangeRateToBase: null, totalAmount: 59, parent: { ...usd, totalAmount: 118, vatAmount: 18 } },
          { ...base, totalAmount: 10_000, parent: { ...base, totalAmount: 20_000, vatAmount: 0 } },
        ],
        bills: [],
      },
      "UGX",
    );
    expect(f.credits.gross).toBe(59 * 3700 + 10_000);
    expect(f.credits.vat).toBeCloseTo(9 * 3700, 6);
  });
});

describe("one payables figure (issue #29)", () => {
  it("open expenses are totalled at amount less paid", () => {
    const src = read("lib/finance/reconciliation.ts");
    expect(src).toContain('SUM(GREATEST(amount - "paidAmount", 0))');
  });

  it("the three screens read loadPayables and none sums bill balances itself", () => {
    for (const page of ["app/(app)/payables/page.tsx", "app/(app)/finance/page.tsx", "app/(app)/reports/page.tsx"]) {
      const src = read(page);
      expect(src).toContain("loadPayables(");
      expect(src).not.toMatch(/supplierBill\s*\.aggregate/);
      expect(src).not.toMatch(/supplierBill\s*\n\s*\.aggregate/);
    }
  });

  it("the VAT report reads loadVatFigures and queries nothing itself", () => {
    const src = read("app/(app)/finance/reports/vat/page.tsx");
    expect(src).toContain("loadVatFigures(");
    expect(src).not.toContain("prisma.");
  });
});

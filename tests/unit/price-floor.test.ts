import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { findLineBelowMinimum } from "@/lib/commercial/price-floor";

const parts = [
  { id: "screen", name: "Screen", sellingPrice: 100_000 },
  { id: "cable", name: "Cable", sellingPrice: null },
];

describe("a product's minimum price on an invoice", () => {
  test("a home-currency line below the minimum is refused, at or above is not", () => {
    expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 99_999 }], parts, { rateToHome: 1 })?.part.name).toBe("Screen");
    expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 100_000 }], parts, { rateToHome: 1 })).toBeNull();
    expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 120_000 }], parts, { rateToHome: 1 })).toBeNull();
  });

  test("a line in another currency is compared at the invoice's rate", () => {
    // 100,000 at 3,700 is 27.03 rounded up; 27.02 is below, 20 is far below.
    expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 27.03 }], parts, { rateToHome: 3700 })).toBeNull();
    expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 27.02 }], parts, { rateToHome: 3700 })?.part.id).toBe("screen");
    expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 20 }], parts, { rateToHome: 3700 })?.line.unitPrice).toBe(20);
  });

  test("a foreign price is not passed just because its number is small or large", () => {
    // 100,000 dollars is far above; 27 "units" read as home money would not be.
    expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 27.03 }], parts, { rateToHome: 1 })).not.toBeNull();
  });

  test("a line with no product, or a product with no selling price, has no minimum", () => {
    expect(findLineBelowMinimum([{ partId: null, unitPrice: 1 }, { unitPrice: 0 }, { partId: "cable", unitPrice: 1 }], parts, { rateToHome: 1 })).toBeNull();
  });

  test("the first line below its minimum is the one named", () => {
    const lines = [
      { partId: "screen", unitPrice: 100_000 },
      { partId: "screen", unitPrice: 50_000 },
      { partId: "screen", unitPrice: 10 },
    ];
    expect(findLineBelowMinimum(lines, parts, { rateToHome: 1 })?.line).toBe(lines[1]);
  });

  describe("editing an invoice", () => {
    const alreadySaved = [{ partId: "screen", unitPrice: 80_000 }]; // accepted before the minimum went up

    test("a price already on the invoice may be saved again", () => {
      expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 80_000 }], parts, { rateToHome: 1, alreadySaved })).toBeNull();
      expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 90_000 }], parts, { rateToHome: 1, alreadySaved })).toBeNull();
    });

    test("lowering it further is refused", () => {
      expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 79_000 }], parts, { rateToHome: 1, alreadySaved })).not.toBeNull();
    });

    test("a saved price for one product does not excuse another", () => {
      const saved = [{ partId: "cable", unitPrice: 1 }];
      expect(findLineBelowMinimum([{ partId: "screen", unitPrice: 1 }], parts, { rateToHome: 1, alreadySaved: saved })).not.toBeNull();
    });

    test("in another currency, a new product line below the minimum is refused", () => {
      const saved = [{ partId: "screen", unitPrice: 30 }];
      const lines = [{ partId: "screen", unitPrice: 30 }, { partId: "screen", unitPrice: 12 }];
      expect(findLineBelowMinimum(lines, parts, { rateToHome: 3700, alreadySaved: saved })?.line).toBe(lines[1]);
    });
  });
});

describe("the wholesale price is the minimum where it applies", () => {
  const soap = [{ id: "soap", name: "Soap", sellingPrice: 5_000, wholesalePrice: 4_000, wholesaleMinQty: 12 }];

  test("a wholesale client may have it at any quantity, but not lower", () => {
    expect(findLineBelowMinimum([{ partId: "soap", unitPrice: 4_000, quantity: 1 }], soap, { rateToHome: 1, wholesaleClient: true })).toBeNull();
    expect(findLineBelowMinimum([{ partId: "soap", unitPrice: 3_999, quantity: 1 }], soap, { rateToHome: 1, wholesaleClient: true })?.part.sellingPrice).toBe(4_000);
  });

  test("anyone else gets it from the item's quantity, counted over all lines", () => {
    expect(findLineBelowMinimum([{ partId: "soap", unitPrice: 4_000, quantity: 11 }], soap, { rateToHome: 1 })?.part.sellingPrice).toBe(5_000);
    expect(findLineBelowMinimum([{ partId: "soap", unitPrice: 4_000, quantity: 6 }, { partId: "soap", unitPrice: 4_000, quantity: 6 }], soap, { rateToHome: 1 })).toBeNull();
  });
});

describe("the invoice pages enforce it on the server", () => {
  const create = readFileSync("app/(app)/documents/invoices/page.tsx", "utf8");
  const edit = readFileSync("app/(app)/documents/invoices/[id]/page.tsx", "utf8");

  test("a new invoice is checked at its own rate", () => {
    expect(create).toContain("findLineBelowMinimum(items, validParts, { rateToHome, wholesaleClient: knownClient?.wholesale })");
    expect(create).toContain("const rateToHome = money.exchangeRateToBase ?? 1;");
  });

  test("an edited invoice is checked at the invoice's rate, before stock or lines are touched", () => {
    const check = edit.indexOf("findLineBelowMinimum(items, editTaxParts");
    expect(check).toBeGreaterThan(-1);
    expect(edit).toContain("invoiceCurrency === baseCurrency ? 1 : target.exchangeRateToBase");
    expect(edit).toContain("rateToHome: editRateToHome");
    // The rate and the minimum are read from this business's own records.
    expect(edit).toMatch(/where: \{ id: fdId, orgId: orgId \},\s*select: \{[^}]*exchangeRateToBase: true/);
    expect(edit).toMatch(/where: \{ id: \{ in: editPartIds \}, orgId \},\s*select: \{[^}]*sellingPrice: true/);
    // Refused before anything is written.
    expect(check).toBeLessThan(edit.indexOf("const oldLinesForStock"));
    expect(check).toBeLessThan(edit.indexOf("syncInvoicePaymentState(tx"));
  });
});

import { describe, expect, test } from "bun:test";

import {
  priceCameFromProduct,
  priceInDocCurrency,
  reconvertProductLines,
  type ProductPriceMarks,
} from "@/lib/forms/product-price-conversion";

const usd = (rate: number | null) => ({ homeCurrency: "UGX", currency: "USD", rate });
const home = { homeCurrency: "UGX", currency: "UGX", rate: null };

describe("a product's price in the invoice's currency", () => {
  test("the home currency needs no conversion", () => {
    expect(priceInDocCurrency(100_000, home)).toBe(100_000);
  });

  test("another currency divides by the rate and rounds up to the cent", () => {
    expect(priceInDocCurrency(100_000, usd(3700))).toBe(27.03); // 27.027...
    expect(priceInDocCurrency(74_000, usd(3700))).toBe(20); // exact, not 20.01
  });

  test("a currency with no cents rounds up to a whole unit", () => {
    expect(priceInDocCurrency(100_000, { homeCurrency: "UGX", currency: "JPY", rate: 24.3 })).toBe(4116);
  });

  test("with no rate yet the home price is shown, to be converted once there is one", () => {
    expect(priceInDocCurrency(100_000, usd(null))).toBe(100_000);
    expect(priceInDocCurrency(100_000, usd(0))).toBe(100_000);
    expect(priceInDocCurrency(100_000, usd(Number.NaN))).toBe(100_000);
  });

  test("the converted price never falls below the product's minimum", () => {
    for (const price of [1, 999, 12_345, 100_000, 2_499_999]) {
      for (const rate of [3650, 3700.5, 3712.37]) {
        expect(priceInDocCurrency(price, usd(rate)) * rate).toBeGreaterThanOrEqual(price - 1e-6);
      }
    }
  });
});

describe("converting again when the rate or currency changes", () => {
  // Product picked before any rate was typed: the box holds the home price.
  const lines = [
    { key: 1, partId: "screen", description: "Screen", unitPrice: 100_000 },
    { key: 2, partId: "", description: "Labour", unitPrice: 50 },
    { key: 3, partId: "battery", description: "Battery", unitPrice: 30 },
  ];
  const marks: ProductPriceMarks = {
    1: { partId: "screen", homePrice: 100_000, price: 100_000 },
    // The battery was picked, then its price was typed over by hand.
    3: { partId: "battery", homePrice: 74_000, price: 74_000 },
  };

  test("the rate typed after the product still converts the product's price", () => {
    const result = reconvertProductLines(lines, marks, usd(3700));
    expect(result.changed).toBe(true);
    expect(result.lines[0].unitPrice).toBe(27.03);
    expect(result.marks[1]).toEqual({ partId: "screen", homePrice: 100_000, price: 27.03 });
  });

  test("a line with no product and a hand-typed price are left as typed", () => {
    const result = reconvertProductLines(lines, marks, usd(3700));
    expect(result.lines[1]).toBe(lines[1]);
    expect(result.lines[2]).toBe(lines[2]);
    expect(result.lines[2].unitPrice).toBe(30);
  });

  test("the result does not depend on the order: rate first or product first", () => {
    // Rate first: the product is picked at the rate, as the form always did.
    const rateFirst = priceInDocCurrency(100_000, usd(3700));
    // Product first, then the rate typed one key at a time.
    let state = { lines, marks };
    for (const typed of [3, 37, 370, 3700]) {
      const next = reconvertProductLines(state.lines, state.marks, usd(typed));
      state = { lines: next.lines, marks: next.marks };
    }
    expect(state.lines[0].unitPrice).toBe(rateFirst);
  });

  test("a changed rate converts from the home price, not from the last converted price", () => {
    const first = reconvertProductLines(lines, marks, usd(3700));
    const second = reconvertProductLines(first.lines, first.marks, usd(3800));
    expect(second.lines[0].unitPrice).toBe(priceInDocCurrency(100_000, usd(3800)));
  });

  test("going back to the home currency puts the home price back", () => {
    const converted = reconvertProductLines(lines, marks, usd(3700));
    const back = reconvertProductLines(converted.lines, converted.marks, home);
    expect(back.lines[0].unitPrice).toBe(100_000);
  });

  test("a converted price typed over by hand is no longer followed", () => {
    const converted = reconvertProductLines(lines, marks, usd(3700));
    const typedOver = converted.lines.map((line) => (line.key === 1 ? { ...line, unitPrice: 35 } : line));
    const again = reconvertProductLines(typedOver, converted.marks, usd(3800));
    expect(again.changed).toBe(false);
    expect(again.lines[0].unitPrice).toBe(35);
  });

  test("a line whose product was changed or cleared is not converted from the old product", () => {
    const swapped = [{ key: 1, partId: "other", description: "Other", unitPrice: 100_000 }];
    expect(reconvertProductLines(swapped, marks, usd(3700)).changed).toBe(false);
    const cleared = [{ key: 1, partId: "", description: "Screen, typed", unitPrice: 100_000 }];
    expect(reconvertProductLines(cleared, marks, usd(3700)).changed).toBe(false);
    expect(priceCameFromProduct(cleared[0], marks[1])).toBe(false);
  });

  test("nothing to change hands back the same lines", () => {
    const result = reconvertProductLines(lines, marks, home);
    expect(result.changed).toBe(false);
    expect(result.lines).toBe(lines);
    expect(result.marks).toBe(marks);
  });
});

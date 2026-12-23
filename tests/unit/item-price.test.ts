/** Wholesale prices (ADR-015): who gets them, and what a line costs when the client or quantity changes. */
import { expect, test } from "bun:test";

import { repriceLine, unitPriceFor } from "@/lib/inventory/item-price";

const soda = { sellingPrice: 1000, wholesalePrice: 800, wholesaleMinQty: 12 };
const walkIn = (units: number) => ({ wholesaleClient: false, units });

test("anyone gets the wholesale price from the set quantity, a wholesale client always", () => {
  expect(unitPriceFor(soda, walkIn(11))).toBe(1000);
  expect(unitPriceFor(soda, walkIn(12))).toBe(800);
  expect(unitPriceFor(soda, { wholesaleClient: true, units: 1 })).toBe(800);
});

test("no wholesale price, or no quantity set, leaves the normal price", () => {
  expect(unitPriceFor({ sellingPrice: 1000 }, { wholesaleClient: true, units: 100 })).toBe(1000);
  expect(unitPriceFor({ sellingPrice: 1000, wholesalePrice: 800 }, walkIn(100))).toBe(1000);
});

test("a wholesale price typed above the normal one never raises the price", () => {
  expect(unitPriceFor({ sellingPrice: 1000, wholesalePrice: 1200, wholesaleMinQty: 2 }, walkIn(5))).toBe(1000);
});

test("a line at the item's own price follows the rule both ways", () => {
  expect(repriceLine(soda, { unitPrice: 1000, packSize: 1 }, walkIn(12))).toBe(800);
  expect(repriceLine(soda, { unitPrice: 800, packSize: 1 }, walkIn(3))).toBe(1000);
  expect(repriceLine(soda, { unitPrice: 24_000, packSize: 24 }, walkIn(24))).toBe(19_200);
});

test("a price negotiated up is kept, and never left below the lowest allowed", () => {
  expect(repriceLine(soda, { unitPrice: 1500, packSize: 1 }, walkIn(20))).toBe(1500);
  expect(repriceLine(soda, { unitPrice: 850, packSize: 1 }, walkIn(2))).toBe(1000);
});

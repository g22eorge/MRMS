import { expect, test } from "bun:test";

import { code128 } from "@/lib/inventory/code128";

test("a code is start, one symbol a character, a check symbol and stop", () => {
  // 11 modules a symbol, 13 for stop.
  expect(code128("A")?.modules).toBe(11 * 3 + 13);
  expect(code128("6001234567890")?.modules).toBe(11 * 15 + 13);
});

test("the bars are the standard's for a known code", () => {
  // "A" in set B: start 104, value 33, check (104 + 33) % 103 = 34, stop.
  const widths = code128("A")!.bars.map((b) => b.width).join("");
  const blackOf = (pattern: string) => [...pattern].filter((_, i) => i % 2 === 0).join("");
  expect(widths).toBe(["211214", "111323", "131123", "2331112"].map(blackOf).join(""));
});

test("what a barcode cannot hold is refused", () => {
  expect(code128("")).toBeNull();
  expect(code128("Café")).toBeNull();
});

import { expect, test } from "bun:test";

import { baseQuantitiesToReverse } from "@/lib/inventory/grn-reversal";

const packOf = (sizes: Record<string, number>) => (partId: string) => sizes[partId] ?? 1;

test("a reversal takes out what the ledger recorded, not quantity x today's pack size", () => {
  // Two boxes received when a box held 12; the part now says a box holds 10.
  const lines = [{ partId: "screen", quantity: 2 }];
  expect(baseQuantitiesToReverse(lines, new Map([["screen", 24]]), packOf({ screen: 10 }))).toEqual([24]);
});

test("two lines of the same part are reversed once, for the recorded total", () => {
  const lines = [{ partId: "screen", quantity: 2 }, { partId: "cable", quantity: 5 }, { partId: "screen", quantity: 1 }];
  expect(baseQuantitiesToReverse(lines, new Map([["screen", 36], ["cable", 5]]), packOf({ screen: 10 }))).toEqual([36, 5, 0]);
});

test("a receipt with no ledger record falls back to the pack size on the part", () => {
  const lines = [{ partId: "old", quantity: 3 }, { partId: "loose", quantity: 4 }, { partId: null, quantity: 9 }, { partId: "old", quantity: 0 }];
  expect(baseQuantitiesToReverse(lines, new Map(), packOf({ old: 6, loose: 0 }))).toEqual([18, 4, 0, 0]);
});

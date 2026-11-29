import { describe, expect, test } from "bun:test";

import { splitEvenly } from "@/app/(app)/dashboard/sections/NeedsActionCard";

const g = (key: string, n: number) => ({ key, rows: Array.from({ length: n }) });

describe("splitEvenly", () => {
  test("balances the dashboard's four groups and keeps customers on the left", () => {
    const [left, right] = splitEvenly([g("customers", 4), g("money-in", 4), g("money-out", 2), g("sales", 1)]);
    expect(left.map((x) => x.key)).toEqual(["customers", "sales"]);
    expect(right.map((x) => x.key)).toEqual(["money-in", "money-out"]);
  });

  test("keeps each column in the original order", () => {
    const [left, right] = splitEvenly([g("a", 1), g("b", 5), g("c", 1), g("d", 4)]);
    expect(left.map((x) => x.key)).toEqual(["a", "d"]);
    expect(right.map((x) => x.key)).toEqual(["b", "c"]);
  });

  test("one group stays on the left; none gives two empty columns", () => {
    expect(splitEvenly([g("only", 3)]).map((c) => c.length)).toEqual([1, 0]);
    expect(splitEvenly([])).toEqual([[], []]);
  });
});

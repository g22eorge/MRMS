import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { statValueSize } from "@/lib/ui/stat-value-size";

/**
 * Found on the Finance page: five figure tiles across a laptop screen showed
 * "UGX 636,0…" because the figure was cut to fit instead of sized to fit.
 */
describe("the headline figure on a tile is shown whole", () => {
  it("steps down in size when five tiles share the row and the figure is long", () => {
    expect(statValueSize("UGX 2,390,000", 5)).toBe("text-[1.125rem]");
    expect(statValueSize("UGX 636,000", 5)).toBe("text-[1.375rem]");
    expect(statValueSize("UGX 859K", 5)).toBe("text-[1.625rem]");
    expect(statValueSize(21, 5)).toBe("text-[1.625rem]");
  });

  it("stays full size where the tiles are wide", () => {
    expect(statValueSize("UGX 7,636,000", 4)).toBe("text-[1.625rem]");
    expect(statValueSize("UGX 162,500", 3)).toBe("text-[1.625rem]");
  });

  it("the tile uses the rule and no longer cuts the figure or the line under it", () => {
    const src = readFileSync("components/ui/StatCards.tsx", "utf8");
    // One size for the row, taken from its longest figure.
    expect(src).toContain("statValueSize(longest, columnCount)");
    expect(src).not.toContain("truncate text-[1.625rem]");
    expect(src).not.toContain('mt-1 truncate text-[0.75rem]');
  });
});

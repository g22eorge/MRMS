import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

/**
 * Eagle Info's services strip on quotations (laptops, printers, networking) is
 * Eagle's own: no other business's quotation carries it, whatever its trade
 * (owner, 2026-12-21: no Eagle content in a new workspace).
 */
const read = (path: string) => readFileSync(path, "utf8");

describe("the quotation services strip", () => {
  it("prints only on Eagle Info's own quotations", () => {
    for (const file of ["lib/pdf/generate-quotation.ts", "lib/pdf/document-renderers.ts"]) {
      const src = read(file);
      const promoLines = src.split("\n").filter((line) => line.includes("promo:") && line.includes("defaultQuotationPromo"));
      expect(promoLines.length).toBe(1);
      expect(promoLines[0]).toContain("orgId === EIS_ORG_ID");
    }
  });
});

import { describe, it, expect } from "bun:test";
import { tradeTemplate } from "../../lib/trades/templates";
import { copilotTradeBrief } from "../../lib/trades/copilot-brief";

describe("what Ask Duukar is told about the trade", () => {
  it("says nothing for repair", () => {
    expect(copilotTradeBrief(tradeTemplate("repair"), null)).toBe("");
  });

  it("names the trade, its words and its stages", () => {
    const tailor = tradeTemplate("tailoring");
    const brief = copilotTradeBrief(tailor, tailor.stages);
    expect(brief).toContain("Tailoring and fashion");
    expect(brief).toContain("garments and tailors");
    expect(brief).toContain("Measured, Cutting, Sewing, Fitting");
  });
});

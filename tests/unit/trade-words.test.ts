import { describe, it, expect } from "bun:test";
import { tradeNavLabel, tradeWordsFor } from "../../lib/trades/words";

describe("a trade's words on shared screens", () => {
  it("leave every repair label as it was", () => {
    expect(tradeNavLabel("/technicians", "Technicians", "repair")).toBe("Technicians");
    expect(tradeNavLabel("/technicians", "Technicians", null)).toBe("Technicians");
  });

  it("name the team in the trade's own word", () => {
    expect(tradeNavLabel("/technicians", "Technicians", "tailoring")).toBe("Tailors");
    expect(tradeNavLabel("/technicians", "Technicians", "garage")).toBe("Mechanics");
    expect(tradeNavLabel("/jobs", "Jobs", "garage")).toBe("Jobs");
  });

  it("give plain and capitalised words, falling back to repair", () => {
    expect(tradeWordsFor("printing")).toMatchObject({ item: "order", Item: "Order", Worker: "Designer" });
    expect(tradeWordsFor("unknown").Workers).toBe("Technicians");
  });
});

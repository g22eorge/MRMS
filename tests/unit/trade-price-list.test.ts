import { describe, it, expect } from "bun:test";
import { cleanKitParts, priceFromInput, quoteLinesFor } from "../../lib/trades/price-list";
import { starterPriceItems } from "../../lib/trades/workspace";

describe("the price list", () => {
  it("reads typed prices", () => {
    expect(priceFromInput("")).toBeNull();
    expect(priceFromInput("150,000")).toBe(150000);
    expect(priceFromInput("-5")).toBe("invalid");
    expect(priceFromInput("abc")).toBe("invalid");
  });

  it("keeps only the business's own stock items in a kit, each once", () => {
    const own = new Set(["panel", "battery"]);
    expect(cleanKitParts([
      { partId: "panel", qty: "4" },
      { partId: "panel", qty: 2 },
      { partId: "stranger", qty: 1 },
      { partId: "battery", qty: 0 },
      { partId: "", qty: 1 },
    ], own)).toEqual([{ partId: "panel", qty: 4 }]);
  });

  it("adds a service as one line and a kit as its stock items", () => {
    const parts = new Map([["panel", { name: "Solar panel 450W", sellingPrice: 520000 }], ["inverter", { name: "Inverter 3kW", sellingPrice: 1800000 }]]);
    expect(quoteLinesFor({ id: "s", kind: "SERVICE", name: "Site survey", unit: "visit", price: 50000 }, parts)).toEqual([
      { partId: null, description: "Site survey, per visit", quantity: 1, unitPrice: 50000 },
    ]);
    expect(quoteLinesFor({ id: "k", kind: "KIT", name: "Solar kit", parts: [{ partId: "panel", qty: 4 }, { partId: "inverter", qty: 1 }, { partId: "gone", qty: 1 }] }, parts)).toEqual([
      { partId: "panel", description: "Solar panel 450W", quantity: 4, unitPrice: 520000 },
      { partId: "inverter", description: "Inverter 3kW", quantity: 1, unitPrice: 1800000 },
    ]);
  });

  it("starts a trade with its services and kits, and repair with nothing", () => {
    expect(starterPriceItems("repair")).toEqual([]);
    const solar = starterPriceItems("installer");
    expect(solar.filter((r) => r.kind === "KIT").map((r) => r.name)).toEqual(["Solar kit", "CCTV kit", "Network kit"]);
    expect(solar.map((r) => r.position)).toEqual(solar.map((_, i) => i));
  });
});

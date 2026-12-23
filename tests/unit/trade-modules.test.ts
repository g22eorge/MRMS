import { describe, it, expect } from "bun:test";
import { signUpModulesFor, tradeHidesRoute, tradeOffersModule } from "../../lib/trades/modules";

describe("modules by trade", () => {
  it("leaves repair's sign up choice and pages as they are", () => {
    expect(signUpModulesFor("repair")).toEqual(["INVOICING", "REPORTS"]);
    expect(tradeOffersModule("repair", "POS")).toBe(true);
    expect(tradeHidesRoute("/warranty", "repair")).toBe(false);
  });

  it("starts each trade with the base modules and its own", () => {
    expect(signUpModulesFor("installer")).toEqual(["JOBS", "INVOICING", "REPORTS", "COMPLAINTS", "INVENTORY", "FIELD", "SALES"]);
    expect(signUpModulesFor("tailoring")).toEqual(["JOBS", "INVOICING", "REPORTS", "COMPLAINTS"]);
  });

  it("starts a shop with the till and stock, not jobs", () => {
    expect(signUpModulesFor("retail")).toEqual(["POS", "INVENTORY", "PURCHASE_ORDERS", "INVOICING", "REPORTS"]);
    expect(signUpModulesFor("wholesale")).toContain("SALES");
    expect(signUpModulesFor("wholesale")).not.toContain("JOBS");
    // One that also repairs or packs orders may switch jobs on.
    expect(tradeOffersModule("retail", "JOBS")).toBe(true);
  });

  it("never offers a module that does not fit", () => {
    expect(tradeOffersModule("clearing", "POS")).toBe(false);
    expect(tradeOffersModule("clearing", "SALES")).toBe(true);
  });

  it("hides Warranty from trades that give none", () => {
    for (const trade of ["printing", "tailoring", "clearing", "custom"]) expect(tradeHidesRoute("/warranty", trade)).toBe(true);
    for (const trade of ["installer", "garage", "appliance"]) expect(tradeHidesRoute("/warranty", trade)).toBe(false);
  });
});

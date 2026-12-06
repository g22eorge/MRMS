import { describe, it, expect } from "bun:test";
import { planLabel, PLAN_LABEL } from "../../lib/plan-labels";

describe("PLAN_LABEL", () => {
  it("has exactly five tiers", () => {
    expect(Object.keys(PLAN_LABEL)).toHaveLength(5);
  });

  it("maps each OrgPlan tier to its branded ValuDuka name", () => {
    expect(PLAN_LABEL.STARTER).toBe("ValuDuka");
    expect(PLAN_LABEL.STANDARD).toBe("ValuDuka Plus");
    expect(PLAN_LABEL.GROWTH).toBe("ValuDuka Pro");
    expect(PLAN_LABEL.PREMIUM).toBe("ValuDuka Max");
    expect(PLAN_LABEL.ENTERPRISE).toBe("ValuDuka ProMax");
  });
});

describe("planLabel()", () => {
  it("returns the ValuDuka label for every known tier", () => {
    expect(planLabel("STARTER")).toBe("ValuDuka");
    expect(planLabel("STANDARD")).toBe("ValuDuka Plus");
    expect(planLabel("GROWTH")).toBe("ValuDuka Pro");
    expect(planLabel("PREMIUM")).toBe("ValuDuka Max");
    expect(planLabel("ENTERPRISE")).toBe("ValuDuka ProMax");
  });

  it("falls back to the raw key for an unknown tier", () => {
    expect(planLabel("UNKNOWN")).toBe("UNKNOWN");
    expect(planLabel("custom_tier")).toBe("custom_tier");
    expect(planLabel("")).toBe("");
  });

  it("is case-sensitive — lowercase keys do not match", () => {
    expect(planLabel("free")).toBe("free");
    expect(planLabel("starter")).toBe("starter");
  });
});

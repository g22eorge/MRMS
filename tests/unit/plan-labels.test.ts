import { describe, it, expect } from "bun:test";
import { planLabel, PLAN_LABEL } from "../../lib/plan-labels";

describe("PLAN_LABEL", () => {
  it("has exactly five tiers", () => {
    expect(Object.keys(PLAN_LABEL)).toHaveLength(5);
  });

  it("maps each OrgPlan tier to its branded Duukar name", () => {
    expect(PLAN_LABEL.STARTER).toBe("Duukar");
    expect(PLAN_LABEL.STANDARD).toBe("Duukar Plus");
    expect(PLAN_LABEL.GROWTH).toBe("Duukar Pro");
    expect(PLAN_LABEL.PREMIUM).toBe("Duukar Max");
    expect(PLAN_LABEL.ENTERPRISE).toBe("Duukar ProMax");
  });
});

describe("planLabel()", () => {
  it("returns the Duukar label for every known tier", () => {
    expect(planLabel("STARTER")).toBe("Duukar");
    expect(planLabel("STANDARD")).toBe("Duukar Plus");
    expect(planLabel("GROWTH")).toBe("Duukar Pro");
    expect(planLabel("PREMIUM")).toBe("Duukar Max");
    expect(planLabel("ENTERPRISE")).toBe("Duukar ProMax");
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

import { describe, it, expect } from "bun:test";
import { getOrgAccess } from "../../lib/billing-access";
import type { OrgBillingSnapshot } from "../../lib/billing-access";

function snap(plan: OrgBillingSnapshot["plan"], isActive: boolean): OrgBillingSnapshot {
  return { plan, isActive };
}

describe("getOrgAccess()", () => {
  it("returns not-suspended for a null org (graceful degradation)", () => {
    const access = getOrgAccess(null);
    expect(access.isSuspended).toBe(false);
    expect(access.reason).toBeNull();
  });

  it("returns not-suspended for an active FREE org", () => {
    const access = getOrgAccess(snap("FREE", true));
    expect(access.isSuspended).toBe(false);
    expect(access.reason).toBeNull();
  });

  it("returns not-suspended for an active STARTER org", () => {
    const access = getOrgAccess(snap("STARTER", true));
    expect(access.isSuspended).toBe(false);
    expect(access.reason).toBeNull();
  });

  it("returns not-suspended for an active PROFESSIONAL org", () => {
    const access = getOrgAccess(snap("PROFESSIONAL", true));
    expect(access.isSuspended).toBe(false);
    expect(access.reason).toBeNull();
  });

  it("returns not-suspended for an active ENTERPRISE org", () => {
    const access = getOrgAccess(snap("ENTERPRISE", true));
    expect(access.isSuspended).toBe(false);
    expect(access.reason).toBeNull();
  });

  it("suspends an inactive org with reason INACTIVE", () => {
    const access = getOrgAccess(snap("STARTER", false));
    expect(access.isSuspended).toBe(true);
    expect(access.reason).toBe("INACTIVE");
  });

  it("suspends even an ENTERPRISE org when isActive is false", () => {
    const access = getOrgAccess(snap("ENTERPRISE", false));
    expect(access.isSuspended).toBe(true);
    expect(access.reason).toBe("INACTIVE");
  });

  it("suspends a FREE org when isActive is false", () => {
    const access = getOrgAccess(snap("FREE", false));
    expect(access.isSuspended).toBe(true);
    expect(access.reason).toBe("INACTIVE");
  });
});

describe("getOrgAccess(): billing states", () => {
  const day = 24 * 60 * 60 * 1000;
  const at = (days: number) => new Date(Date.now() + days * day);
  const org = (over: Partial<OrgBillingSnapshot>): OrgBillingSnapshot => ({
    plan: "GROWTH", billingStatus: "ACTIVE", trialEndsAt: null, planRenewsAt: null, planCancelledAt: null, isActive: true, ...over,
  });

  it("a missed renewal keeps full use for seven days", () => {
    expect(getOrgAccess(org({ billingStatus: "PAST_DUE", planRenewsAt: at(-3) })).isSuspended).toBe(false);
  });

  it("and is read-only after that", () => {
    const access = getOrgAccess(org({ billingStatus: "PAST_DUE", planRenewsAt: at(-8) }));
    expect(access).toEqual({ isSuspended: true, reason: "PAST_DUE" });
  });

  it("a trial of a paid plan with no end date is not a trial: read-only until it pays", () => {
    for (const plan of ["STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"] as const) {
      expect(getOrgAccess(org({ plan, billingStatus: "TRIALING", trialEndsAt: null }))).toEqual({ isSuspended: true, reason: "TRIAL_EXPIRED" });
    }
    expect(getOrgAccess(org({ billingStatus: "TRIALING", trialEndsAt: at(5) })).isSuspended).toBe(false);
  });

  it("the free plan has no end date and stays usable", () => {
    // Whatever dates or status were left on it: a sign-up date already gone is
    // what made every free business read-only after a month.
    for (const billingStatus of ["TRIALING", "ACTIVE", "PAST_DUE", "CANCELLED"] as const) {
      for (const date of [null, at(-40), at(5)]) {
        expect(getOrgAccess(org({ plan: "STARTER", billingStatus, trialEndsAt: date, planRenewsAt: date })).isSuspended).toBe(false);
      }
    }
    expect(getOrgAccess(org({ plan: "STARTER", isActive: false })).reason).toBe("INACTIVE");
  });

  it("past due with no renewal date has no grace to count", () => {
    expect(getOrgAccess(org({ billingStatus: "PAST_DUE" })).isSuspended).toBe(true);
  });

  it("an ended trial is read-only until a payment", () => {
    expect(getOrgAccess(org({ billingStatus: "TRIALING", trialEndsAt: at(-1) })).reason).toBe("TRIAL_EXPIRED");
  });

  it("a cancelled plan runs to the end of what was paid for, then is read-only", () => {
    expect(getOrgAccess(org({ billingStatus: "CANCELLED", planRenewsAt: at(5) })).isSuspended).toBe(false);
    expect(getOrgAccess(org({ billingStatus: "CANCELLED", planRenewsAt: at(-1) })).reason).toBe("CANCELLED");
    expect(getOrgAccess(org({ billingStatus: "CANCELLED" })).reason).toBe("CANCELLED");
  });

  it("an active plan with no dates (set by hand) is not touched", () => {
    expect(getOrgAccess(org({ plan: "ENTERPRISE" })).isSuspended).toBe(false);
  });
});

describe("the app shell", () => {
  it("does not decide read-only for itself or rewrite the plan while rendering", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(new URL("../../components/layout/AppFrame.tsx", import.meta.url), "utf8");
    expect(source).toContain("org.access.isSuspended");
    expect(source).not.toContain("organization\n      .update");
    expect(source).not.toMatch(/organization\s*\.update\(/);
  });
});

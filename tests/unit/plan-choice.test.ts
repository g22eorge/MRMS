import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import { planChoice } from "@/lib/billing/plan-choice";

const now = new Date("2026-12-12T00:00:00Z");
const ahead = new Date("2027-01-12T00:00:00Z");
const past = new Date("2026-12-01T00:00:00Z");

describe("what paying for a plan means", () => {
  test("a plan below the one paid for is not an upgrade, and waits", () => {
    const org = { plan: "ENTERPRISE", billingStatus: "ACTIVE", planRenewsAt: null } as const;
    expect((["STANDARD", "GROWTH", "PREMIUM"] as const).map((p) => planChoice(org, p, now))).toEqual(["WAIT", "WAIT", "WAIT"]);
    expect(planChoice(org, "ENTERPRISE", now)).toBe("RENEW");
  });

  test("a cancelled plan is kept until its paid time ends, then a lower one can be chosen", () => {
    expect(planChoice({ plan: "PREMIUM", billingStatus: "CANCELLED", planRenewsAt: ahead }, "STANDARD", now)).toBe("WAIT");
    expect(planChoice({ plan: "PREMIUM", billingStatus: "CANCELLED", planRenewsAt: past }, "STANDARD", now)).toBe("CHOOSE");
    expect(planChoice({ plan: "PREMIUM", billingStatus: "PAST_DUE", planRenewsAt: past }, "STANDARD", now)).toBe("CHOOSE");
  });

  test("a trial can settle on a lower plan, its own, or a higher one", () => {
    const org = { plan: "GROWTH", billingStatus: "TRIALING", planRenewsAt: null } as const;
    expect(planChoice(org, "STANDARD", now)).toBe("CHOOSE");
    expect(planChoice(org, "GROWTH", now)).toBe("PAY");
    expect(planChoice(org, "PREMIUM", now)).toBe("UPGRADE");
  });

  test("checkout refuses what the page does not offer, before contacting Pesapal", () => {
    const page = readFileSync("app/(app)/settings/billing/page.tsx", "utf8");
    const action = page.slice(page.indexOf("async function subscribeToPlan"), page.indexOf("async function cancelPlan"));
    const guard = action.indexOf('planChoice(org, targetPlan) === "WAIT"');
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(action.indexOf("getOrCreateIpnId("));
  });
});

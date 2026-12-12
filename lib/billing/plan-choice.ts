import type { OrgBillingStatus, OrgPlan } from "@prisma/client";

const LADDER: OrgPlan[] = ["STARTER", "STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"];

export type PlanChoice = "RENEW" | "PAY" | "UPGRADE" | "CHOOSE" | "WAIT";

/**
 * What paying for `target` would mean for a business on `org.plan`.
 *
 * A payment sets the plan at once, so paying for a lower one while a higher
 * one is still paid for takes away what was bought. That is WAIT: not offered
 * by the page and refused by checkout until the paid time ends. Outside paid
 * time (a trial, or after it ran out) a lower plan is an ordinary choice.
 */
export function planChoice(
  org: { plan: OrgPlan; billingStatus: OrgBillingStatus; planRenewsAt: Date | null },
  target: OrgPlan,
  now = new Date(),
): PlanChoice {
  if (target === org.plan) return org.billingStatus === "ACTIVE" ? "RENEW" : "PAY";
  if (LADDER.indexOf(target) > LADDER.indexOf(org.plan)) return "UPGRADE";
  const paidTimeLeft =
    org.billingStatus === "ACTIVE" ||
    (org.billingStatus === "CANCELLED" && org.planRenewsAt !== null && org.planRenewsAt > now);
  return paidTimeLeft ? "WAIT" : "CHOOSE";
}

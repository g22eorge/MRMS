import type { OrgBillingStatus, OrgPlan } from "@prisma/client";

import { getOrgAccess, RENEWAL_GRACE_DAYS } from "@/lib/billing-access";
import { previewTransition, type SubscriptionEvent, type SubscriptionState } from "@/lib/billing/subscription";
import { formatEATMediumDate } from "@/lib/date-eat";
import { planLabel } from "@/lib/plan-labels";
import { platformStatusLabel } from "@/lib/platform/routes";

/**
 * What a change made by hand does to a business, said before it is confirmed.
 *
 * The words are read off the subscription the change would leave behind, using
 * the rules that make the change and the rules that decide read-only. Written
 * out by hand they were wrong wherever a date was missing or already passed.
 */
const DAY_MS = 86_400_000;

/** When a subscription, left alone, turns read-only: now, on a date, or never. */
export function readOnlyFrom(state: SubscriptionState): Date | "now" | "never" {
  if (getOrgAccess(state).isSuspended) return "now";
  if (state.plan === "STARTER") return "never";
  const graceAfter = (date: Date) => new Date(date.getTime() + RENEWAL_GRACE_DAYS * DAY_MS);
  switch (state.billingStatus) {
    case "TRIALING": return state.trialEndsAt ?? "never";
    case "CANCELLED": return state.planRenewsAt ?? state.trialEndsAt ?? "now";
    // An active plan is marked overdue at its renewal date, then has the grace days.
    default: return state.planRenewsAt ? graceAfter(state.planRenewsAt) : "never";
  }
}

export function accessWords(state: SubscriptionState): string {
  const from = readOnlyFrom(state);
  if (from === "now") return "It is read-only straight away.";
  if (from === "never") return "There is no end date, so it keeps full use until you change it.";
  const unpaid = state.billingStatus === "TRIALING" || state.billingStatus === "CANCELLED" ? "" : "Without a payment, ";
  return `${unpaid}${unpaid ? "it" : "It"} becomes read-only after ${formatEATMediumDate(from)}.`;
}

export type ChangeWords = { confirm: string; refused?: undefined } | { refused: string; confirm?: undefined };

function words(name: string, state: SubscriptionState, event: SubscriptionEvent, what: (after: SubscriptionState) => string): ChangeWords {
  const after = previewTransition(state, event);
  if ("refused" in after) return { refused: after.refused };
  return { confirm: `${name} ${what(after)} ${accessWords(after)}` };
}

export function planChangeWords(name: string, state: SubscriptionState, plan: OrgPlan, loses: string[] = []): ChangeWords {
  return words(name, state, { type: "PLAN_SET", plan }, (after) =>
    plan === "STARTER" ? `moves to ${planLabel(plan)}, the free plan.${loses.length > 0 ? ` These switch off: ${loses.join(", ")}.` : ""}`
      : after.billingStatus === "ACTIVE"
      ? `moves to ${planLabel(plan)} and is marked active, with no payment taken.`
      : `moves to ${planLabel(plan)} and goes back to trial.`);
}

export function statusChangeWords(name: string, state: SubscriptionState, status: OrgBillingStatus): ChangeWords {
  return words(name, state, { type: "STATUS_SET", status }, () =>
    `is marked "${platformStatusLabel({ plan: state.plan, billingStatus: status })}"${status === "ACTIVE" ? ", with no payment taken" : ""}.`);
}

export function trialExtensionWords(name: string, state: SubscriptionState, days: number): ChangeWords {
  return words(name, state, { type: "TRIAL_EXTENDED", days }, (after) =>
    `${state.billingStatus === "TRIALING" ? "is on trial" : "goes back to trial"} until ${formatEATMediumDate(after.trialEndsAt as Date)}.`);
}

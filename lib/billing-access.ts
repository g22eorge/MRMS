import type { OrgBillingStatus, OrgPlan } from "@prisma/client";

/** Length of the free trial of a paid plan granted at sign-up, in days. The free plan needs none. */
export const TRIAL_DAYS = 30;

/** Days-remaining thresholds at which the org admin is reminded the trial is ending. */
export const TRIAL_REMINDER_DAYS = [14, 7, 3, 1] as const;

/** Days before a paid plan's renewal date at which the org admin is reminded to pay. Nothing is charged automatically. */
export const RENEWAL_REMINDER_DAYS = [7, 1] as const;

export type OrgBillingSnapshot = {
  plan: OrgPlan;
  billingStatus: OrgBillingStatus;
  trialEndsAt: Date | null;
  planRenewsAt: Date | null;
  planCancelledAt: Date | null;
  /** Operator kill-switch. Optional so older callers keep compiling. */
  isActive?: boolean;
};

/**
 * Days of full use after a paid plan's renewal date passes without payment.
 * After that the workspace is read-only until a payment lands.
 */
export const RENEWAL_GRACE_DAYS = 7;

export type OrgAccess = {
  isSuspended: boolean;
  reason: "INACTIVE" | "TRIAL_EXPIRED" | "PAST_DUE" | "CANCELLED" | null;
};

export function getOrgAccess(org: OrgBillingSnapshot | null): OrgAccess {
  if (!org) return { isSuspended: false, reason: null };
  const now = new Date();

  // Operator deactivation outranks every billing state — an org switched off by
  // the platform admin is read-only regardless of plan (yes, even ENTERPRISE).
  // Organization.isActive existed but was consulted nowhere, so a deactivated
  // workspace kept full read/write access.
  if (org.isActive === false) return { isSuspended: true, reason: "INACTIVE" };

  // The free plan has no end date and nothing to pay, so no date and no
  // billing status can make it read-only (ADR-013).
  if (org.plan === "STARTER") return { isSuspended: false, reason: null };

  const trialExpired =
    org.billingStatus === "TRIALING" &&
    org.trialEndsAt != null &&
    org.trialEndsAt < now;

  if (trialExpired) return { isSuspended: true, reason: "TRIAL_EXPIRED" };
  // A paid plan "on trial" with no date would otherwise be that plan free for ever.
  if (org.billingStatus === "TRIALING" && org.trialEndsAt == null) {
    return { isSuspended: true, reason: "TRIAL_EXPIRED" };
  }
  if (org.billingStatus === "PAST_DUE") {
    // A missed renewal keeps full use for the grace period, counted from the
    // renewal date; a past-due organisation with no date has none to count from.
    const graceEnds = org.planRenewsAt
      ? new Date(org.planRenewsAt.getTime() + RENEWAL_GRACE_DAYS * 24 * 60 * 60 * 1000)
      : null;
    if (!graceEnds || graceEnds < now) return { isSuspended: true, reason: "PAST_DUE" };
    return { isSuspended: false, reason: null };
  }

  // Cancelled stays usable until the paid period ends. After that it is
  // read-only until a payment lands or an administrator moves to the free plan
  // (lib/billing/free-plan.ts); nothing moves it there by itself.
  if (org.billingStatus === "CANCELLED") {
    const periodEnds = org.planRenewsAt ?? org.trialEndsAt;
    if (!periodEnds || periodEnds < now) return { isSuspended: true, reason: "CANCELLED" };
  }

  return { isSuspended: false, reason: null };
}

export function suspensionMessage(access: OrgAccess) {
  if (!access.isSuspended) return null;
  if (access.reason === "INACTIVE") return "This workspace has been deactivated. Contact support to reactivate it.";
  if (access.reason === "TRIAL_EXPIRED") return "Your trial has ended, so this workspace is read-only. Choose a plan, or carry on free, in Settings, Billing.";
  if (access.reason === "PAST_DUE") return "Payment is overdue, so this workspace is read-only. Pay, or carry on free, in Settings, Billing.";
  if (access.reason === "CANCELLED") return "Your subscription has ended, so this workspace is read-only. Choose a plan, or carry on free, in Settings, Billing.";
  return "This workspace is read-only.";
}

export function canRecordPaymentsWhenSuspended(role: string) {
  return role === "ADMIN";
}

import type { OrgBillingStatus, OrgPlan } from "@prisma/client";

/** Length of the free trial granted to every new organization, in days. */
export const TRIAL_DAYS = 30;

/** Days-remaining thresholds at which the org admin is reminded the trial is ending. */
export const TRIAL_REMINDER_DAYS = [14, 7, 3, 1] as const;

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

  const trialExpired =
    org.billingStatus === "TRIALING" &&
    org.trialEndsAt != null &&
    org.trialEndsAt < now;

  if (trialExpired) return { isSuspended: true, reason: "TRIAL_EXPIRED" };
  // Only the free plan runs without an end date. A paid plan "on trial" with no
  // date would otherwise be that plan free for ever.
  if (org.billingStatus === "TRIALING" && org.trialEndsAt == null && org.plan !== "STARTER") {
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
  // read-only until a payment lands: there is no free plan to fall back to,
  // and nothing else rewrites the organisation's plan when the period ends.
  if (org.billingStatus === "CANCELLED") {
    const periodEnds = org.planRenewsAt ?? org.trialEndsAt;
    if (!periodEnds || periodEnds < now) return { isSuspended: true, reason: "CANCELLED" };
  }

  return { isSuspended: false, reason: null };
}

export function suspensionMessage(access: OrgAccess) {
  if (!access.isSuspended) return null;
  if (access.reason === "INACTIVE") return "This workspace has been deactivated. Contact support to reactivate it.";
  if (access.reason === "TRIAL_EXPIRED") return "Your trial has ended. This workspace is read-only until you upgrade.";
  if (access.reason === "PAST_DUE") return "Payment is overdue. This workspace is read-only until billing is restored.";
  if (access.reason === "CANCELLED") return "Subscription ended. This workspace is read-only until billing is restored.";
  return "This workspace is read-only.";
}

export function canRecordPaymentsWhenSuspended(role: string) {
  return role === "ADMIN";
}

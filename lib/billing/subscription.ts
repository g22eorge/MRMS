import type { OrgBillingStatus, OrgPlan } from "@prisma/client";

import { recordAudit } from "@/lib/audit/record";
import { TRIAL_DAYS } from "@/lib/billing-access";
import { planChoice } from "@/lib/billing/plan-choice";
import { prisma, type TxClient } from "@/lib/prisma";

/**
 * An organisation's subscription: its plan, billing status, trial end, renewal
 * date and cancellation date.
 *
 * `transitionSubscription` is the only writer of those five fields. Each caller
 * says what happened (a payment landed, the trial was extended, someone set
 * the status by hand) and this module decides what all five become, so they
 * cannot be left disagreeing with each other: no "active" with a renewal date
 * already passed for the nightly check to flip back, no trial extended over a
 * month that was paid for. Each applied change is recorded with what the
 * subscription was and what it became, in the same transaction as the change.
 *
 * What the fields mean for access is decided in `lib/billing-access.ts`.
 */

export type SubscriptionState = {
  plan: OrgPlan;
  billingStatus: OrgBillingStatus;
  trialEndsAt: Date | null;
  planRenewsAt: Date | null;
  planCancelledAt: Date | null;
};

export type SubscriptionEvent =
  /** The organisation starts its own trial of a paid plan. Only from the free plan, and only once. */
  | { type: "TRIAL_STARTED"; plan: OrgPlan; days: number }
  /** The platform gives more trial time. Not for an organisation in a paid period. */
  | { type: "TRIAL_EXTENDED"; days: number }
  /** A completed payment for one month of `plan`. The caller has claimed the payment. */
  | { type: "PAYMENT_APPLIED"; plan: OrgPlan; orderTrackingId: string; months?: number }
  /** A payment was reversed: the time it bought, in milliseconds, is taken back. */
  | { type: "PAYMENT_REVERSED"; boughtMs: number; orderTrackingId: string }
  /** The nightly check: active, and the renewal date has passed. */
  | { type: "RENEWAL_LAPSED" }
  /** The organisation moves to the free plan. Not while it has paid time left. */
  | { type: "MOVED_TO_FREE" }
  /** The organisation cancels. It keeps what it has paid for. */
  | { type: "CANCELLED" }
  /** The platform sets the plan by hand. */
  | { type: "PLAN_SET"; plan: OrgPlan }
  /** The platform sets the billing status by hand. */
  | { type: "STATUS_SET"; status: OrgBillingStatus };

export type SubscriptionTransition =
  | { status: "APPLIED"; orgName: string; before: SubscriptionState; after: SubscriptionState }
  /** The event does not apply to the subscription as it stands. `reason` is fit to show. */
  | { status: "REFUSED"; reason: string }
  | { status: "NOT_FOUND" };

const DAY_MS = 24 * 60 * 60 * 1000;

function addMonths(from: Date, months: number) {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

function addOneMonth(from: Date) {
  return addMonths(from, 1);
}

/**
 * The time a payment buys, one month or twelve: it starts when the paid time
 * runs out, or now if it already has.
 */
export function paidPeriod(planRenewsAt: Date | null, now: Date, months = 1) {
  const start = planRenewsAt && planRenewsAt > now ? planRenewsAt : now;
  return { start, end: addMonths(start, months) };
}

/**
 * What a new organisation starts with: the free plan with no end date, or a
 * trial of the paid plan its modules need.
 */
export function initialSubscription(plan: OrgPlan, now = new Date()) {
  if (plan === "STARTER") return { plan, billingStatus: "TRIALING" as const, trialEndsAt: null };
  return { plan, billingStatus: "TRIALING" as const, trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * DAY_MS) };
}

/** Active by hand must hold: a renewal date already passed is moved a month on. */
function heldActive(state: SubscriptionState, now: Date): SubscriptionState {
  const lapsed = state.planRenewsAt !== null && state.planRenewsAt < now;
  return {
    ...state,
    billingStatus: "ACTIVE",
    planCancelledAt: null,
    planRenewsAt: lapsed ? addOneMonth(now) : state.planRenewsAt,
  };
}

function next(state: SubscriptionState, event: SubscriptionEvent, now: Date): SubscriptionState | { refused: string } {
  switch (event.type) {
    case "TRIAL_STARTED":
      if (state.plan !== "STARTER") return { refused: "A trial is for an organisation on the free plan." };
      // The date stays on the organisation when it moves back to the free plan,
      // so it is also the record that the trial has been had.
      if (state.trialEndsAt !== null) return { refused: "This business has already had its free trial." };
      return { ...state, plan: event.plan, billingStatus: "TRIALING", trialEndsAt: new Date(now.getTime() + event.days * DAY_MS) };

    case "TRIAL_EXTENDED": {
      if (!(event.days > 0)) return { refused: "Give a number of days." };
      if (state.plan === "STARTER") return { refused: "The free plan has no end date, so there is no trial to extend." };
      if (state.billingStatus === "ACTIVE" && state.planRenewsAt !== null && state.planRenewsAt > now) {
        return { refused: "This business is in a paid period, so there is no trial to extend." };
      }
      const from = state.trialEndsAt && state.trialEndsAt > now ? state.trialEndsAt : now;
      return { ...state, billingStatus: "TRIALING", trialEndsAt: new Date(from.getTime() + event.days * DAY_MS) };
    }

    case "PAYMENT_APPLIED":
      return { ...state, plan: event.plan, billingStatus: "ACTIVE", planRenewsAt: paidPeriod(state.planRenewsAt, now, event.months ?? 1).end, planCancelledAt: null };

    case "PAYMENT_REVERSED":
      return { ...state, planRenewsAt: state.planRenewsAt ? new Date(state.planRenewsAt.getTime() - event.boughtMs) : null };

    case "RENEWAL_LAPSED":
      if (state.plan === "STARTER" || state.billingStatus !== "ACTIVE" || state.planRenewsAt === null || state.planRenewsAt >= now) {
        return { refused: "The renewal date has not passed." };
      }
      return { ...state, billingStatus: "PAST_DUE" };

    case "MOVED_TO_FREE":
      if (state.plan === "STARTER") return { refused: "This business is already on the free plan." };
      if (planChoice(state, "STARTER", now) === "WAIT") return { refused: "This business has paid time left. It can move to the free plan when that ends." };
      return { ...state, plan: "STARTER", billingStatus: "TRIALING", planRenewsAt: null, planCancelledAt: null };

    case "CANCELLED":
      if (state.plan === "STARTER") return { refused: "The free plan has no subscription to cancel." };
      if (state.billingStatus === "CANCELLED") return { refused: "The subscription is already cancelled." };
      return { ...state, billingStatus: "CANCELLED", planCancelledAt: now };

    case "PLAN_SET":
      if (event.plan === "STARTER") return { ...state, plan: event.plan, billingStatus: "TRIALING", planRenewsAt: null, planCancelledAt: null };
      return { ...heldActive(state, now), plan: event.plan };

    case "STATUS_SET":
      if (state.plan === "STARTER") return { refused: "The free plan has no billing status. Change the plan instead." };
      if (event.status === "ACTIVE") return heldActive(state, now);
      if (event.status === "CANCELLED") return { ...state, billingStatus: "CANCELLED", planCancelledAt: state.planCancelledAt ?? now };
      if (event.status === "TRIALING" && state.trialEndsAt === null) {
        return { refused: "A trial of a paid plan needs an end date. Extend the trial instead." };
      }
      return { ...state, billingStatus: event.status };
  }
}

/** What an event would do to a subscription, without doing it: for saying so before it is confirmed. */
export function previewTransition(state: SubscriptionState, event: SubscriptionEvent, now = new Date()) {
  return next(state, event, now);
}

/** The audit action for each event; the names older entries already carry. */
const ACTION: Record<SubscriptionEvent["type"], string> = {
  TRIAL_STARTED: "GROWTH_TRIAL_STARTED",
  TRIAL_EXTENDED: "ORG_TRIAL_EXTENDED",
  PAYMENT_APPLIED: "SUBSCRIPTION_PAYMENT_APPLIED",
  PAYMENT_REVERSED: "SUBSCRIPTION_PAYMENT_REVERSED",
  RENEWAL_LAPSED: "BILLING_PAST_DUE",
  MOVED_TO_FREE: "MOVED_TO_FREE_PLAN",
  CANCELLED: "SUBSCRIPTION_CANCELLED",
  PLAN_SET: "ORG_PLAN_CHANGED",
  STATUS_SET: "ORG_BILLING_STATUS_CHANGED",
};

function describe(event: SubscriptionEvent, orgName: string, before: SubscriptionState, after: SubscriptionState) {
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "no date");
  switch (event.type) {
    case "TRIAL_STARTED": return `${event.days}-day trial of ${event.plan} started by the organisation`;
    case "TRIAL_EXTENDED": return `Trial extended by ${event.days} day${event.days === 1 ? "" : "s"} to ${day(after.trialEndsAt)}`;
    case "PAYMENT_APPLIED": return `Payment applied: ${after.plan}, paid to ${day(after.planRenewsAt)}`;
    case "PAYMENT_REVERSED": return `Payment reversed for ${orgName}: paid period now ends ${day(after.planRenewsAt)}`;
    case "RENEWAL_LAPSED": return "Renewal lapsed: workspace set to PAST_DUE";
    case "MOVED_TO_FREE": return `Moved to the free plan by the organisation (was ${before.plan})`;
    case "CANCELLED": return "Subscription cancelled by the organisation";
    case "PLAN_SET": return `Plan set to ${after.plan} (was ${before.plan}) for ${orgName}`;
    case "STATUS_SET": return `Billing status for ${orgName} set to ${after.billingStatus} (was ${before.billingStatus}) by hand`;
  }
}

/**
 * Apply one event to an organisation's subscription.
 *
 * Locks the organisation's row, so two events at once are applied one after
 * the other, each seeing the other's result. Pass `tx` to make the change part
 * of the caller's transaction (the payment path claims the payment in the same
 * one); `now` is for the caller that has already read the clock, and for tests.
 */
export async function transitionSubscription(
  orgId: string,
  event: SubscriptionEvent,
  options: { actorUserId?: string | null; now?: Date; tx?: TxClient } = {},
): Promise<SubscriptionTransition> {
  const now = options.now ?? new Date();

  const run = async (tx: TxClient): Promise<SubscriptionTransition> => {
    await tx.$queryRaw`SELECT 1 FROM "Organization" WHERE "id" = ${orgId} FOR UPDATE`;
    const org = await tx.organization.findUnique({
      where: { id: orgId },
      select: { name: true, plan: true, billingStatus: true, trialEndsAt: true, planRenewsAt: true, planCancelledAt: true },
    });
    if (!org) return { status: "NOT_FOUND" };

    const { name: orgName, ...before } = org;
    const after = next(before, event, now);
    if ("refused" in after) return { status: "REFUSED", reason: after.refused };

    await tx.organization.update({
      where: { id: orgId },
      data: {
        ...after,
        // The provider's reference for the payment that last paid for the plan.
        ...(event.type === "PAYMENT_APPLIED" ? { flwSubscriptionId: event.orderTrackingId } : {}),
      },
    });
    await recordAudit(
      {
        orgId,
        actorUserId: options.actorUserId ?? null,
        entityType: "Organization",
        entityId: orgId,
        action: ACTION[event.type],
        summary: describe(event, orgName, before, after),
        before,
        after,
      },
      tx,
    );
    return { status: "APPLIED", orgName, before, after };
  };

  return options.tx ? run(options.tx) : prisma.$transaction(run);
}

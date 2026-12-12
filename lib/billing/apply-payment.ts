import { OrgPlan } from "@prisma/client";
import { CURRENCY } from "@/lib/pesapal";
import { getEffectivePlanCharge, monthsBought, type BillingCycle } from "@/lib/plan-prices";

/**
 * Verifying a completed Pesapal payment, and applying it to an organisation.
 *
 * Two paths reach this system and BOTH fire for the same transaction: Pesapal
 * redirects the customer's browser to /api/billing/callback and separately
 * sends a server-to-server notification to /api/webhooks/pesapal. Each had its
 * own copy of this logic, and the copies had already drifted three ways:
 *
 *   - Neither checked whether a transaction had already been applied, while
 *     both extend planRenewsAt from its current value. One payment therefore
 *     granted two months. Not an edge case — it is what happens on every
 *     successful payment, because both paths always run.
 *   - The callback verified against the raw price table while the webhook used
 *     the platform-settings override, so a custom price would make the callback
 *     reject payments the webhook accepted.
 *   - The callback recorded nothing when it refused, which is the same silent
 *     rejection that hid the original price-table defect for the life of the
 *     deployment.
 *
 * Split in two because the webhook verifies before it branches on payment
 * status, and only applies on "Completed". Reasons are returned rather than
 * logged, so each caller records them in its own way and the webhook's existing
 * strings stay byte-identical.
 */

async function getPrisma() {
  const { prisma } = await import("@/lib/prisma");
  return prisma;
}

export type Verification =
  | { ok: true; expected: number }
  | { ok: false; reason: string };

/** Does this transaction pay what the plan costs on its cycle, for the org it names? */
export async function verifyPaymentAgainstPlan(params: {
  plan: string;
  /** From the merchant reference; absent means monthly, as every reference before yearly billing was. */
  cycle?: BillingCycle;
  merchantReference: string;
  tx: { amount: number; currency?: string | null; merchant_reference?: string | null };
}): Promise<Verification> {
  const { plan, merchantReference, tx } = params;

  // Not a mishap — somebody trying to activate an organisation they did not
  // pay for. It used to leave no trace whatsoever.
  if (tx.merchant_reference !== merchantReference) {
    return { ok: false, reason: "merchant-reference-mismatch-possible-forgery" };
  }

  // The override first, so a platform-set price is authoritative on both paths.
  const expected = await getEffectivePlanCharge(plan, params.cycle ?? "MONTHLY");
  if (typeof expected !== "number") return { ok: false, reason: `no-price-configured-for-${plan}` };
  if (tx.currency !== CURRENCY) {
    return { ok: false, reason: `currency-mismatch-${tx.currency}-expected-${CURRENCY}` };
  }
  if (tx.amount !== expected) {
    // The path the price-table defect took, every time, for every plan.
    return { ok: false, reason: `amount-mismatch-paid-${tx.amount}-expected-${expected}` };
  }
  return { ok: true, expected };
}

export type Application =
  | { applied: true; orgName: string; renewsAt: Date }
  /** Already applied by the other path. Not an error — the correct outcome. */
  | { applied: false; alreadyApplied: true; orgName: string }
  | { applied: false; alreadyApplied?: false; reason: string };

/**
 * Extend the subscription, exactly once per transaction.
 *
 * "Once" is a unique row per tracking id in SubscriptionPayment, claimed in the
 * same database transaction as the extension, with the organisation row locked
 * so the callback and the notification queue behind one another. The claim
 * used to be the organisation's single "last tracking id" column, which only
 * remembers the most recent payment.
 */
export async function applyPaymentToOrg(params: {
  orgId: string;
  plan: string;
  cycle?: BillingCycle;
  orderTrackingId: string;
}): Promise<Application> {
  const { orgId, plan, orderTrackingId } = params;
  const months = monthsBought(params.cycle ?? "MONTHLY");

  const prisma = await getPrisma();
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM "Organization" WHERE "id" = ${orgId} FOR UPDATE`;
    const org = await tx.organization.findUnique({
      where: { id: orgId },
      select: { id: true, name: true, planRenewsAt: true },
    });
    // Paid for an organisation that no longer exists — money in, nothing to
    // credit it to, and previously no record that it happened.
    if (!org) return { applied: false, reason: "organisation-not-found" } as const;

    const now = new Date();
    const { paidPeriod, transitionSubscription } = await import("@/lib/billing/subscription");
    const period = paidPeriod(org.planRenewsAt, now, months);

    const claim = await tx.subscriptionPayment.createMany({
      data: [{ orgId, orderTrackingId, plan, periodStart: period.start, periodEnd: period.end }],
      skipDuplicates: true,
    });
    if (claim.count === 0) return { applied: false, alreadyApplied: true, orgName: org.name } as const;

    // The subscription module owns the organisation's billing fields; with the
    // same clock it arrives at the period claimed above.
    const moved = await transitionSubscription(orgId, { type: "PAYMENT_APPLIED", plan: plan as OrgPlan, orderTrackingId, months }, { tx, now });
    if (moved.status !== "APPLIED") throw new Error(`payment ${orderTrackingId}: subscription not updated (${moved.status})`);
    return { applied: true, orgName: org.name, renewsAt: moved.after.planRenewsAt ?? period.end } as const;
  });
}

export type Reversal =
  | { reversed: true; orgId: string; orgName: string; renewsAt: Date | null }
  /** Never applied here, or already taken back: nothing to do. */
  | { reversed: false };

/**
 * The provider reversed a payment it had completed: take back the period that
 * payment bought, once. The renewal date moves back by that period; the
 * lifecycle sweep then treats the organisation like any other past its date.
 */
export async function reverseSubscriptionPayment(orderTrackingId: string): Promise<Reversal> {
  const prisma = await getPrisma();
  return prisma.$transaction(async (tx) => {
    const payment = await tx.subscriptionPayment.findUnique({ where: { orderTrackingId } });
    if (!payment || payment.reversedAt) return { reversed: false } as const;

    await tx.$queryRaw`SELECT 1 FROM "Organization" WHERE "id" = ${payment.orgId} FOR UPDATE`;
    const claim = await tx.subscriptionPayment.updateMany({
      where: { id: payment.id, reversedAt: null },
      data: { reversedAt: new Date() },
    });
    if (claim.count === 0) return { reversed: false } as const;

    const { transitionSubscription } = await import("@/lib/billing/subscription");
    const bought = payment.periodEnd.getTime() - payment.periodStart.getTime();
    const moved = await transitionSubscription(
      payment.orgId,
      { type: "PAYMENT_REVERSED", boughtMs: bought, orderTrackingId },
      { tx },
    );
    if (moved.status !== "APPLIED") return { reversed: false } as const;
    return { reversed: true, orgId: payment.orgId, orgName: moved.orgName, renewsAt: moved.after.planRenewsAt } as const;
  });
}

import { transitionSubscription } from "@/lib/billing/subscription";
import { prisma } from "@/lib/prisma";
import { RENEWAL_GRACE_DAYS, RENEWAL_REMINDER_DAYS, TRIAL_REMINDER_DAYS } from "@/lib/billing-access";
import { formatEATDocDate } from "@/lib/date-eat";
import { sendRenewalReminder, sendTrialExpiryWarning, sendPaymentFailedAlert } from "@/lib/email";
import { alertStaff } from "@/lib/notifications/staff-alerts";
import { sendShopNotice } from "@/lib/notifications/shop-notices";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";

const DAY_MS = 86_400_000;
const REMINDER_DAYS = TRIAL_REMINDER_DAYS as readonly number[];
const RENEWAL_DAYS = RENEWAL_REMINDER_DAYS as readonly number[];

export type SubscriptionLifecycleResult = { remindersSent: number; renewalRemindersSent: number; markedPastDue: number };

/**
 * Subscription lifecycle sweep (run daily by the cron). Three jobs:
 *  1. Trial reminders at 14/7/3/1 days remaining — dashboard notification +
 *     email to org admins. Idempotent: a per-threshold SystemAuditEvent guards
 *     against re-sending if the sweep runs more than once a day.
 *  2. Renewal reminders at 7 and 1 days before a paid plan's renewal date, the
 *     same two ways. Guarded per renewal date, so each period gets its own.
 *  3. Renewal lapse — an ACTIVE org whose planRenewsAt has passed is flipped to
 *     PAST_DUE, which the existing assertOrgCanMutate gate already enforces as
 *     read-only. (Previously PAST_DUE was never written, so the branch was dead.)
 */
export async function runSubscriptionLifecycle(now: Date = new Date()): Promise<SubscriptionLifecycleResult> {
  const result: SubscriptionLifecycleResult = { remindersSent: 0, renewalRemindersSent: 0, markedPastDue: 0 };

  // ── 1. Trial reminders ────────────────────────────────────────────────────
  const trialing = await prisma.organization.findMany({
    // Not a deactivated organisation: nobody there can act on a reminder, and
    // it should not be nudged back towards a subscription it was switched off from.
    where: { isActive: true, plan: { not: "STARTER" }, billingStatus: "TRIALING", trialEndsAt: { gt: now } },
    select: { id: true, name: true, trialEndsAt: true },
  });

  for (const org of trialing) {
    if (!org.trialEndsAt) continue;
    const daysLeft = Math.ceil((org.trialEndsAt.getTime() - now.getTime()) / DAY_MS);
    if (!REMINDER_DAYS.includes(daysLeft)) continue;

    const action = `TRIAL_REMINDER_${daysLeft}D`;
    const already = await prisma.systemAuditEvent.findFirst({
      where: { orgId: org.id, entityId: org.id, action },
      select: { id: true },
    });
    if (already) continue;

    await alertStaff(org.id, {
      type: "BILLING",
      title: `Trial ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`,
      message: `Your free trial ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}. After that, pay for a plan or carry on with the free one.`,
    }).catch(() => {});

    const admins = await prisma.user.findMany({
      where: { orgId: org.id, role: "ADMIN", isActive: true },
      select: { email: true, name: true },
    });
    for (const admin of admins) {
      void sendTrialExpiryWarning(admin.email, admin.name, org.name, daysLeft);
    }
    await sendShopNotice(org.id, "TRIAL_ENDING", { date: formatEATDocDate(org.trialEndsAt) });

    await writeSystemAuditEvent({
      orgId: org.id,
      entityType: "Organization",
      entityId: org.id,
      action,
      summary: `Trial reminder sent — ${daysLeft} day${daysLeft === 1 ? "" : "s"} remaining`,
    });
    result.remindersSent++;
  }

  // ── 2. Renewal reminders ──────────────────────────────────────────────────
  // ACTIVE only: a cancelled plan is not nudged back into paying.
  const renewing = await prisma.organization.findMany({
    where: { isActive: true, plan: { not: "STARTER" }, billingStatus: "ACTIVE", planRenewsAt: { gt: now } },
    select: { id: true, name: true, plan: true, planRenewsAt: true },
  });

  for (const org of renewing) {
    if (!org.planRenewsAt) continue;
    const daysLeft = Math.ceil((org.planRenewsAt.getTime() - now.getTime()) / DAY_MS);
    if (!RENEWAL_DAYS.includes(daysLeft)) continue;

    // The date is part of the guard: next month's reminder is a new one.
    const action = `RENEWAL_REMINDER_${daysLeft}D_${org.planRenewsAt.toISOString().slice(0, 10)}`;
    const already = await prisma.systemAuditEvent.findFirst({
      where: { orgId: org.id, entityId: org.id, action },
      select: { id: true },
    });
    if (already) continue;

    const renewsOn = formatEATDocDate(org.planRenewsAt);
    await alertStaff(org.id, {
      type: "BILLING",
      title: daysLeft === 1 ? "Your plan renews tomorrow" : `Your plan renews in ${daysLeft} days`,
      message: `Your plan is paid until ${renewsOn}. Nothing is charged automatically, so pay in Settings, Billing before then.`,
    }).catch(() => {});

    const admins = await prisma.user.findMany({
      where: { orgId: org.id, role: "ADMIN", isActive: true },
      select: { email: true },
    });
    for (const admin of admins) {
      void sendRenewalReminder(admin.email, org.name, org.plan, renewsOn, daysLeft);
    }
    await sendShopNotice(org.id, "PAYMENT_DUE", { date: renewsOn });

    await writeSystemAuditEvent({
      orgId: org.id,
      entityType: "Organization",
      entityId: org.id,
      action,
      summary: `Renewal reminder sent, ${daysLeft} day${daysLeft === 1 ? "" : "s"} before ${renewsOn}`,
    });
    result.renewalRemindersSent++;
  }

  // ── 3. Renewal lapse → PAST_DUE ───────────────────────────────────────────
  const lapsed = await prisma.organization.findMany({
    where: { isActive: true, plan: { not: "STARTER" }, billingStatus: "ACTIVE", planRenewsAt: { lt: now } },
    select: { id: true, name: true, planRenewsAt: true },
  });

  for (const org of lapsed) {
    // Decided again under a lock on the organisation: a payment landing in
    // between has already moved the renewal date on, and is not marked overdue.
    const lapse = await transitionSubscription(org.id, { type: "RENEWAL_LAPSED" }, { now });
    if (lapse.status !== "APPLIED") continue;

    await alertStaff(org.id, {
      type: "BILLING",
      title: "Payment overdue",
      message: `Your subscription renewal is overdue. The workspace becomes read-only in ${RENEWAL_GRACE_DAYS} days unless you pay or move to the free plan.`,
    }).catch(() => {});

    const admins = await prisma.user.findMany({
      where: { orgId: org.id, role: "ADMIN", isActive: true },
      select: { email: true, name: true },
    });
    for (const admin of admins) {
      void sendPaymentFailedAlert(admin.email, admin.name, org.name);
    }
    const until = org.planRenewsAt && new Date(org.planRenewsAt.getTime() + RENEWAL_GRACE_DAYS * DAY_MS);
    // Found late, with the days of full use already over: step 4 says that instead.
    if (org.planRenewsAt && until && until > now) {
      await sendShopNotice(org.id, "PAYMENT_LATE", { date: formatEATDocDate(org.planRenewsAt), until: formatEATDocDate(until) });
    }

    result.markedPastDue++;
  }

  // ── 4. The day it became read-only, by WhatsApp ───────────────────────────
  // A few days back, so a sweep that did not run is made up for, and no
  // further, so switching the message on does not write to old accounts.
  const since = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const [trialsOver, graceOver] = await Promise.all([
    prisma.organization.findMany({
      where: { isActive: true, plan: { not: "STARTER" }, billingStatus: "TRIALING", trialEndsAt: { lt: now, gte: since(CATCH_UP_DAYS) } },
      select: { id: true, trialEndsAt: true },
    }),
    prisma.organization.findMany({
      where: { isActive: true, plan: { not: "STARTER" }, billingStatus: "PAST_DUE", planRenewsAt: { lt: since(RENEWAL_GRACE_DAYS), gte: since(RENEWAL_GRACE_DAYS + CATCH_UP_DAYS) } },
      select: { id: true, planRenewsAt: true },
    }),
  ]);
  for (const org of trialsOver) await sendShopNotice(org.id, "TRIAL_ENDED", { date: formatEATDocDate(org.trialEndsAt!) }, { once: `${org.id}:${org.trialEndsAt!.toISOString()}` });
  for (const org of graceOver) await sendShopNotice(org.id, "READ_ONLY", {}, { once: `${org.id}:${org.planRenewsAt!.toISOString()}` });

  return result;
}

const CATCH_UP_DAYS = 3;

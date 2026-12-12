// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { loadOrgZone } from "@/lib/org-zone";
import { startOfMonthIn } from "@/lib/date-ranges";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { assertAccountCanWrite } from "@/lib/org-write";
import { PLAN_LIMITS, PLAN_LABELS, getLimitsForOrg } from "@/lib/plan-limits";
import { PlanBanner } from "@/components/shared/PlanBanner";
import { TRIAL_DAYS } from "@/lib/billing-access";
import { transitionSubscription } from "@/lib/billing/subscription";
import { submitOrder, getOrCreateIpnId, buildMerchantRef, CURRENCY } from "@/lib/pesapal";
import { getEffectivePlanCharge, getEffectivePlanPrices, priceForCycle, YEARLY_MONTHS_CHARGED, type BillingCycle } from "@/lib/plan-prices";
import { getOrgModules } from "@/lib/module-access";
import { OrgModuleControls } from "@/components/settings/OrgModuleControls";
import { formatMoney, normalizeCurrency, roundMoney } from "@/lib/currency";
import { getReferenceRate } from "@/lib/currency/reference-rate";
import { getPesapalConsumerKey, getPesapalConsumerSecret } from "@/lib/platform-settings";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { flash } from "@/lib/flash";
import { OverflowDangerAction } from "@/components/shared/OverflowDangerAction";
import { FoldSection } from "@/components/shared/FoldSection";
import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { formatEATDate } from "@/lib/date-eat";
import { planChoice } from "@/lib/billing/plan-choice";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

type PaidPlan = "STANDARD" | "GROWTH" | "PREMIUM" | "ENTERPRISE";

// What each plan gives, in the words on its card.
const PLAN_FEATURES: Record<"STARTER" | PaidPlan, string[]> = {
  STARTER: [
    `${PLAN_LIMITS.STARTER.maxUsers} team members`,
    `${PLAN_LIMITS.STARTER.maxJobsPerMonth} jobs a month`,
    `${PLAN_LIMITS.STARTER.maxParts} stock items`,
    "Jobs, reports and complaints",
    "A form clients fill in themselves",
  ],
  STANDARD: [
    `${PLAN_LIMITS.STANDARD.maxUsers} team members`,
    `${PLAN_LIMITS.STANDARD.maxJobsPerMonth} jobs a month`,
    `${PLAN_LIMITS.STANDARD.maxParts} stock items`,
    "Invoices, sales and stock",
    "Invite links and WhatsApp alerts",
  ],
  GROWTH: [
    `${PLAN_LIMITS.GROWTH.maxUsers} team members`,
    `${PLAN_LIMITS.GROWTH.maxJobsPerMonth} jobs a month`,
    `${PLAN_LIMITS.GROWTH.maxParts} stock items`,
    "Point of sale, supplier orders and field visits",
    "Your own branding and faster support",
  ],
  PREMIUM: [
    `${PLAN_LIMITS.PREMIUM.maxUsers} team members`,
    `${PLAN_LIMITS.PREMIUM.maxJobsPerMonth} jobs a month`,
    `${PLAN_LIMITS.PREMIUM.maxParts} stock items`,
    `Up to ${PLAN_LIMITS.PREMIUM.maxBranches} branches`,
    "Every module and deeper reports",
  ],
  ENTERPRISE: [
    "Unlimited team members",
    "Unlimited jobs and stock items",
    "Unlimited branches",
    "Documents under your own name and a service agreement",
    "Your own account manager",
  ],
};

type Notice = { tone: "success" | "warn" | "error"; title: string; body: string };

function NoticeStrip({ notice }: { notice: Notice }) {
  const tone =
    notice.tone === "success"
      ? "border-emerald-500/30 bg-emerald-500/10"
      : notice.tone === "error"
        ? "border-red-500/30 bg-red-500/10"
        : "border-amber-500/30 bg-amber-500/10";
  return (
    <p role="status" className={`rounded-xl border px-4 py-2.5 text-[0.8125rem] text-[var(--ink-muted)] ${tone}`}>
      <span className="font-semibold text-[var(--ink)]">{notice.title}.</span> {notice.body}
    </p>
  );
}

function PlanFeatures({ features }: { features: string[] }) {
  return (
    <ul className="space-y-1.5 text-[0.8125rem] text-[var(--ink-muted)]">
      {features.map((f) => (
        <li key={f} className="flex items-start gap-2">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0 text-[var(--ink-muted)]">
            <path d="m5 12 5 5L20 7" />
          </svg>
          <span className="min-w-0">{f}</span>
        </li>
      ))}
    </ul>
  );
}

function PaymentProviderCard({ testMode, connected, reference }: { testMode: boolean; connected: boolean; reference: string | null }) {
  return (
    <div className={cardClass}>
      <p className={cardHead}>How you pay</p>
      <div className="space-y-1 px-4 py-3 text-[0.8125rem]">
        <p className="font-semibold text-[var(--ink)]">Pesapal{testMode ? " (test mode)" : ""}</p>
        <p className="text-[var(--ink-muted)]">
          {connected ? "Connected and ready to take payments." : "Not connected yet. Online payment is switched on by the system owner."}
        </p>
        {reference ? (
          <p className="text-[var(--ink-muted)]">Last payment reference: <span className="mono [overflow-wrap:anywhere]">{reference}</span></p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Pay for a year at once: YEARLY_MONTHS_CHARGED months' price for twelve.
 * A second, quieter form beside each plan's monthly button, posting the same
 * action with cycle=YEARLY.
 */
function PayYearly({ plan, monthly }: { plan: string; monthly: number }) {
  const free = 12 - YEARLY_MONTHS_CHARGED;
  return (
    <form action={subscribeToPlan}>
      <input type="hidden" name="plan" value={plan} />
      <input type="hidden" name="cycle" value="YEARLY" />
      <SubmitButton fullWidth variant="secondary" pendingLabel="Opening payment">
        Pay a year: {formatMoney(priceForCycle(monthly, "YEARLY"))}
      </SubmitButton>
      <p className="mt-1 text-center text-[0.75rem] text-[var(--ink-muted)]">
        12 months for the price of {YEARLY_MONTHS_CHARGED}, {free} months free
      </p>
    </form>
  );
}

// ── Server actions ────────────────────────────────────────────────────────────

async function startGrowthTrial() {
  "use server";

  const { user, orgId } = await requireOrgSession();
  if (!can.manageUsers(user)) redirect("/settings/billing");
  assertAccountCanWrite(user.accessMode);

  // Only for an organisation still on the free plan; the subscription module
  // refuses any other, and records the trial when it starts.
  const started = await transitionSubscription(orgId, { type: "TRIAL_STARTED", plan: "GROWTH", days: 14 }, { actorUserId: user.id });
  if (started.status !== "APPLIED") redirect("/settings/billing");

  revalidatePath("/settings/billing");
  redirect(flash("/dashboard", "Saved"));
}

async function subscribeToPlan(formData: FormData) {
  "use server";

  const { user, orgId, org } = await requireOrgSession();
  if (!can.manageUsers(user)) redirect("/settings/billing");
  assertAccountCanWrite(user.accessMode);

  const targetPlan = formData.get("plan") as "STANDARD" | "GROWTH" | "PREMIUM" | "ENTERPRISE";
  if (!["STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"].includes(targetPlan)) redirect("/settings/billing");

  // The page does not offer this; a page left open since before a payment could.
  if (planChoice(org, targetPlan) === "WAIT") redirect("/settings/billing?payment=lower-plan");

  const cycle: BillingCycle = formData.get("cycle") === "YEARLY" ? "YEARLY" : "MONTHLY";

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const merchantRef = buildMerchantRef(orgId, targetPlan, cycle);

  let redirectUrl: string;
  try {
    const ipnId = await getOrCreateIpnId();

    // The override, not the raw table. The webhook and the callback verify the
    // amount against getEffectivePlanPrice, so charging the base price while a
    // platform override is set would have every payment rejected for an amount
    // mismatch — one price to charge and another to verify, which is the exact
    // defect this system already had once.
    const amount = await getEffectivePlanCharge(targetPlan, cycle);
    if (amount == null) throw new Error(`No price configured for ${targetPlan}`);

    const result = await submitOrder({
      merchantReference: merchantRef,
      amount,
      currency: CURRENCY,
      description: `${PLAN_LABELS[targetPlan]} plan, ${cycle === "YEARLY" ? "12 months" : "1 month"}`,
      callbackUrl: `${baseUrl}/api/billing/callback`,
      ipnId,
      email: user.email,
      name: user.name,
    });
    redirectUrl = result.redirect_url;
  } catch (err) {
    // Unconfigured credentials, an unregisterable IPN, or Pesapal being down
    // all threw out of this action unhandled, so pressing Subscribe produced a
    // bare error page with a digest and no explanation. Nothing has been
    // charged at this point, and saying so is the whole message.
    console.error("[billing/subscribe]", err);
    redirect("/settings/billing?payment=unavailable");
  }

  redirect(redirectUrl);
}

async function cancelPlan() {
  "use server";

  const { user, orgId } = await requireOrgSession();
  if (!can.manageUsers(user)) redirect("/settings/billing");
  assertAccountCanWrite(user.accessMode);

  await transitionSubscription(orgId, { type: "CANCELLED" }, { actorUserId: user.id });

  revalidatePath("/settings/billing");
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ suspended?: string; payment?: string }>;
}) {
  const params = await searchParams;
  const isSuspended = params.suspended === "1";
  const { user, orgId } = await requireOrgSession();
  if (!can.viewBilling(user)) redirect("/dashboard");
  const isAdmin = can.manageUsers(user);

  const [org, enabledModules] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        baseCurrency: true,
        name: true,
        plan: true,
        billingStatus: true,
        trialEndsAt: true,
        planRenewsAt: true,
        planCancelledAt: true,
        flwSubscriptionId: true,
      },
    }),
    getOrgModules(orgId),
  ]);

  if (!org) redirect("/dashboard");
  const enabledModuleList = [...enabledModules];

  const now = new Date();
  const trialDaysLeft = org.trialEndsAt
    ? Math.max(0, Math.ceil((org.trialEndsAt.getTime() - now.getTime()) / 86_400_000))
    : null;

  // Current plan usage — shown in the plan banner on the main billing view.
  const planInfo = await getLimitsForOrg(orgId);

  // Plans are charged in shillings. A business that keeps its books in another
  // currency is also shown about how much that is, from the published daily
  // rate. With no fresh rate, nothing is shown rather than a stale figure.
  const homeCurrency = normalizeCurrency(org.baseCurrency, CURRENCY);
  const chargeRate = homeCurrency === CURRENCY ? null : await getReferenceRate(homeCurrency, CURRENCY);
  const inHomeCurrency = (charge: number | null | undefined) =>
    chargeRate && !chargeRate.stale && charge
      ? `About ${formatMoney(roundMoney(charge / chargeRate.rate, homeCurrency), homeCurrency)}, charged in ${CURRENCY}`
      : null;
  const tz = await loadOrgZone(orgId);
  const monthStart = startOfMonthIn(now, tz);
  const [activeUserCount, jobsThisMonth, partCount] = await Promise.all([
    prisma.user.count({ where: { orgId, isActive: true } }),
    prisma.job.count({ where: { orgId, receivedAt: { gte: monthStart } } }),
    prisma.part.count({ where: { orgId, isActive: true } }),
  ]);

  const isFreeStarter = org.billingStatus === "TRIALING" && org.trialEndsAt == null;

  const isStarterTrialExpired =
    org.plan === "STARTER" &&
    org.billingStatus === "TRIALING" &&
    org.trialEndsAt != null &&
    org.trialEndsAt < now;

  const isGrowthTrialExpired =
    org.plan === "GROWTH" &&
    org.billingStatus === "TRIALING" &&
    org.trialEndsAt != null &&
    org.trialEndsAt < now;

  const isTrialActive =
    org.billingStatus === "TRIALING" &&
    org.trialEndsAt != null &&
    org.trialEndsAt > now;

  // Growth trial is available only when org is still on Starter (never upgraded yet)
  const canStartGrowthTrial = isAdmin && isStarterTrialExpired;

  const isPastDue = org.billingStatus === "PAST_DUE";

  const paymentNotice: Notice | null = (() => {
    if (params.payment === "success") return { tone: "success" as const, title: "Payment received", body: "Your subscription is active." };
    if (params.payment === "unavailable") return { tone: "warn" as const, title: "Payments are not available right now", body: "You have not been charged. This is a problem on our side, not with your details. Please try again shortly, or contact support if it continues." };
    if (params.payment === "failed") return { tone: "error" as const, title: "Payment failed", body: "Nothing was taken. Try again or pay another way." };
    if (params.payment === "lower-plan") return { tone: "warn" as const, title: "That plan is below yours", body: "You have not been charged. You can choose it when your paid time ends." };
    if (params.payment === "cancelled") return { tone: "warn" as const, title: "Payment cancelled", body: "You can pay at any time." };
    return null;
  })();

  const [pesapalKey, pesapalSecret] = isAdmin
    ? await Promise.all([getPesapalConsumerKey(), getPesapalConsumerSecret()])
    : [null, null];
  const pesapalConfigured = Boolean(pesapalKey && pesapalSecret);
  const pesapalMode = process.env.PESAPAL_ENV === "production" ? "live" : "sandbox";

  // Every price shown here is the one checkout will charge and the webhook will
  // verify — a platform override has to move all three together or a customer
  // is quoted one figure, charged it, and has the payment rejected against
  // another. Loaded before the suspension wall, which shows the plans too.
  const prices = await getEffectivePlanPrices();

  // ── Suspension wall ───────────────────────────────────────────────────────
  if (isSuspended || isStarterTrialExpired || isGrowthTrialExpired || isPastDue) {
    const alertTitle = isGrowthTrialExpired
      ? "Your Growth trial has ended"
      : isPastDue
      ? "Payment overdue"
      : "Your free trial has ended";

    const alertBody = isGrowthTrialExpired
      ? "Subscribe to Growth or Enterprise to restore access to your workspace."
      : isPastDue
      ? "Your last payment failed. Re-subscribe below to restore full access."
      : `Your ${TRIAL_DAYS}-day free trial has expired. Choose a plan below to continue using your workspace.`;

    return (
      <section className="space-y-4">
        {paymentNotice ? <NoticeStrip notice={paymentNotice} /> : null}

        <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3">
          <p className="text-[0.9375rem] font-semibold text-red-700 dark:text-red-400">{alertTitle}</p>
          <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-muted)]">{alertBody}</p>
        </div>

        {!isAdmin && (
          <p className={`${cardClass} px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]`}>
            Only an admin can change the subscription.
          </p>
        )}

        {isAdmin && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {(
              [
                { key: "STANDARD" as const },
                { key: "GROWTH" as const, highlight: true },
                { key: "PREMIUM" as const },
                { key: "ENTERPRISE" as const },
              ] as Array<{ key: PaidPlan; highlight?: boolean }>
            ).map(({ key, highlight }) => (
              <div key={key} className={`${cardClass} flex flex-col`}>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
                  <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">{PLAN_LABELS[key]}</p>
                  {highlight ? <StatusBadge tone="accent">Most chosen</StatusBadge> : null}
                </div>
                <div className="flex flex-1 flex-col gap-3 px-4 py-3">
                  <div>
                    <p className="text-[1.0625rem] font-bold tabular-nums text-[var(--ink)]">
                      {formatMoney(prices[key] ?? 0)}
                      <span className="text-[0.8125rem] font-normal text-[var(--ink-muted)]"> a month</span>
                    </p>
                    {inHomeCurrency(prices[key]) ? (
                      <p className="text-[0.75rem] text-[var(--ink-muted)]">{inHomeCurrency(prices[key])}</p>
                    ) : null}
                  </div>
                  <PlanFeatures features={PLAN_FEATURES[key]} />
                  <div className="mt-auto space-y-2">
                    <form action={subscribeToPlan}>
                      <input type="hidden" name="plan" value={key} />
                      <SubmitButton fullWidth variant={highlight ? "primary" : "secondary"} pendingLabel="Opening payment">
                        Subscribe to {PLAN_LABELS[key]}
                      </SubmitButton>
                    </form>
                    <PayYearly plan={key} monthly={prices[key] ?? 0} />
                    {key === "GROWTH" && canStartGrowthTrial && (
                      <form action={startGrowthTrial}>
                        <SubmitButton fullWidth variant="secondary" pendingLabel="Starting">
                          Try Growth free for 14 days
                        </SubmitButton>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {isAdmin ? (
          <PaymentProviderCard testMode={pesapalMode !== "live"} connected={pesapalConfigured} reference={org.flwSubscriptionId} />
        ) : null}
      </section>
    );
  }

  // ── Normal billing page (active trial or paid) ─────────────────────────────
  const plans: Array<{
    key: "STARTER" | PaidPlan;
    price: number | null;
    highlight?: boolean;
  }> = [
    { key: "STARTER", price: null },
    { key: "STANDARD", price: prices.STANDARD ?? null },
    { key: "GROWTH", price: prices.GROWTH ?? null, highlight: true },
    { key: "PREMIUM", price: prices.PREMIUM ?? null },
    { key: "ENTERPRISE", price: prices.ENTERPRISE ?? null },
  ];

  // The one filled button: paying for the plan the business is on, or, on the
  // free plan, the plan most businesses move to.
  const mainPlan = org.plan !== "STARTER" ? org.plan : plans.find((p) => p.highlight)?.key;

  const statusTone: BadgeTone =
    org.billingStatus === "ACTIVE" ? "success" : org.billingStatus === "TRIALING" ? "sky" : org.billingStatus === "PAST_DUE" ? "danger" : "neutral";
  const statusWords =
    org.billingStatus === "TRIALING" ? (isFreeStarter ? "Free" : "Free trial") :
    org.billingStatus === "ACTIVE"   ? "Active" :
    org.billingStatus === "PAST_DUE" ? "Payment overdue" :
                                       "Cancelled";

  return (
    <section className="space-y-4">
      {paymentNotice ? <NoticeStrip notice={paymentNotice} /> : null}

      <div className={cardClass}>
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-1.5">
          <p className="py-1 text-[0.8125rem] font-semibold text-[var(--ink)]">Your plan</p>
          {isAdmin && org.billingStatus === "ACTIVE" && (
            <OverflowDangerAction
              label="Cancel subscription"
              menuLabel="Subscription actions"
              action={cancelPlan}
              confirm={{ title: "Cancel your subscription?", description: "Access continues to the end of this billing period, then the workspace stops.", confirmLabel: "Cancel subscription" }}
            />
          )}
        </div>
        <div className="space-y-1.5 px-4 py-3 text-[0.8125rem]">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[1.0625rem] font-bold text-[var(--ink)]">{PLAN_LABELS[org.plan]}</p>
            <StatusBadge tone={statusTone}>{statusWords}</StatusBadge>
          </div>

          {isTrialActive && trialDaysLeft !== null && (
            <>
              <p className="text-[var(--ink-muted)]">
                {trialDaysLeft > 0
                  ? <>{org.plan === "STARTER" ? "Free trial" : "Growth trial"}, <span className="font-medium text-[var(--ink)]">{trialDaysLeft} day{trialDaysLeft !== 1 ? "s" : ""} left</span></>
                  : "Your trial has ended."}
              </p>
              {org.plan === "STARTER" && trialDaysLeft <= 7 && trialDaysLeft > 0 && (
                <p className="text-amber-700 dark:text-amber-400">Your trial ends soon. Upgrade to keep going.</p>
              )}
            </>
          )}

          {org.billingStatus === "ACTIVE" && org.planRenewsAt && (
            <p className="text-[var(--ink-muted)]">
              Renews on <span className="font-medium text-[var(--ink)]">{formatEATDate(org.planRenewsAt)}</span>,{" "}
              <span className="tabular-nums">{formatMoney(prices[org.plan] ?? 0)}</span> a month
              {inHomeCurrency(prices[org.plan]) ? <span className="block">{inHomeCurrency(prices[org.plan])}</span> : null}
            </p>
          )}

          {org.billingStatus === "CANCELLED" && org.planCancelledAt && (
            <p className="text-amber-700 dark:text-amber-400">
              Subscription cancelled. Access continues to the end of this billing period.
            </p>
          )}
        </div>
      </div>

      {/* Plan usage vs limits */}
      <PlanBanner plan={planInfo.plan} limits={planInfo} usage={{ users: activeUserCount, jobsThisMonth, parts: partCount }} />

      <FoldSection title="Modules">
        <div className={cardClass}>
          <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2.5">
            <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Modules</p>
            <p className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{enabledModuleList.length} of 10 switched on</p>
          </div>
          {/* Was a read-only list telling the customer to ask a platform
              administrator — a support request between them and a feature they
              are entitled to. */}
          <OrgModuleControls
            enabled={enabledModuleList}
            canEdit={isAdmin}
          />
        </div>
      </FoldSection>

      {/* Plan cards — hide Starter upgrade (it's the free tier, no upgrade path back to it) */}
      <div id="plans" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        {plans.map(({ key, price }) => {
          const isCurrent = org.plan === key;
          const choice = planChoice(org, key, now);
          const isDowngrade = key === "STARTER" || choice === "WAIT";
          // The current plan can be paid for too: a trial is turned into a paid
          // month, and a paid plan is renewed for another month from the day it
          // runs out. Without this there was no way to keep the plan you were on.
          const canSubscribe = isAdmin && !isDowngrade;
          const subscribeLabel =
            choice === "UPGRADE" ? `Upgrade to ${PLAN_LABELS[key]}` :
            choice === "CHOOSE"  ? `Choose ${PLAN_LABELS[key]}` :
            choice === "RENEW"   ? `Renew ${PLAN_LABELS[key]}` :
                                   `Pay for ${PLAN_LABELS[key]}`;

          return (
            <div key={key} className={`${cardClass} flex flex-col`}>
              <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
                <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">{PLAN_LABELS[key]}</p>
                {isCurrent ? <StatusBadge tone="accent">Your plan</StatusBadge> : null}
              </div>
              <div className="flex flex-1 flex-col gap-3 px-4 py-3">
                <div>
                  <p className="text-[1.0625rem] font-bold tabular-nums text-[var(--ink)]">
                    {price === null ? (
                      <span>Free</span>
                    ) : (
                      <>
                        {formatMoney(price)}
                        <span className="text-[0.8125rem] font-normal text-[var(--ink-muted)]"> a month</span>
                      </>
                    )}
                  </p>
                  {inHomeCurrency(price) ? (
                    <p className="text-[0.75rem] text-[var(--ink-muted)]">{inHomeCurrency(price)}</p>
                  ) : null}
                </div>

                <PlanFeatures features={PLAN_FEATURES[key]} />

                {canSubscribe && (
                  <div className="mt-auto space-y-2">
                    <form action={subscribeToPlan}>
                      <input type="hidden" name="plan" value={key} />
                      <SubmitButton fullWidth variant={key === mainPlan ? "primary" : "secondary"} pendingLabel="Opening payment">
                        {subscribeLabel}
                      </SubmitButton>
                    </form>
                    {price !== null ? <PayYearly plan={key} monthly={price} /> : null}
                  </div>
                )}

                {isDowngrade && !isCurrent && (
                  <p className="mt-auto text-[0.75rem] text-[var(--ink-muted)]">
                    {key === "STARTER"
                      ? "To move down to this plan, cancel your subscription first."
                      : org.billingStatus === "CANCELLED" && org.planRenewsAt
                        ? `You can choose this plan when your paid time ends on ${formatEATDate(org.planRenewsAt)}.`
                        : "To move down to this plan, cancel your subscription, then choose it when your paid time ends."}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {isAdmin ? (
        <PaymentProviderCard testMode={pesapalMode !== "live"} connected={pesapalConfigured} reference={org.flwSubscriptionId} />
      ) : (
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Only an admin can change the subscription.
        </p>
      )}
    </section>
  );
}

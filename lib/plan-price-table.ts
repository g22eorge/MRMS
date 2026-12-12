/**
 * Canonical plan prices, in UGX per month. Dependency-free on purpose: the
 * onboarding form (a client component) renders these, and any import chain
 * reaching server modules (@prisma/client, platform-settings) crashes the
 * browser bundle. Server logic lives in lib/plan-prices.ts, which re-exports
 * this table.
 *
 * STARTER is absent on purpose: it is free.
 */
export const PLAN_PRICES: Record<string, number> = {
  STANDARD:    35_000,
  GROWTH:      75_000,
  PREMIUM:    150_000,
  ENTERPRISE: 250_000,
};

/**
 * Monthly or yearly. A year is charged as YEARLY_MONTHS_CHARGED months and buys
 * twelve: two months free for paying up front (set 2026-12-12, at go-live).
 */
export type BillingCycle = "MONTHLY" | "YEARLY";
export const YEARLY_MONTHS_CHARGED = 10;

/** Months of service a payment on this cycle buys. */
export function monthsBought(cycle: BillingCycle): number {
  return cycle === "YEARLY" ? 12 : 1;
}

/** What a cycle costs, from the plan's monthly price. */
export function priceForCycle(monthly: number, cycle: BillingCycle): number {
  return cycle === "YEARLY" ? monthly * YEARLY_MONTHS_CHARGED : monthly;
}

/**
 * The prices charged at checkout, and therefore the prices to verify against.
 * An alias rather than a second table: a second copy is what caused the drift.
 */
export const FALLBACK_PLAN_PRICES: Record<string, number> = { ...PLAN_PRICES };

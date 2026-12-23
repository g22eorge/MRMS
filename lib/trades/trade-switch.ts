/**
 * What a business gets when the platform console moves it to another trade
 * while it has no open jobs: the modules a new business of that trade starts
 * with, as far as its plan already covers them, and the new trade's starter
 * price list in place of the old one, if the old one was never touched.
 *
 * Pure: the console action and its tests share it.
 */
import type { OrgModule } from "@prisma/client";

import { planCoversModule } from "@/lib/module-catalog";
import { signUpModulesFor, tradeOffersModule } from "./modules";
import { starterPriceItems } from "./workspace";

/** Modules to switch on for the new trade: its sign up modules the plan covers. No bill moves. */
export function modulesGainedOnSwitch(tradeKey: string, plan: string): OrgModule[] {
  return signUpModulesFor(tradeKey).filter((m) => tradeOffersModule(tradeKey, m) && planCoversModule(plan, m));
}

// Price as stored (a Decimal or a number, depending on the reader); only whether it is set matters here.
type PriceRow = { name: string; unit: string | null; kind: string; price: unknown; kitParts: unknown };

/**
 * Whether the price list is still the old trade's starter list, untouched:
 * the same rows by name and unit, no price set and no kit filled. Only then
 * is it swapped; anything the business typed is kept.
 */
export function priceListIsUntouchedStarter(rows: readonly PriceRow[], oldTradeKey: string | null | undefined): boolean {
  const starter = starterPriceItems(oldTradeKey);
  if (rows.length !== starter.length) return false;
  const key = (r: { name: string; unit: string | null; kind: string }) => `${r.kind}|${r.name}|${r.unit ?? ""}`;
  const wanted = new Set(starter.map(key));
  return rows.every((r) => r.price === null && (r.kitParts === null || r.kitParts === undefined) && wanted.has(key(r)));
}

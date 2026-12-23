/**
 * Which modules each trade starts with at sign up, which ones a trade is never
 * offered, and which pages a trade has no use for (Warranty for a tailor).
 * Repair keeps today's sign up choices and every page.
 *
 * Client safe: type-only Prisma import, so the onboarding form can use it.
 */
import type { OrgModule } from "@prisma/client";
import { DEFAULT_TRADE_KEY, tradeTemplate } from "./templates";

/** What every trade other than repair starts with. */
const BASE: readonly OrgModule[] = ["JOBS", "INVOICING", "REPORTS", "COMPLAINTS"];

/** Today's sign up choice for repair, unchanged. */
const REPAIR_SIGN_UP: readonly OrgModule[] = ["INVOICING", "REPORTS"];

const EXTRA: Record<string, readonly OrgModule[]> = {
  appliance: ["INVENTORY"],
  equipment: ["INVENTORY", "FIELD"],
  garage: ["INVENTORY", "PURCHASE_ORDERS"],
  printing: ["INVENTORY", "SALES"],
  tailoring: [],
  installer: ["INVENTORY", "FIELD", "SALES"],
  furniture: ["INVENTORY"],
  signs: ["SALES", "FIELD"],
  clearing: ["SALES"],
  custom: [],
};

/** What a trade that sells goods and takes no jobs starts with. */
const SHOP: Record<string, readonly OrgModule[]> = {
  retail: ["POS", "INVENTORY", "PURCHASE_ORDERS", "INVOICING", "REPORTS"],
  wholesale: ["POS", "INVENTORY", "PURCHASE_ORDERS", "INVOICING", "SALES", "REPORTS"],
};

/** Modules that do not fit a trade: never offered to it, at sign up or in Settings. */
const NOT_OFFERED: Record<string, readonly OrgModule[]> = {
  clearing: ["POS"],
};

const isRepair = (tradeKey?: string | null) => !tradeKey || tradeKey === DEFAULT_TRADE_KEY;

/** The modules ticked at sign up once a trade is picked. */
export function signUpModulesFor(tradeKey?: string | null): OrgModule[] {
  if (isRepair(tradeKey)) return [...REPAIR_SIGN_UP];
  if (SHOP[tradeKey!]) return [...SHOP[tradeKey!]];
  return [...BASE, ...(EXTRA[tradeKey!] ?? [])];
}

/** Whether a business of this trade may have this module at all. */
export function tradeOffersModule(tradeKey: string | null | undefined, module: OrgModule): boolean {
  if (isRepair(tradeKey)) return true;
  return !(NOT_OFFERED[tradeKey!] ?? []).includes(module);
}

/** A page a trade has no use for, hidden from its menus and closed to it. */
export function tradeHidesRoute(href: string, tradeKey?: string | null): boolean {
  if (isRepair(tradeKey)) return false;
  if (href === "/warranty" || href.startsWith("/warranty/")) return !tradeTemplate(tradeKey).warranty;
  return false;
}

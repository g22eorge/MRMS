import { canFollow } from "@/lib/nav/page-guards";
import { can } from "@/lib/permissions";

type MatchUser = Parameters<typeof can.manageInventory>[0];

/** Matching an invoice line to stock moves stock and sets its cost: it takes both rights. */
export const canMatchStock = (user: MatchUser): boolean =>
  can.manageInventory(user) && (can.createInvoices(user) || can.approveInvoices(user));

/**
 * "Add to inventory" writes a purchase and changes the profit of a past month:
 * administrators only for now (owner, 2026-12-15). To open it to others, or
 * retire it, change this one rule.
 */
export const canAddToInventory = (user: MatchUser & { role: string }, modules: Set<string>): boolean =>
  user.role === "ADMIN" && canMatchStock(user) && purchasePageFor(user, modules) !== null;

/** Where to record a purchase already received, for someone who may. */
export function purchasePageFor(user: MatchUser, modules: Set<string>): string | null {
  const href = "/inventory/purchase-orders/new?fast=1";
  return modules.has("PURCHASE_ORDERS") && canFollow(href, user) ? href : null;
}

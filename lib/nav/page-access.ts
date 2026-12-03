import type { Role } from "@prisma/client";

import { documentsNavForRole } from "@/lib/documents/routes";
import { orderedNavForRole } from "@/lib/nav/sidebar-model";
import { can } from "@/lib/permissions";

/**
 * Who may open a page that the menu links to. The menu (lib/nav/sidebar-model,
 * lib/documents/routes) decides who is shown a link; this decides who the page
 * lets in, and a person shown the link is always let in. Both are asked by
 * tests/unit/menu-links-open.test.ts for every role.
 *
 * Opening a page is not permission to change what is on it: each write keeps
 * its own check (can.manageIntake, can.createInvoices, can.voidInvoices, ...).
 */
export type AccessUser = { role: Role; permissions?: string[] };

const seesDocuments = (user: AccessUser) => can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role);

/** The page's own rule: who gets in whether or not the menu lists the page for them. */
export const PAGE_GUARDS: Record<string, (user: AccessUser) => boolean> = {
  "/intake": (user) => can.viewIntake(user),
  "/sales": (user) => can.viewAllSales(user) || can.createLeads(user),
  "/sales/campaigns": (user) => ["ADMIN", "OPS"].includes(user.role),
  "/pos": (user) => seesDocuments(user) || can.openPosSession(user),
  "/documents/quotations": seesDocuments,
  "/documents/receipts": seesDocuments,
  "/documents/delivery-notes": seesDocuments,
};

function menuLists(href: string, user: AccessUser): boolean {
  return (
    orderedNavForRole(user.role, user.permissions ?? []).some((item) => item.href === href) ||
    documentsNavForRole(user.role).some((item) => item.href === href)
  );
}

export function canOpenPage(href: string, user: AccessUser): boolean {
  const guard = PAGE_GUARDS[href];
  if (!guard) return false;
  return guard(user) || menuLists(href, user);
}

/**
 * Sales staff and technicians work their own quotations; the whole list is for
 * those who see the money or the whole sales team. Same rule as
 * app/api/quotations/[id].
 */
export function ownQuotationsOnly(user: AccessUser): boolean {
  return !can.viewAllSales(user) && !can.viewFinancials(user);
}

/** Leads and sales quotations: only your own unless you see the whole team's. */
export function ownSalesWorkOnly(user: AccessUser): boolean {
  return !can.viewAllSales(user);
}

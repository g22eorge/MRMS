import type { Role } from "@prisma/client";

import { can } from "@/lib/permissions";

/**
 * Each page's own rule: who gets in. The menu (lib/nav/sidebar-model) shows a
 * link to everyone the rule admits, and lib/nav/page-access admits everyone the
 * menu lists, so the two cannot drift apart. No menu imports here: the menu
 * reads this file.
 */
export type AccessUser = { role: Role; permissions?: string[] };

const seesDocuments = (user: AccessUser) => can.viewFinancials(user) || ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role);
const seesRepairPayables = (user: AccessUser) => can.approveInvoices(user) || can.reviewExternalBills(user);

export const PAGE_GUARDS: Record<string, (user: AccessUser) => boolean> = {
  "/intake": (user) => can.viewIntake(user),
  "/sales": (user) => can.viewAllSales(user) || can.createLeads(user),
  // Bulk messages to leads and clients: managers only.
  "/sales/campaigns": (user) => ["ADMIN", "OPS", "MANAGER", "SALES_MANAGER"].includes(user.role),
  "/pos": (user) => seesDocuments(user) || can.openPosSession(user),
  "/documents/quotations": seesDocuments,
  "/documents/receipts": seesDocuments,
  "/documents/delivery-notes": seesDocuments,
  "/payables": (user) => seesRepairPayables(user) || can.runFinancialReports(user) || can.viewFinancials(user),
  "/payout-followups": (user) => seesRepairPayables(user),
};

/**
 * Sales staff and technicians work their own quotations and receipts; the whole
 * list is for those who see the money or the whole sales team. Same rule as
 * app/api/quotations/[id].
 */
export function ownDocumentsOnly(user: AccessUser): boolean {
  return !can.viewAllSales(user) && !can.viewFinancials(user);
}

/** Leads and sales quotations: only your own unless you see the whole team's. */
export function ownSalesWorkOnly(user: AccessUser): boolean {
  return !can.viewAllSales(user);
}

import type { Role } from "@prisma/client";

import { can } from "@/lib/permissions";
import { canAccessAccountantFinance, canAccessFinanceHub, canAccessSalaries } from "@/lib/finance/routes";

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
  "/payables": (user) => can.viewCosts(user) && (seesRepairPayables(user) || can.runFinancialReports(user) || can.viewFinancials(user)),
  "/payout-followups": (user) => can.viewCosts(user) && seesRepairPayables(user),
  // Everyone else reaches it from Finance; for them it is the only money page.
  "/finance/expenses": (user) => can.recordExpenses(user) && !can.viewAllExpenses(user),
};

/**
 * Who a page lets in, for pages the menu does not build itself from. Each page
 * calls its own rule here (`pageAdmits`), and every link to it elsewhere in
 * the app asks `canFollow` first, so a link is shown exactly to the people the
 * page will open for. Before this, each checklist, hub and help page kept its
 * own idea of who could go where, and about thirty links sent people back to
 * the dashboard (link audit, 2026-12-08). tests/e2e/every-link-opens.spec.ts
 * fails on any link that does that again.
 *
 * Kept apart from PAGE_GUARDS on purpose: the sidebar adds a link for every
 * PAGE_GUARDS entry, and these pages are not all sidebar items.
 *
 * Two facts cannot be worked out here, because this file also runs in the
 * browser: whether someone is the platform operator, and whether this
 * deployment lets an organisation admin run the operations tools. A server
 * caller that links to those pages passes them in.
 */
export type LinkUser = AccessUser & { platformAdmin?: boolean; opsTools?: boolean };

export const PAGE_RULES: Record<string, (user: LinkUser) => boolean> = {
  "/reports": (user) => can.viewAccountsSummary(user),
  "/ai-insights": (user) => can.viewAccountsSummary(user),
  "/service": (user) => ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "FRONT_DESK"].includes(user.role),
  "/complaints": (user) => ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS"].includes(user.role),
  "/field": (user) => can.manageFieldVisits(user) || can.recordFieldSignoffs(user),
  // An outside technician's own fees; staff see payouts in Payables.
  "/technicians/payouts": (user) => user.role === "TECHNICIAN_EXTERNAL",
  "/jobs/new": (user) => can.createJob(user),
  "/pos/till": (user) => can.openPosSession(user),
  "/documents/job-cards": (user) => can.generateJobCards(user),
  "/inventory": (user) => ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "TECHNICIAN_INTERNAL"].includes(user.role),
  "/inventory/suppliers": (user) => can.manageBuying(user),
  "/inventory/purchase-orders": (user) => can.manageBuying(user),
  "/inventory/goods-received": (user) => can.manageBuying(user),
  "/inventory/supplier-bills": (user) => can.manageBuying(user),
  "/inventory/supplier-credits": (user) => can.manageBuying(user),
  // Supplier costs: the people who buy and quote, never outside technicians.
  "/inventory/prices": (user) => can.manageBuying(user),
  "/inventory/purchase-orders/new": (user) => can.manageBuying(user),
  "/finance": canAccessFinanceHub,
  "/finance/expenses": (user) => can.recordExpenses(user),
  "/finance/salaries": canAccessSalaries,
  "/finance/setup": (user) => canAccessAccountantFinance(user),
  "/finance/accounts": (user) => canAccessAccountantFinance(user),
  "/finance/tax-rates": (user) => ["ADMIN", "MANAGER"].includes(user.role) && canAccessFinanceHub(user),
  "/settings/billing": (user) => can.viewBilling(user),
  "/settings/branding": (user) => can.manageUsers(user),
  "/settings/users": (user) => user.role === "ADMIN",
  "/settings/stages": (user) => user.role === "ADMIN",
  "/settings/price-list": (user) => user.role === "ADMIN",
  // The switches there are for alerts the front desk's role is not sent.
  "/settings/notifications": (user) => can.viewNotifications(user) && user.role !== "FRONT_DESK",
  "/settings/notifications/whatsapp": (user) => user.role === "ADMIN",
  "/settings/backups": (user) => user.role === "ADMIN" && Boolean(user.platformAdmin),
  "/settings/data-heal": (user) => user.role === "ADMIN" && Boolean(user.opsTools),
};

/** A page's own rule. Throws for a page that has none, so a typo cannot open a page. */
export function pageAdmits(href: keyof typeof PAGE_RULES, user: LinkUser): boolean {
  const rule = PAGE_RULES[href];
  if (!rule) throw new Error(`No page rule for ${href}`);
  return rule(user);
}

/**
 * Whether a link should be shown to this person: false when the page it
 * points at would turn them away. Addresses with no rule here are left to the
 * page (true); PAGE_GUARDS pages are judged by lib/nav/page-access.
 */
export function canFollow(href: string, user: LinkUser): boolean {
  const path = href.split(/[?#]/)[0];
  const rule = PAGE_RULES[path];
  return rule ? rule(user) : true;
}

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

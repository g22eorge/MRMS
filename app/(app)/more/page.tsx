/**
 * /more: the mobile navigation hub (the bottom bar's last tab).
 *
 * It used to list every page the user could open, 44 rows for an admin. It
 * now leads with the user's account, a search over every allowed page and
 * eight shortcuts; every page is still there, one closed group per section
 * that opens on a tap. Which pages a user sees is decided here,
 * with the same checks as before, so /more never links somewhere that
 * bounces straight back to /dashboard.
 */
export const dynamic = "force-dynamic";

import { canFollow } from "@/lib/nav/page-guards";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { checkCanRunOpsTools, checkIsPlatformAdmin } from "@/lib/platform-admin";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { canAccessFinanceHub } from "@/lib/finance/routes";
import { requireOrgSession } from "@/lib/org-context";
import { tradeHidesRoute } from "@/lib/trades/modules";
import { getOrgModules } from "@/lib/module-access";
import { routeLabel } from "@/lib/nav/registry";

import { MoreMenu, type MoreItem } from "./MoreMenu";

const APP_VERSION = "2.6.0";

/** Shortcut tiles, in order of preference; the first eight the user may open. */
const SHORTCUTS = [
  "/clients",
  "/intake",
  "/pos",
  "/documents/quotations",
  "/documents/receipts",
  "/finance/expenses",
  "/inventory",
  "/sales",
  "/technicians",
  "/documents/invoices",
];

function roleName(role: string) {
  const words = role.toLowerCase().split("_");
  return words.map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}

export default async function MorePage() {
  const { user, orgId, org } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);
  const perm = { role: user.role, permissions: user.permissions ?? [] };
  const mods = await getOrgModules(orgId);
  const ok = (key: string) => !key || mods.has(key as never);
  const role = (...roles: string[]) => roles.includes(user.role);

  // Finance + collections visibility mirrors the page guards.
  // The finance layout turns away roles outside the finance hub, so offering
  // them these links only leads back to the dashboard.
  const canFinance = can.viewFinancials(perm) && canAccessFinanceHub(user) && ok("INVOICING");
  const canAccountantFinance = canFinance && role("ADMIN", "MANAGER", "FINANCE");
  const canCollect = canOpenPage("/payout-followups", perm) && ok("JOBS");
  const canDocs = can.viewFinancials(perm) && ok("INVOICING");

  const all: (Omit<MoreItem, "label"> & { label?: string; show: boolean })[] = [
    // Work
    { href: "/service", section: "Work", description: "Jobs, intake, field and complaints", show: role("ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "FRONT_DESK") },
    { href: "/intake", section: "Work", description: sw.staged ? `Book in new jobs and ${sw.items}` : "Book in devices and new repairs", show: canOpenPage("/intake", perm) && ok("JOBS") },
    { href: "/clients", section: "Work", description: "Client directory and history", show: can.viewClientInfo(perm) },
    { href: "/technicians", section: "Work", description: "Job board and performance", show: user.role !== "TECHNICIAN_EXTERNAL" && ok("JOBS") },
    { href: "/warranty", section: "Work", description: "Claims and approvals", show: can.approveWork(perm) && ok("JOBS") && !tradeHidesRoute("/warranty", org.tradeKey) },
    { href: "/complaints", section: "Work", description: "Track and resolve client issues", show: ok("COMPLAINTS") && role("ADMIN", "MANAGER", "TECH_MANAGER", "OPS") },
    { href: "/field", section: "Work", description: "Field visits and sign-offs", show: can.manageFieldVisits(perm) && ok("FIELD") },
    // Stock and sales
    { href: "/inventory", section: "Stock and sales", description: "Parts, stock levels and reorders", show: role("ADMIN", "OPS", "TECHNICIAN_INTERNAL", "MANAGER") && ok("INVENTORY") },
    { href: "/inventory/suppliers", section: "Stock and sales", description: "Supplier directory and bills", show: role("ADMIN", "OPS", "MANAGER") && ok("PURCHASE_ORDERS") },
    { href: "/pos", section: "Stock and sales", description: "Walk-in sales and checkout", show: role("ADMIN", "OPS", "FRONT_DESK", "MANAGER") && ok("POS") },
    { href: "/sales", section: "Stock and sales", description: "Leads, pipeline and campaigns", keywords: "crm leads", show: can.createLeads(perm) && ok("SALES") },
    { href: "/targets", section: "Stock and sales", description: "Team and personal targets", show: (can.setTargets(perm) || can.viewTeamTargets(perm)) && ok("TARGETS") },
    // Documents
    { href: "/documents", section: "Documents", description: "Quotes, invoices and receipts", show: canDocs },
    { href: "/documents/job-cards", section: "Documents", show: canDocs },
    { href: "/documents/quotations", section: "Documents", keywords: "quote", show: canDocs },
    { href: "/documents/invoices", section: "Documents", keywords: "bill", show: canDocs },
    { href: "/documents/delivery-notes", section: "Documents", show: canDocs },
    { href: "/documents/receipts", section: "Documents", keywords: "payment", show: canDocs },
    { href: "/documents/credit-notes", section: "Documents", show: canDocs },
    { href: "/documents/refunds", section: "Documents", show: canDocs },
    { href: "/documents/templates", section: "Documents", label: "Document templates", show: canDocs && role("ADMIN", "MANAGER", "OPS") },
    // Finance
    { href: "/finance", section: "Finance", description: "Money in, money out, accounts", show: canFinance },
    { href: "/payout-followups", section: "Finance", description: "Collect client payments", show: canCollect },
    { href: "/payables", section: "Finance", description: "Supplier bills and tech payouts", show: canCollect },
    { href: "/finance/expenses", section: "Finance", keywords: "spend cost", show: can.recordExpenses(perm) && ok("INVOICING") },
    { href: "/finance/salaries", section: "Finance", keywords: "pay payslip wages advance paye nssf", show: canFinance && can.viewSalaries(perm) },
    { href: "/finance/bank", section: "Finance", keywords: "cash accounts balance", show: canFinance },
    { href: "/finance/reports", section: "Finance", keywords: "profit loss balance sheet vat", show: canFinance },
    { href: "/finance/recurring", section: "Finance", show: canFinance },
    { href: "/finance/recurring-expenses", section: "Finance", show: canFinance },
    { href: "/finance/tax-rates", section: "Finance", keywords: "vat", show: canFinance && role("ADMIN", "MANAGER") },
    { href: "/finance/accounts", section: "Finance", keywords: "ledger", show: canAccountantFinance },
    { href: "/finance/journal", section: "Finance", show: canAccountantFinance },
    // Business
    { href: "/reports", section: "Business", description: "Analytics, KPIs and performance", show: can.viewAccountsSummary(perm) && ok("REPORTS") },
    { href: "/ai-insights", section: "Business", description: "Ask questions about the business", show: can.viewAccountsSummary(perm) },
    { href: "/settings", section: "Business", description: role("ADMIN", "MANAGER") ? "Users, branding, notifications, billing" : role("FRONT_DESK") ? "Your profile" : "Your profile and notifications", show: true },
    { href: "/settings/users", section: "Business", keywords: "staff team roles", show: role("ADMIN", "MANAGER") && can.manageUsers(perm) },
    { href: "/settings/branches", section: "Business", show: role("ADMIN", "MANAGER") },
    { href: "/settings/currencies", section: "Business", keywords: "exchange rate money dollar", show: role("ADMIN") },
    { href: "/settings/backups", section: "Business", show: role("ADMIN") },
    { href: "/settings/data-heal", section: "Business", keywords: "diagnostics repair", show: role("ADMIN") },
    // You
    { href: "/settings/notifications", section: "You", keywords: "alerts", show: true },
    { href: "/settings/profile", section: "You", keywords: "password account", show: true },
    { href: "/help", section: "You", description: "How-to guides and installing the app", keywords: "guide how to install iphone android", show: true },
  ];

  // Each link also passes its page's own rule, so nothing here sends someone
  // back to the dashboard (lib/nav/page-guards, link audit 2026-12-08).
  const viewer = { ...perm, platformAdmin: checkIsPlatformAdmin(user.email ?? ""), opsTools: await checkCanRunOpsTools(user) };
  const items: MoreItem[] = all
    .filter((i) => i.show && canFollow(i.href, viewer))
    // A trade's workers by its own word ("Mechanics"), not "Technicians".
    .map(({ show: _show, ...i }) => ({ ...i, label: i.label ?? (i.href === "/technicians" && sw.staged ? sw.Workers : routeLabel(i.href)) }));
  const allowed = new Set(items.map((i) => i.href));

  return (
    <MoreMenu
      account={{ name: user.name ?? user.email, role: roleName(user.role), org: org.name }}
      items={items}
      shortcuts={SHORTCUTS.filter((h) => allowed.has(h)).slice(0, 8)}
      version={APP_VERSION}
    />
  );
}

import { Role } from "@prisma/client";

import { DOCUMENTS_NAV, DOCUMENTS_ROUTES } from "@/lib/documents/routes";
import { PAGE_GUARDS } from "@/lib/nav/page-guards";
import { can } from "@/lib/permissions";
import { hrefModuleAllowed } from "@/lib/nav/href-module";
import { routeLabel } from "@/lib/nav/registry";
import { PLATFORM_ROUTES } from "@/lib/platform/routes";

// ── nav groups (source taxonomy) ───────────────────────────────────────────────
// The eight fine-grained groups still describe each item's home. For a calmer
// sidebar they are folded into a handful of collapsible super-groups below, with
// the daily-driver items pinned above the groups entirely.

export type NavGroup =
  | "overview"
  | "service"
  | "stock"
  | "customers"
  | "documents"
  | "communications"
  | "finance"
  | "analytics"
  | "personal"
  | "platform";

export type SuperGroup = "service" | "sales" | "documents" | "finance" | "analytics" | "inventory" | "workspace" | "platform";

export type NavItem = {
  href: string;
  label: string;
  group: NavGroup;
  roles: "all" | readonly Role[];
};

/** Everyday documents listed under the Documents hub, in workflow order. */
export const DOCUMENT_SHORTCUTS: readonly string[] = [
  DOCUMENTS_ROUTES.jobCards,
  DOCUMENTS_ROUTES.quotations,
  DOCUMENTS_ROUTES.invoices,
  DOCUMENTS_ROUTES.receipts,
];

export const NAV: readonly NavItem[] = [
  // Overview
  { href: "/dashboard", label: routeLabel("/dashboard"), group: "overview", roles: "all" },

  // Service — daily items + hub for management
  { href: "/jobs", label: routeLabel("/jobs"), group: "service", roles: "all" },
  { href: "/intake", label: routeLabel("/intake"), group: "service", roles: ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "FRONT_DESK", "TECHNICIAN_INTERNAL", "SALES_MANAGER"] },
  { href: "/service", label: routeLabel("/service"), group: "service", roles: ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "FRONT_DESK"] },
  { href: "/warranty", label: routeLabel("/warranty"), group: "service", roles: ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS"] },

  // Inventory & Supply — one entry, not seven.
  //
  // The sidebar used to carry purchase orders, goods received, supplier bills,
  // stock counts and suppliers alongside the hub, which is the same page having
  // two routes to it a few centimetres apart. Inventory is now arranged like
  // Documents: the section is here, and every destination inside it is a tab on
  // the hub, reachable from any of its sibling pages. See lib/inventory/routes.
  { href: "/inventory", label: routeLabel("/inventory"), group: "stock", roles: ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "TECHNICIAN_INTERNAL"] },

  // Customers
  { href: "/clients", label: routeLabel("/clients"), group: "customers", roles: ["ADMIN", "MANAGER", "OPS", "FRONT_DESK", "SALES", "SALES_MANAGER", "SALES_CORPORATE", "SALES_RETAIL", "FINANCE"] },
  { href: "/sales", label: routeLabel("/sales"), group: "customers", roles: ["ADMIN", "MANAGER", "OPS", "SALES", "SALES_MANAGER", "SALES_CORPORATE", "SALES_RETAIL", "TECH_MANAGER"] },
  { href: "/sales/campaigns", label: routeLabel("/sales/campaigns"), group: "customers", roles: ["ADMIN", "MANAGER", "OPS", "SALES_MANAGER"] },
  { href: "/pos", label: routeLabel("/pos"), group: "customers", roles: ["ADMIN", "MANAGER", "OPS", "FRONT_DESK", "SALES", "SALES_MANAGER", "SALES_RETAIL", "SALES_POS"] },

  // Documents — the hub, then the four documents staff open every day. The
  // other tabs (delivery notes, credit notes, refunds, templates) stay on the
  // hub only. Each shortcut takes its roles from the hub tab it duplicates, so
  // the sidebar can never offer a document the hub would not.
  { href: "/documents", label: routeLabel("/documents"), group: "documents", roles: ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "FRONT_DESK", "SALES", "SALES_MANAGER", "SALES_CORPORATE", "SALES_RETAIL", "FINANCE", "TECHNICIAN_INTERNAL"] },
  ...DOCUMENT_SHORTCUTS.map((href) => ({
    href,
    label: routeLabel(href),
    group: "documents" as const,
    roles: (DOCUMENTS_NAV.find((tab) => tab.href === href)?.roles ?? []) as readonly Role[],
  })),

  // Communications is absorbed into Settings → Communications (no sidebar row).

  // Finance
  { href: "/finance", label: routeLabel("/finance"), group: "finance", roles: ["ADMIN", "MANAGER", "OPS", "FINANCE"] },
  // AR/AP worklist (collect client payments, pay techs, track supplier bills).
  // Guarded by reviewExternalBills|ADMIN on the page — ADMIN static here, the rest via ensureItem below.
  { href: "/payout-followups", label: routeLabel("/payout-followups"), group: "finance", roles: ["ADMIN"] },
  { href: "/payables", label: routeLabel("/payables"), group: "finance", roles: ["ADMIN"] },
  // Only for someone who enters expenses and sees just their own (PAGE_GUARDS).
  { href: "/finance/expenses", label: routeLabel("/finance/expenses"), group: "finance", roles: [] },
  { href: "/technicians/payouts", label: routeLabel("/technicians/payouts"), group: "finance", roles: ["TECHNICIAN_EXTERNAL"] },

  // Insights — analytics/targets, previously reachable only from dashboards or (mobile) /more.
  { href: "/reports", label: routeLabel("/reports"), group: "analytics", roles: ["ADMIN", "MANAGER", "OPS", "FINANCE", "SALES_MANAGER"] },
  { href: "/ai-insights", label: routeLabel("/ai-insights"), group: "analytics", roles: ["ADMIN", "MANAGER", "OPS", "FINANCE", "SALES_MANAGER"] },
  { href: "/targets", label: routeLabel("/targets"), group: "analytics", roles: ["ADMIN", "MANAGER", "SALES_MANAGER", "TECH_MANAGER", "FINANCE"] },

  // Account
  { href: "/settings", label: routeLabel("/settings"), group: "personal", roles: "all" },
];

// ── super-group folding ─────────────────────────────────────────────────────────

const SUPER_GROUP: Record<NavGroup, SuperGroup> = {
  overview: "service", // dashboard is pinned, so this mapping only matters if it ever leaves the pinned set
  service: "service",
  customers: "sales",
  documents: "documents", // its own section — job cards/quotations are service/sales work, not just billing
  finance: "finance",
  analytics: "analytics",
  stock: "inventory",
  communications: "workspace",
  personal: "workspace",
  platform: "platform",
};

export const SUPER_GROUP_LABEL: Record<SuperGroup, string> = {
  service: "Service",
  sales: "Sales",
  documents: "Documents",
  finance: "Finance",
  analytics: "Insights",
  inventory: "Inventory",
  workspace: "Workspace",
  platform: "Platform",
};

export const SUPER_GROUP_ORDER: readonly SuperGroup[] = ["service", "sales", "documents", "finance", "analytics", "inventory", "workspace"] as const;

/** Daily-driver destinations, pinned above the groups in this priority order. */
export const PINNED_HREFS: readonly string[] = ["/dashboard", "/jobs", "/clients", "/pos"] as const;

// ── role ordering ────────────────────────────────────────────────────────────────
// Ranking reference for the visible NAV items above — every entry here must be
// a NAV href. Hub leaves (/field, /technicians, /complaints, finance and
// inventory leaves) are deliberately absent: they live in their hub tab bars,
// not the sidebar. The four document shortcuts are unranked and so keep their
// NAV order after the hub (see the hub-only tests in sidebar-model.test.ts).

const roleOrder: Partial<Record<Role, readonly string[]>> = {
  ADMIN: [
    "/dashboard",
    "/jobs", "/intake", "/warranty",
    "/inventory",
    "/clients", "/sales", "/sales/campaigns", "/pos",
    "/targets", "/reports", "/ai-insights", "/payout-followups", "/payables",
    "/settings",
  ],
  MANAGER: [
    "/dashboard",
    "/jobs", "/intake", "/warranty",
    "/inventory",
    "/clients", "/sales", "/sales/campaigns", "/pos",
    "/targets", "/reports", "/ai-insights", "/payout-followups", "/payables",
    "/settings",
  ],
  TECH_MANAGER: [
    "/dashboard",
    "/jobs", "/intake", "/warranty",
    "/inventory",
    "/targets", "/payout-followups", "/payables",
    "/settings",
  ],
  OPS: [
    "/dashboard",
    "/jobs", "/intake", "/warranty",
    "/inventory",
    "/clients", "/sales", "/sales/campaigns", "/pos",
    "/targets", "/reports", "/ai-insights", "/payout-followups", "/payables",
    "/settings",
  ],
  FINANCE: [
    "/dashboard",
    "/clients",
    "/targets", "/reports", "/ai-insights", "/payout-followups", "/payables",
    "/settings",
  ],
  SALES: [
    "/dashboard",
    "/clients", "/sales", "/pos",
    "/settings",
  ],
  FRONT_DESK: [
    "/dashboard",
    "/jobs", "/intake",
    "/clients", "/pos",
    "/settings",
  ],
  TECHNICIAN_INTERNAL: [
    "/dashboard",
    "/jobs", "/intake",
    "/inventory",
    "/settings",
  ],
  TECHNICIAN_EXTERNAL: [
    "/dashboard",
    "/jobs",
    "/technicians/payouts",
    "/settings",
  ],
  INTAKE: ["/dashboard", "/jobs", "/intake", "/clients", "/settings"],
  SALES_MANAGER: ["/dashboard", "/jobs", "/intake", "/clients", "/sales", "/sales/campaigns", "/pos", "/targets", "/reports", "/ai-insights", "/payout-followups", "/payables", "/settings"],
  SALES_CORPORATE: ["/dashboard", "/jobs", "/clients", "/sales", "/settings"],
  SALES_RETAIL: ["/dashboard", "/jobs", "/clients", "/sales", "/pos", "/settings"],
  SALES_POS: ["/dashboard", "/pos", "/settings"],
  TECH_FIELD: ["/dashboard", "/jobs", "/settings"],
};

// ── helpers ───────────────────────────────────────────────────────────────────────

export function isVisible(role: Role, rule: "all" | readonly Role[]) {
  return rule === "all" ? true : (rule as readonly Role[]).includes(role);
}

export function isActive(pathname: string, href: string) {
  return pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
}

export function activeHrefForPath(pathname: string, hrefs: readonly string[]) {
  let best: string | null = null;
  for (const href of hrefs) {
    if (!isActive(pathname, href)) continue;
    if (!best || href.length > best.length) best = href;
  }
  return best;
}

type PermissionUser = Parameters<typeof can.viewClientInfo>[0];

/** Menu pages that are nothing but the business's money. */
const MONEY_PAGES: ReadonlySet<string> = new Set(["/finance", "/payables", "/payout-followups", "/reports", "/ai-insights", "/targets"]);

export function orderedNavForRole(role: Role, permissions: string[], enabledModules?: Set<string>): NavItem[] {
  const moduleAllowed = (href: string) => hrefModuleAllowed(href, enabledModules);

  const permissionUser = { role, permissions } as PermissionUser;
  // Hidden financials (ADR-016) close these whatever the role lists.
  const totalsHidden = !can.viewTotals(permissionUser);
  const visible = NAV.filter(
    (item) => isVisible(role, item.roles) && moduleAllowed(item.href) && !(totalsHidden && MONEY_PAGES.has(item.href)),
  );

  function ensureItem(href: string) {
    if (!moduleAllowed(href)) return;
    if (!visible.some((i) => i.href === href)) {
      const found = NAV.find((i) => i.href === href);
      if (found) visible.push(found);
    }
  }
  if (can.viewClientInfo(permissionUser)) {
    ensureItem("/intake");
    ensureItem("/clients");
  }
  if (can.viewAccountsSummary(permissionUser)) {
    ensureItem("/reports");
    ensureItem("/ai-insights");
  }
  if (can.setTargets(permissionUser) || can.viewTeamTargets(permissionUser)) ensureItem("/targets");
  if (can.viewFinancials(permissionUser)) ensureItem("/documents");
  // Whoever a page's own rule admits is shown its link (lib/nav/page-guards).
  for (const [href, admits] of Object.entries(PAGE_GUARDS)) {
    if (admits(permissionUser)) ensureItem(href);
  }
  if (can.generateJobCards(permissionUser)) ensureItem("/documents");

  const ordered = roleOrder[role] ?? visible.map((item) => item.href);
  const ranking = new Map(ordered.map((href, index) => [href, index]));
  return [...visible].sort((a, b) => (ranking.get(a.href) ?? 99) - (ranking.get(b.href) ?? 99));
}

export type SidebarSection = {
  group: SuperGroup;
  label: string;
  items: NavItem[];
};

export type SidebarModel = {
  /** Daily-driver items shown flat above the collapsible groups. */
  pinned: NavItem[];
  /** Collapsible super-groups, in display order, non-empty only. */
  sections: SidebarSection[];
};

/**
 * Build the calm sidebar layout for a role: a small pinned set of daily items
 * followed by a few collapsible super-groups. Role/permission/module visibility
 * is delegated to {@link orderedNavForRole} so behavior matches the old sidebar.
 */
export function buildSidebarModel(role: Role, permissions: string[], enabledModules?: Set<string>): SidebarModel {
  const ordered = orderedNavForRole(role, permissions, enabledModules);
  const orderedByHref = new Map(ordered.map((item) => [item.href, item]));

  // Pinned items in PINNED_HREFS priority order, only those visible for this role.
  const pinned: NavItem[] = [];
  const pinnedSet = new Set<string>();
  for (const href of PINNED_HREFS) {
    const item = orderedByHref.get(href);
    if (item) {
      pinned.push(item);
      pinnedSet.add(href);
    }
  }

  // Remaining items grouped into super-groups, preserving ordered() order.
  const bucket = new Map<SuperGroup, NavItem[]>();
  for (const item of ordered) {
    if (pinnedSet.has(item.href)) continue;
    const sg = SUPER_GROUP[item.group];
    const list = bucket.get(sg) ?? [];
    list.push(item);
    bucket.set(sg, list);
  }

  const sections: SidebarSection[] = SUPER_GROUP_ORDER
    .map((group) => ({ group, label: SUPER_GROUP_LABEL[group], items: bucket.get(group) ?? [] }))
    .filter((section) => section.items.length > 0);

  return { pinned, sections };
}

/**
 * The platform console, for the people who run Duukar. Kept out of NAV, which
 * is decided by role: an organisation's own ADMIN must never be offered these.
 */
export const PLATFORM_SECTION: SidebarSection = {
  group: "platform",
  label: SUPER_GROUP_LABEL.platform,
  items: [
    PLATFORM_ROUTES.home,
    PLATFORM_ROUTES.payments,
    PLATFORM_ROUTES.announcements,
    PLATFORM_ROUTES.audit,
    PLATFORM_ROUTES.messages,
    PLATFORM_ROUTES.errors,
    PLATFORM_ROUTES.settings,
  ].map((href) => ({ href, label: routeLabel(href), group: "platform" as const, roles: [Role.ADMIN] })),
};

/** Which super-group (if any) owns the currently active path. */
export function activeSuperGroup(model: SidebarModel, activeHref: string | null): SuperGroup | null {
  if (!activeHref) return null;
  for (const section of model.sections) {
    if (section.items.some((item) => item.href === activeHref)) return section.group;
  }
  return null;
}

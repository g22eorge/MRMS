"use client";

import { tradeNavLabel } from "@/lib/trades/words";
import { tradeLook } from "@/lib/trades/look";
import { TradeIcon } from "@/components/trades/TradeIcon";
import { tradeHidesRoute } from "@/lib/trades/modules";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { canAccessAccountantFinance, canAccessFinanceHub } from "@/lib/finance/routes";
import { hrefModuleAllowed } from "@/lib/nav/href-module";
import { routeShortLabel as sl } from "@/lib/nav/registry";
import type { Role } from "@prisma/client";
import { translate } from "@/lib/i18n";

type NavItem = {
  href: string;
  label: string;
  icon: React.ReactNode;
};

type NavGroup = {
  title: string;
  items: NavItem[];
};

/* ────────────────────────────── icons ──────────────────────────────────── */

function Icon({ d, size = 22, children }: { d: string | string[]; size?: number; children?: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {(Array.isArray(d) ? d : d ? [d] : []).map((path, i) => <path key={i} d={path} />)}
      {children}
    </svg>
  );
}

const homeIcon      = <Icon d={["m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z","M9 22V12h6v10"]} />;
const intakeIcon    = <Icon d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />;
const jobsIcon      = <Icon d={["M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2","M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2","M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2","M9 14l2 2 4-4"]} />;
const boardIcon     = <Icon d={["M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2","M23 21v-2a4 4 0 0 0-3-3.87","M16 3.13a4 4 0 0 1 0 7.75"]}><circle cx="9" cy="7" r="4" /></Icon>;
const moreIcon      = <Icon d="" size={22}><circle cx="5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.2" fill="currentColor" stroke="none"/></Icon>;
const clientsIcon   = <Icon d={["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2","M22 21v-2a4 4 0 0 0-3-3.87","M16 3.13a4 4 0 0 1 0 7.75"]}><circle cx="9" cy="7" r="4" /></Icon>;
const reportsIcon   = <Icon d={["M3 3v18h18","m19 9-5 5-4-4-3 3"]} />;
const inventoryIcon = <Icon d={["M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z","M3.27 6.96 12 12.01l8.73-5.05","M12 22.08V12"]} />;
const posIcon         = <Icon d={["M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z","M3 6h18","M16 10a4 4 0 0 1-8 0"]} />;
const payoutsIcon     = <Icon d={["M12 2v20","M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"]} />;
const jobCardIcon     = <Icon d={["M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2","M9 5a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2","M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2","M9 14l2 2 4-4"]} />;
const quoteIcon       = <Icon d={["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z","M14 2v6h6","M10 13h4","M8 17h8","M8 9h2"]} />;
const invoiceIcon     = <Icon d={["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z","M14 2v6h6","M16 13H8","M16 17H8","M10 9H8"]}  />;
const receiptIcon     = <Icon d={["M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z","M9 12h6","M9 16h6","M9 8h2"]} />;
const deliveryIcon    = <Icon d={["M1 3h15v13H1z","M16 8h4l3 3v5h-7V8z","M5.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z","M18.5 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z"]} />;
const creditNoteIcon  = <Icon d={["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z","M14 2v6h6","M9 15l2-2 2 2","M13 13l-2 2-2-2","M12 11v4"]} />;
const refundIcon      = <Icon d={["M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8","M3 3v5h5","M12 7v5l4 2"]} />;
const expensesIcon    = <Icon d={["M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-8 2a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z"]} />;
const fieldIcon       = <Icon d={["M12 22s-8-4.5-8-11.8A8 8 0 0 1 12 2a8 8 0 0 1 8 8.2c0 7.3-8 11.8-8 11.8z"]}><circle cx="12" cy="10" r="3" /></Icon>;
const complaintsIcon  = <Icon d={["M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z","M12 9v4","M12 17h.01"]} />;
const salesIcon       = <Icon d={["M22 12h-4l-3 9L9 3l-3 9H2"]} />;
const aiIcon          = <Icon d={["M12 2a2 2 0 0 1 2 2c0 .74-.4 1.39-1 1.73V7h1a7 7 0 0 1 7 7h1a1 1 0 0 1 0 2h-1v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1H1a1 1 0 0 1 0-2h1a7 7 0 0 1 7-7h1V5.73c-.6-.34-1-.99-1-1.73a2 2 0 0 1 2-2z","M7.5 13.5c.83 0 1.5-.67 1.5-1.5S8.33 10.5 7.5 10.5 6 11.17 6 12s.67 1.5 1.5 1.5z","M16.5 13.5c.83 0 1.5-.67 1.5-1.5s-.67-1.5-1.5-1.5S15 11.17 15 12s.67 1.5 1.5 1.5z"]} />;
const targetsIcon     = <Icon d="" size={22}><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/></Icon>;
const recurringIcon   = <Icon d={["M17 1l4 4-4 4","M3 11V9a4 4 0 0 1 4-4h14","M7 23l-4-4 4-4","M21 13v2a4 4 0 0 1-4 4H3"]} />;
const taxIcon         = <Icon d={["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z","M14 2v6h6","M9 13l6 0","M9 9h1","M9 17h1","M14 9h1","M14 17h1"]} />;

/* ─────────────────────────── named items ──────────────────────────────── */
// Labels come from the canonical route registry (lib/nav/registry.ts) —
// only icons are defined locally.
const ITEMS = {
  dashboard:      { href: "/dashboard",                 label: sl("/dashboard"),                icon: homeIcon      },
  jobs:           { href: "/jobs",                      label: sl("/jobs"),                     icon: jobsIcon      },
  board:          { href: "/technicians",               label: sl("/technicians"),              icon: boardIcon     },
  intake:         { href: "/intake",                    label: sl("/intake"),                   icon: intakeIcon    },
  clients:        { href: "/clients",                   label: sl("/clients"),                  icon: clientsIcon   },
  reports:        { href: "/reports",                   label: sl("/reports"),                  icon: reportsIcon   },
  aiInsights:     { href: "/ai-insights",               label: sl("/ai-insights"),              icon: aiIcon        },
  pos:            { href: "/pos",                       label: sl("/pos"),                      icon: posIcon       },
  inventory:      { href: "/inventory",                 label: sl("/inventory"),                icon: inventoryIcon },
  payoutFollowups:{ href: "/payout-followups",          label: sl("/payout-followups"),         icon: payoutsIcon   },
  payouts:        { href: "/technicians/payouts",       label: sl("/technicians/payouts"),      icon: payoutsIcon   },
  jobCards:       { href: "/documents/job-cards",       label: sl("/documents/job-cards"),      icon: jobCardIcon   },
  quotations:     { href: "/documents/quotations",      label: sl("/documents/quotations"),     icon: quoteIcon     },
  invoiceDocs:    { href: "/documents/invoices",        label: sl("/documents/invoices"),       icon: invoiceIcon   },
  receipts:       { href: "/documents/receipts",        label: sl("/documents/receipts"),       icon: receiptIcon   },
  deliveryNotes:  { href: "/documents/delivery-notes",  label: sl("/documents/delivery-notes"), icon: deliveryIcon  },
  creditNotes:    { href: "/documents/credit-notes",    label: sl("/documents/credit-notes"),   icon: creditNoteIcon},
  refunds:        { href: "/documents/refunds",         label: sl("/documents/refunds"),        icon: refundIcon    },
  expenses:       { href: "/finance/expenses",          label: sl("/finance/expenses"),         icon: expensesIcon  },
  taxRates:       { href: "/finance/tax-rates",         label: sl("/finance/tax-rates"),        icon: taxIcon       },
  recurring:      { href: "/finance/recurring",         label: sl("/finance/recurring"),        icon: recurringIcon },
  sales:          { href: "/sales",                     label: sl("/sales"),                    icon: salesIcon     },
  field:          { href: "/field",                     label: sl("/field"),                    icon: fieldIcon     },
  complaints:     { href: "/complaints",                label: sl("/complaints"),               icon: complaintsIcon},
  targets:        { href: "/targets",                   label: sl("/targets"),                  icon: targetsIcon   },
  // More-only destinations — never in the primary bar, but part of the More
  // groups below so the More tab highlights while on these pages.
  warranty:       { href: "/warranty",                  label: sl("/warranty"),                 icon: complaintsIcon},
  service:        { href: "/service",                   label: sl("/service"),                  icon: homeIcon      },
  financeHome:    { href: "/finance",                   label: sl("/finance"),                  icon: payoutsIcon   },
  bank:           { href: "/finance/bank",              label: sl("/finance/bank"),             icon: payoutsIcon   },
  finReports:     { href: "/finance/reports",           label: sl("/finance/reports"),          icon: reportsIcon   },
  accounts:       { href: "/finance/accounts",          label: sl("/finance/accounts"),         icon: reportsIcon   },
  journal:        { href: "/finance/journal",           label: sl("/finance/journal"),          icon: reportsIcon   },
  docTemplates:   { href: "/documents/templates",      label: sl("/documents/templates"),      icon: quoteIcon     },
  recurringExpenses: { href: "/finance/recurring-expenses", label: sl("/finance/recurring-expenses"), icon: recurringIcon },
  payables:       { href: "/payables",                  label: sl("/payables"),                 icon: payoutsIcon   },
} satisfies Record<string, NavItem>;

/** Hrefs shown in the primary bottom bar for a role — exported so the Header
 *  back-button logic stays in sync instead of keeping its own list. */
export function getPrimaryHrefs(role: Role, permissions: string[], mods?: Set<string>): Set<string> {
  return new Set(getPrimaryItems(role, permissions, mods).map((i) => i.href));
}

/* ─────────────────── role-based nav config ─────────────────────────── */
function getPrimaryItems(role: Role, permissions: string[], mods?: Set<string>): NavItem[] {
  const perm = { role, permissions };
  const ok   = (href: string) => hrefModuleAllowed(href, mods);
  if (role === "TECHNICIAN_EXTERNAL" || !can.viewIntake(perm)) {
    return [ITEMS.dashboard, ITEMS.jobs, ITEMS.board].filter((i) => ok(i.href));
  }
  // A business that takes no jobs (a shop) has its till where jobs would be.
  const work = !ok(ITEMS.jobs.href) && canOpenPage(ITEMS.pos.href, perm) ? ITEMS.pos : ITEMS.jobs;
  // ADMIN / OPS / MANAGER get a 4-tab premium bar: Home | Jobs | Invoices | Reports
  if (["ADMIN", "OPS", "MANAGER"].includes(role)) {
    return [ITEMS.dashboard, work, ITEMS.invoiceDocs, ...(can.viewAccountsSummary(perm) ? [ITEMS.reports] : [])].filter((i) => ok(i.href));
  }
  return [ITEMS.dashboard, ITEMS.intake, work].filter((i) => ok(i.href));
}

function getMoreGroups(role: Role, permissions: string[], mods?: Set<string>): NavGroup[] {
  const perm = { role, permissions };
  const modOk = (href: string) => hrefModuleAllowed(href, mods);

  // Anything already in the PRIMARY bar for this role must not repeat in More.
  const primaryHrefs = new Set(getPrimaryItems(role, permissions, mods).map((i) => i.href));

  const allow = (href: string): boolean => {
    if (!modOk(href)) return false;
    if (primaryHrefs.has(href)) return false;
    switch (href) {
      case ITEMS.clients.href:        return can.viewClientInfo(perm);
      case ITEMS.reports.href:        return can.viewAccountsSummary(perm);
      case ITEMS.aiInsights.href:     return can.viewAccountsSummary(perm);
      case ITEMS.pos.href:            return ["ADMIN","OPS","FRONT_DESK","MANAGER"].includes(role);
      case ITEMS.invoiceDocs.href:
      case ITEMS.receipts.href:
      case ITEMS.creditNotes.href:
      case ITEMS.refunds.href:        return can.viewFinancials(perm);
      case ITEMS.expenses.href:       return can.recordExpenses(perm);
      case ITEMS.quotations.href:     return can.viewFinancials(perm) || role === "TECHNICIAN_INTERNAL";
      case ITEMS.jobCards.href:       return can.generateJobCards(perm);
      case ITEMS.deliveryNotes.href:  return can.viewFinancials(perm) || ["OPS","FRONT_DESK","ADMIN"].includes(role);
      case ITEMS.taxRates.href:       return ["ADMIN","MANAGER"].includes(role) && canAccessFinanceHub(perm);
      case ITEMS.recurring.href:
      case ITEMS.recurringExpenses.href:
      case ITEMS.financeHome.href:
      case ITEMS.bank.href:
      case ITEMS.finReports.href:      return canAccessFinanceHub(perm);
      case ITEMS.accounts.href:
      case ITEMS.journal.href:         return canAccessAccountantFinance(perm);
      case ITEMS.docTemplates.href:    return ["ADMIN","MANAGER","OPS"].includes(role);
      case ITEMS.service.href:         return ["ADMIN","MANAGER","TECH_MANAGER","OPS","FRONT_DESK"].includes(role);
      case ITEMS.warranty.href:        return can.approveWork(perm);
      case ITEMS.payoutFollowups.href:
      case ITEMS.payables.href:         return canOpenPage(href, perm);
      // Inventory page guard: ADMIN, MANAGER, TECH_MANAGER, OPS, TECHNICIAN_INTERNAL
      case ITEMS.inventory.href:      return ["ADMIN","OPS","TECHNICIAN_INTERNAL","MANAGER","TECH_MANAGER"].includes(role);
      case ITEMS.sales.href:          return can.createLeads(perm);
      // Field page: accessible to managers AND field techs who can record signoffs
      case ITEMS.field.href:          return can.manageFieldVisits(perm) || can.recordFieldSignoffs(perm);
      // Complaints page guard: ADMIN, MANAGER, TECH_MANAGER, OPS
      case ITEMS.complaints.href:     return modOk("/complaints") && ["ADMIN","MANAGER","TECH_MANAGER","OPS"].includes(role);
      case ITEMS.targets.href:        return can.viewTeamTargets(perm);
      case ITEMS.intake.href:         return canOpenPage("/intake", perm);
      default: return true;
    }
  };

  const groups: NavGroup[] = [
    { title: "Customers",  items: [ITEMS.clients, ITEMS.sales, ITEMS.complaints] },
    { title: "Documents",  items: [ITEMS.jobCards, ITEMS.quotations, ITEMS.invoiceDocs, ITEMS.deliveryNotes, ITEMS.receipts, ITEMS.creditNotes, ITEMS.refunds, ITEMS.docTemplates] },
    { title: "Operations", items: [ITEMS.intake, ITEMS.service, ITEMS.inventory, ITEMS.field, ITEMS.warranty, ITEMS.payoutFollowups, ITEMS.payables, ITEMS.board] },
    { title: "Sales",      items: [ITEMS.pos, ITEMS.targets] },
    { title: "Finance",    items: [ITEMS.financeHome, ITEMS.expenses, ITEMS.bank, ITEMS.recurring, ITEMS.recurringExpenses, ITEMS.finReports, ITEMS.taxRates, ITEMS.accounts, ITEMS.journal] },
    { title: "Analytics",  items: [ITEMS.reports, ITEMS.aiInsights] },
  ];

  return groups
    .map((g) => ({ ...g, items: g.items.filter((i) => allow(i.href)) }))
    .filter((g) => g.items.length > 0);
}

/* ═══════════════════════════ BottomNav ════════════════════════════════ */
export function BottomNav({
  role,
  permissions = [],
  enabledModules,
  locale,
  tradeKey,
  badges,
}: {
  role: Role;
  permissions: string[];
  enabledModules?: Set<string>;
  locale?: string;
  tradeKey?: string | null;
  badges?: {
    receivedJobs?: number;
    inventory?: number;
    procurement?: number;
    purchaseRequests?: number;
    purchaseOrders?: number;
    paymentFollowups?: number;
    pendingRequests?: number;
    complaints?: number;
  };
}) {
  const pathname = usePathname();

  // Pages the business's trade has no use for (Warranty for a tailor) leave the bar.
  const fits = (item: { href: string }) => !tradeHidesRoute(item.href, tradeKey);
  const primaryItems = getPrimaryItems(role, permissions, enabledModules).filter(fits);
  const moreGroups   = getMoreGroups(role, permissions, enabledModules)
    .map((g) => ({ ...g, items: g.items.filter(fits) }))
    .filter((g) => g.items.length > 0);

  // Every documents page (quotations, receipts, delivery notes...) belongs to
  // the Invoices tab; otherwise the bar lit "More" on the sibling pages.
  const isActive = (href: string) =>
    pathname === href
    || (href !== "/dashboard" && pathname.startsWith(href))
    || (href === "/documents/invoices" && pathname.startsWith("/documents/"));

  const anyExtraActive = moreGroups.some((g) => g.items.some((i) => isActive(i.href)));

  const getBadge = (href: string): number | undefined => {
    if (href === "/jobs")     return badges?.receivedJobs;
    if (href === "/intake")   return badges?.pendingRequests;
    return undefined;
  };

  return (
    <>
      {/* ── The bar ──────────────────────────────────────────────────── */}
      <nav
        aria-label="Primary navigation"
        className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.07] bg-[var(--panel)]/95 backdrop-blur-2xl lg:hidden"
      >
        {/* Safe-area padding + content */}
        <div
          className="mx-auto flex max-w-lg items-end justify-around px-1"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom), 6px)", paddingTop: "6px" }}
        >
          {primaryItems.map((navItem) => {
            // The trade's own words and, for its jobs, its own icon (lib/trades).
            const look = navItem.href === "/jobs" ? tradeLook(tradeKey) : null;
            const item = {
              ...navItem,
              label: tradeNavLabel(navItem.href, navItem.label, tradeKey),
              icon: look ? <TradeIcon shapes={look.icon} size={22} /> : navItem.icon,
            };
            const active = isActive(item.href);
            const badge  = getBadge(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => {}}
                className="flex min-w-0 flex-1 flex-col items-center gap-0.5"
                aria-current={active ? "page" : undefined}
              >
                {/* Icon — no pill background, just color shift */}
                <span className={`relative flex h-10 w-10 items-center justify-center transition-[color,background-color,transform,opacity] duration-200 ${
                  active
                    ? "text-[var(--accent)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}>
                  {item.icon}
                  {typeof badge === "number" && badge > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[0.625rem] font-bold leading-none text-black ring-2 ring-[var(--panel)]">
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </span>
                {/* Label */}
                <span className={`text-[0.75rem] leading-none tracking-wide ${
                  active
                    ? "font-bold text-[var(--accent)]"
                    : "font-medium text-[var(--ink-muted)]"
                }`}>
                  {translate(item.label, locale)}
                </span>
                {/* Active gold underline dot */}
                <span className={`mt-0.5 h-0.5 w-5 rounded-full transition-[color,background-color,transform,opacity] duration-200 ${
                  active ? "bg-[var(--accent)]" : "bg-transparent"
                }`} />
              </Link>
            );
          })}

          {/* More → full-screen /more page */}
          <Link
            href="/more"
            className="flex min-w-0 flex-1 flex-col items-center gap-0.5"
            aria-label="More navigation"
          >
            {(() => {
              const moreActive = isActive("/more") || (anyExtraActive && !primaryItems.some((i) => isActive(i.href)));
              return (
                <>
                  <span className={`flex h-9 w-9 items-center justify-center transition-[color,background-color,transform,opacity] duration-200 ${
                    moreActive ? "text-[var(--accent)]" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}>
                    {moreIcon}
                  </span>
                  <span className={`text-[0.75rem] leading-none tracking-wide ${
                    moreActive ? "font-bold text-[var(--accent)]" : "font-medium text-[var(--ink-muted)]"
                  }`}>
                    More
                  </span>
                  <span className={`mt-0.5 h-0.5 w-5 rounded-full transition-[color,background-color,transform,opacity] duration-200 ${
                    moreActive ? "bg-[var(--accent)]" : "bg-transparent"
                  }`} />
                </>
              );
            })()}
          </Link>
        </div>
      </nav>

    </>
  );
}

"use client";

import type { Role } from "@prisma/client";
import { usePathname } from "next/navigation";
import { can } from "@/lib/permissions";
import { COMMUNICATIONS_ROUTES } from "@/lib/communications/routes";
import { PLATFORM_ROUTES } from "@/lib/platform/routes";
import { tradeLook } from "@/lib/trades/look";
import { tradeNavLabel } from "@/lib/trades/words";
import { TradeIcon } from "@/components/trades/TradeIcon";

// Settings pages are headed with their name in the settings menu.
const SETTINGS_TITLES: Record<string, string> = {
  "/settings/groups": "Groups",
  "/settings/branches": "Branches",
  "/settings/billing": "Billing",
  "/settings/data": "Your data",
  "/settings/data-heal": "Fix data problems",
  "/settings/backups": "Backups",
  "/settings/audit": "Audit log",
  "/settings/ai": "AI knowledge",
};

function pageMeta(pathname: string) {
  const parts = pathname.split("/").filter(Boolean);

  // One title for every role. This branched six ways to vary a description
  // that no longer exists, leaving six identical returns.
  if (pathname === "/dashboard") return { title: "Dashboard" };
  if (pathname === "/jobs") return { title: "Jobs" };
  if (pathname === "/jobs/new") return { title: "New job" };
  if (parts[0] === "jobs" && parts[1] && parts[2] === "edit") {
    return { title: "Edit job" };
  }
  if (parts[0] === "jobs" && parts[1]) {
    return { title: "Jobs" };
  }
  if (pathname === "/clients") return { title: "Clients" };
  if (parts[0] === "clients" && parts[1]) {
    return { title: "Clients" };
  }
  if (pathname === "/reports") return { title: "Reports" };
  if (pathname === "/ai-insights") return { title: "Ask Duukar" };
  if (pathname === "/inventory") return { title: "Inventory" };
  if (pathname === "/payout-followups") return { title: "Collections" };
  if (pathname === "/technicians") return { title: "Technicians" };
  if (parts[0] === "field") return { title: "Field visits" };
  if (pathname === "/technicians/payouts") return { title: "My payouts" };
  if (pathname === "/settings/users") return { title: "Users" };
  if (pathname === "/documents/receipts") return { title: "Receipts" };
  if (pathname === "/documents/invoices") return { title: "Invoices" };
  if (pathname === "/documents/job-cards") return { title: "Job Cards" };
  if (pathname === "/documents/quotations") return { title: "Quotations" };
  if (pathname === "/settings/branding") return { title: "Branding" };
  if (pathname === "/settings/currencies") return { title: "Currencies" };
  if (pathname === "/settings/stages") return { title: "Job stages" };
  if (pathname === "/settings/price-list") return { title: "Price list" };
  if (pathname === "/settings/profile") return { title: "Profile" };
  const settingsTitle = SETTINGS_TITLES[pathname];
  if (settingsTitle) return { title: settingsTitle };
  if (pathname === "/settings/notifications") return { title: "Notifications" };
  if (pathname === "/settings/notifications/templates") return { title: "Templates" };
  if (pathname === "/settings/notifications/outbox") return { title: "Outbox" };
  if (pathname === COMMUNICATIONS_ROUTES.outbox) return { title: "Outbox" };
  if (pathname === COMMUNICATIONS_ROUTES.templates) return { title: "Templates" };
  if (pathname === COMMUNICATIONS_ROUTES.whatsapp) return { title: "WhatsApp" };
  if (pathname.startsWith("/communications")) return { title: "Communications" };
  if (pathname === "/intake") return { title: "Intake" };
  if (pathname === "/documents/credit-notes") return { title: "Credit Notes" };
  if (pathname === "/documents/refunds") return { title: "Refunds" };
  if (pathname === "/documents/delivery-notes") return { title: "Delivery Notes" };
  if (pathname === "/pos") return { title: "Point of Sale" };
  if (parts[0] === "pos" && parts[1]) {
    // No subtitle here on purpose. This used to read `Ref ${id.slice(0, 8)}`,
    // built from the URL, so a sale that does not exist was still topped by a
    // confident "Sale Details · Ref does-not". Jobs and clients already leave
    // this to the resolver below, which asks the record for its real number and
    // shows nothing when there is no record to ask.
    return { title: "Point of Sale" };
  }
  if (pathname === "/finance") return { title: "Finance" };
  if (pathname === "/sales") return { title: "Sales" };
  if (pathname === "/service") return { title: "Service hub" };

  if (pathname === PLATFORM_ROUTES.home) return { title: "Businesses", description: "Every business on Duukar, and what needs you." };
  if (pathname === PLATFORM_ROUTES.payments) return { title: "Payments", description: "Subscription payments, as Pesapal reported them." };
  if (pathname === PLATFORM_ROUTES.announcements) return { title: "Announcements", description: "A banner at the top of every business's pages." };
  if (pathname === PLATFORM_ROUTES.audit) return { title: "Audit log", description: "What was changed across every business, newest first." };
  if (pathname === PLATFORM_ROUTES.messages) return { title: "Messages", description: "Email, WhatsApp and SMS for each business in the last 7 days." };
  if (pathname === PLATFORM_ROUTES.errors) return { title: "Errors", description: "What failed on the server in the last 7 days, most frequent first." };
  if (pathname === PLATFORM_ROUTES.settings) return { title: "Platform settings", description: "The payment, SMS and AI accounts every business uses." };
  if (parts[0] === "platform") return { title: "Businesses" };

  // Fallback: derive a readable section name from the first path segment rather
  // than the generic "Workspace" (a nav super-group, not a page). Keeps unmapped
  // routes — procurement, targets, field, settings sub-pages — labelled sensibly.
  const section = parts[0];
  if (section) {
    const title = section.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
    return { title };
  }
  return { title: "Workspace" };
}

/**
 * PRIMARY_TABS — the 5 bottom-nav tabs that are "home" screens.
 * These have their own custom native headers on mobile, so:
 *   • PageThemeHeader is hidden (hideMobile = true)
 *   • No back button shown
 *
 * Every other page (even single-segment ones like /clients, /inventory,
 * /payout-followups) navigated to FROM somewhere — they all get a back arrow.
 */
const PRIMARY_TABS = new Set<string>([
  "/dashboard",           // Home tab
  "/jobs",                // Repairs tab
  "/documents/invoices",  // Invoices tab
  "/reports",             // Activity tab
  "/more",                // More tab
]);

function isPrimaryMobileTab(pathname: string, role: Role, permissions: string[]) {
  if (PRIMARY_TABS.has(pathname)) return true;
  if (pathname !== "/technicians") return false;
  return role === "TECHNICIAN_EXTERNAL" || !can.viewIntake({ role, permissions });
}

// On mobile, only the primary tab pages have their own native headers
function isMobileRootPage(pathname: string, role: Role, permissions: string[]) {
  return isPrimaryMobileTab(pathname, role, permissions);
}

export function PageThemeHeader({ role, permissions = [], tradeKey }: { role: Role; permissions?: string[]; tradeKey?: string | null }) {
  const pathname = usePathname();
  const base = pageMeta(pathname);
  // The trade's own words (a garage's Mechanics) and, on its job pages, its icon.
  const meta = pathname === "/technicians" ? { ...base, title: tradeNavLabel("/technicians", base.title, tradeKey) } : base;
  const look = pathname === "/jobs" || pathname.startsWith("/jobs/") ? tradeLook(tradeKey) : null;
  const hideMobile = isMobileRootPage(pathname, role, permissions); // primary-tab pages have own native headers

  // Communications and Documents routes render their own section header
  // (title + tabs) via their shells, so the app-wide page header would just
  // duplicate it.
  if (pathname.startsWith("/communications") || pathname.startsWith("/documents")) return null;

  return (
    <>
      {/* Mobile: hidden on primary-tab pages (own native headers).
          On all other pages: show page title only.
          Back button is now in the sticky Header bar above, not here. */}
      <div className={`flex items-center gap-2 sm:hidden ${hideMobile ? "hidden" : ""}`}>
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <h1 className="text-[0.9375rem] font-bold tracking-tight text-[var(--ink)]">{meta.title}</h1>
        </div>
      </div>

      {/* sm+: flat title bar with a single accent tick — matches the calm shell */}
      <section className="hidden items-center gap-3 rounded-2xl bg-[var(--dc-panel)] px-4 py-2.5 shadow-[var(--dc-shadow)] sm:flex">
        {look ? (
          <span className="shrink-0 text-[var(--dc-accent)]"><TradeIcon shapes={look.icon} size={18} /></span>
        ) : (
          <div className="h-5 w-[3px] shrink-0 rounded-full bg-[var(--dc-accent)]" />
        )}
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-2">
          <h1 className="text-[0.8125rem] font-bold tracking-tight text-[var(--dc-ink)]">{meta.title}</h1>
          {meta.description ? (
            <span className="text-[0.8125rem] text-[var(--dc-ink-3)]">{meta.description}</span>
          ) : null}
        </div>
      </section>
    </>
  );
}

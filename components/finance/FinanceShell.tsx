"use client";

import Link from "next/link";

import { ScrollStrip } from "@/components/shared/ScrollStrip";
import { usePathname } from "next/navigation";

import { FINANCE_ROUTES, type FinanceNavKey } from "@/lib/finance/routes";

type NavItem = { key: FinanceNavKey; href: string; label: string };

// The report's name, which the tabs do not show, or the one fact a person needs
// on that page. Exact paths only: a record's own page needs no caption.
const PAGE_PURPOSE: Record<string, string> = {
  "/finance/reports/pl": "Profit and loss",
  "/finance/reports/balance-sheet": "Balance sheet. Unpaid invoices and bills are not counted.",
  "/finance/reports/trial-balance": "Trial balance",
  "/finance/reports/cash-flow": "Cash flow",
  "/finance/reports/vat": "VAT",
  "/finance/reports/aged-receivables": "Aged receivables: who owes you, and for how long",
  "/finance/expenses": "An expense reaches the books when it is paid.",
  "/finance/bank": "Tick each line once it matches your statement or till count.",
  "/finance/recurring": "Invoices that repeat on a schedule.",
  "/finance/recurring-expenses": "Bills that repeat on a schedule, such as rent.",
  "/finance/tax-rates": "Taxes you charge or pay.",
  "/finance/accounts": "Locked accounts are used automatically.",
  "/finance/journal": "Most entries are written for you. Do not add payments or expenses here.",
};

function isActive(pathname: string, href: string) {
  // The overview tab must not stay lit on every /finance/* sub-page.
  if (href === FINANCE_ROUTES.home) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Finance hub shell — one tabbed nav shared across every finance page, so the
 * hub reads as a single module (like Documents) rather than a set of separate
 * pages. Each page still renders its own title/content below the tabs.
 */
export function FinanceShell({ items, children }: { items: NavItem[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const active =
    items.find((item) => isActive(pathname, item.href)) ??
    // Set up your books has no tab of its own; it is reached from the
    // checklist and Books check, and lights neither.
    (pathname.startsWith(FINANCE_ROUTES.home) && pathname !== FINANCE_ROUTES.setup ? items[0] : null);

  return (
    <section className="space-y-4">
      <ScrollStrip label="Section" className="flex gap-1.5 border-b border-[var(--line)] pb-3">
        {items.map((item) => {
          const selected = active?.key === item.key;
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-current={selected ? "page" : undefined}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-[0.8125rem] font-semibold transition ${
                selected
                  ? "bg-[var(--accent)] text-black"
                  : "text-[var(--ink-muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
              }`}
            >
              {item.label}
            </Link>
          );
        })}
      </ScrollStrip>
      {PAGE_PURPOSE[pathname] ? (
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">{PAGE_PURPOSE[pathname]}</p>
      ) : null}
      {children}
    </section>
  );
}

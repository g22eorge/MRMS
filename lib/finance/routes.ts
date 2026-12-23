// Finance hub navigation — mirrors lib/documents/routes.ts so every finance page
// shares one tabbed shell instead of feeling like separate modules.

import { can } from "@/lib/permissions";

export const FINANCE_ROUTES = {
  home: "/finance",
  reports: "/finance/reports",
  expenses: "/finance/expenses",
  salaries: "/finance/salaries",
  bank: "/finance/bank",
  recurring: "/finance/recurring",
  taxRates: "/finance/tax-rates",
  accounts: "/finance/accounts",
  journal: "/finance/journal",
  setup: "/finance/setup",
  check: "/finance/check",
} as const;

export type FinanceNavKey =
  | "overview"
  | "reports"
  | "expenses"
  | "salaries"
  | "bank"
  | "recurring"
  | "tax_rates"
  | "accounts"
  | "journal"
  | "check";

// Per-tab role gating, mirroring lib/documents/routes.ts. The everyday finance
// tabs are open to all finance-capable roles; the accountant-only surfaces
// (Accounts / Journal — the chart of accounts and the raw double-entry ledger)
// are hidden from OPS so a non-accountant operator never sees them.
const EVERYDAY_FINANCE_ROLES = ["ADMIN", "MANAGER", "OPS", "FINANCE"] as const;
const ACCOUNTANT_ROLES = ["ADMIN", "MANAGER", "FINANCE"] as const;

export const FINANCE_NAV: Array<{ key: FinanceNavKey; href: string; label: string; roles: readonly string[] }> = [
  { key: "overview", href: FINANCE_ROUTES.home, label: "Overview", roles: EVERYDAY_FINANCE_ROLES },
  { key: "reports", href: FINANCE_ROUTES.reports, label: "Reports", roles: EVERYDAY_FINANCE_ROLES },
  { key: "expenses", href: FINANCE_ROUTES.expenses, label: "Expenses", roles: EVERYDAY_FINANCE_ROLES },
  // Shown only with salaries as well (ADR-016): see financeNavFor.
  { key: "salaries", href: FINANCE_ROUTES.salaries, label: "Salaries", roles: EVERYDAY_FINANCE_ROLES },
  { key: "bank", href: FINANCE_ROUTES.bank, label: "Bank", roles: EVERYDAY_FINANCE_ROLES },
  { key: "recurring", href: FINANCE_ROUTES.recurring, label: "Recurring", roles: EVERYDAY_FINANCE_ROLES },
  // Matches the page's rule (PAGE_RULES in lib/nav/page-guards): admins and managers only.
  { key: "tax_rates", href: FINANCE_ROUTES.taxRates, label: "Tax Rates", roles: ["ADMIN", "MANAGER"] },
  { key: "accounts", href: FINANCE_ROUTES.accounts, label: "Accounts", roles: ACCOUNTANT_ROLES },
  { key: "journal", href: FINANCE_ROUTES.journal, label: "Journal", roles: ACCOUNTANT_ROLES },
  { key: "check", href: FINANCE_ROUTES.check, label: "Books check", roles: ACCOUNTANT_ROLES },
];

type FinanceUser = Parameters<typeof can.viewFinancials>[0];

/**
 * Tabs visible in the finance hub for a person (each page still enforces its
 * own rule). Someone whose financials are hidden, or who only enters their own
 * expenses, has the Expenses tab and nothing else (ADR-016).
 */
export function financeNavFor(user: FinanceUser) {
  return FINANCE_NAV.filter((item) =>
    item.key === "expenses"
      ? can.recordExpenses(user)
      : can.viewBusinessMoney(user) && item.roles.includes(user.role) && (item.key !== "salaries" || can.viewSalaries(user)));
}

/** The finance pages other than Expenses, which has a rule of its own. */
export function canAccessFinanceHub(user: FinanceUser) {
  return can.viewBusinessMoney(user) && (EVERYDAY_FINANCE_ROLES as readonly string[]).includes(user.role);
}

/** Pay, advances and payslips (ADR-017): Finance, and salaries given to the person. */
export function canAccessSalaries(user: FinanceUser) {
  return canAccessFinanceHub(user) && can.viewSalaries(user);
}

/** Accountant-only finance surfaces (chart of accounts, raw journal). */
export function canAccessAccountantFinance(user: FinanceUser) {
  return can.viewBusinessMoney(user) && (ACCOUNTANT_ROLES as readonly string[]).includes(user.role);
}

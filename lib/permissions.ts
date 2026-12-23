import { Role } from "@prisma/client";

export const EXTRA_PERMISSIONS = [
  // Jobs & repairs
  "can_run_internal_repairs",
  "can_intake",
  "can_manage_intake",
  "can_generate_job_cards",
  "can_view_approved_cost",
  "can_assign_jobs",
  "can_view_external_updates",
  "can_view_external_quotes",
  "can_review_external_bills",
  // Finance
  "can_view_accounts_summary",
  "can_approve_invoices",
  "can_run_financial_reports",
  // Sales
  "can_create_leads",
  "can_view_all_sales",
  "can_create_quotations",
  "can_approve_quotations",
  "can_override_discount",
  "can_create_invoices",
  "can_void_invoices",
  "can_set_targets",
  // POS
  "can_open_pos_session",
  "can_apply_pos_discount",
  "can_process_refunds",
  // Inventory
  "can_manage_inventory",
  // Targets
  "can_view_team_targets",
  // Field
  "can_manage_field_visits",
  "can_record_field_signoffs",
] as const;

export type ExtraPermission = (typeof EXTRA_PERMISSIONS)[number];

/**
 * What an administrator sets for one person on top of their role (ADR-016).
 * Kept beside the extra permissions, so every check that is given a person's
 * permissions is given these too. They are never offered to a group, and never
 * apply to an administrator, who could lift them anyway.
 */
export const PERSON_LIMITS = [
  /** No totals, profit, cost prices, reports or bank; prices on single records stay. */
  "hide_financials",
  /** May enter expenses, whatever the role, and sees only the ones they entered. */
  "own_expenses_only",
  /** Salaries are hidden from everyone but administrators until this is given. */
  "can_view_salaries",
  "no_discounts",
  "no_refunds",
  "no_exports",
] as const;

export type PersonLimit = (typeof PERSON_LIMITS)[number];

export type PermissionUser = {
  role: Role;
  permissions?: string[];
};

/** Whether this limit is set on the person. Administrators have none. */
export function limited(user: PermissionUser, limit: Exclude<PersonLimit, "can_view_salaries">) {
  return user.role !== "ADMIN" && Boolean(user.permissions?.includes(limit));
}

function hasExtraPermission(user: PermissionUser, permission: ExtraPermission) {
  if (user.role === "TECHNICIAN_EXTERNAL") return false;
  return Boolean(user.permissions?.includes(permission));
}

const ADMIN_ROLES: Role[] = ["ADMIN"];
const OPS_ROLES: Role[] = ["ADMIN", "MANAGER", "OPS", "OPERATIONS_MANAGER"];
export const SALES_ROLES: Role[] = ["ADMIN", "MANAGER", "OPS", "OPERATIONS_MANAGER", "SALES", "SALES_MANAGER", "SALES_CORPORATE", "SALES_RETAIL"];
const TECH_ROLES: Role[] = ["ADMIN", "MANAGER", "TECH_MANAGER", "TECHNICIAN_INTERNAL", "TECH_FIELD"];
const FINANCE_ROLES: Role[] = ["ADMIN", "MANAGER", "FINANCE"];
const EXPENSE_ROLES: Role[] = ["ADMIN", "MANAGER", "OPS", "FINANCE"];
const MANAGER_ROLES: Role[] = ["ADMIN", "MANAGER", "SALES_MANAGER", "TECH_MANAGER", "OPERATIONS_MANAGER"];

export const can = {
  // Client & Job visibility
  viewClientInfo: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL"
    && (["ADMIN", "MANAGER", "TECH_MANAGER", "FINANCE", "SALES", "OPS", "FRONT_DESK", "SALES_MANAGER", "SALES_CORPORATE", "SALES_RETAIL"].includes(user.role)
    || hasExtraPermission(user, "can_intake")),

  viewFinancials: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL"
    && ([...OPS_ROLES, ...FINANCE_ROLES, "FRONT_DESK", "SALES_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_review_external_bills")
    || hasExtraPermission(user, "can_approve_invoices")
    || hasExtraPermission(user, "can_view_accounts_summary")),

  // Jobs
  createJob: (user: PermissionUser) =>
    [...SALES_ROLES, "FRONT_DESK", "TECH_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_intake"),

  editDiagnosis: (user: PermissionUser) =>
    [...TECH_ROLES, "TECHNICIAN_EXTERNAL"].includes(user.role)
    || hasExtraPermission(user, "can_run_internal_repairs"),

  /** The technician's own record of the repair: work done and parts replaced. */
  editRepairLog: (user: PermissionUser) =>
    [...TECH_ROLES, ...OPS_ROLES, "TECHNICIAN_EXTERNAL"].includes(user.role)
    || hasExtraPermission(user, "can_run_internal_repairs")
    || hasExtraPermission(user, "can_assign_jobs"),

  assignJobs: (user: PermissionUser) =>
    ["ADMIN", "MANAGER", "OPS", "TECH_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_assign_jobs"),

  approveWork: (user: PermissionUser) =>
    ["ADMIN", "MANAGER", "OPS", "TECH_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_assign_jobs"),

  searchJobs: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL",

  generateJobCards: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL"
    && (["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "FRONT_DESK", "TECHNICIAN_INTERNAL"].includes(user.role)
    || hasExtraPermission(user, "can_generate_job_cards")),

  viewApprovedCost: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL"
    && (["ADMIN", "MANAGER", "TECH_MANAGER", "FINANCE", "OPS", "FRONT_DESK", "SALES_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_view_approved_cost")),

  reviewExternalBills: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL"
    && !limited(user, "hide_financials")
    && (["ADMIN", "MANAGER", "TECH_MANAGER", "FINANCE"].includes(user.role)
    || hasExtraPermission(user, "can_review_external_bills")),

  // Finance
  viewAccountsSummary: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL"
    && !limited(user, "hide_financials")
    && !limited(user, "own_expenses_only")
    && (["ADMIN", "MANAGER", "FINANCE", "OPS", "SALES_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_view_accounts_summary")),

  approveInvoices: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL"
    && (["ADMIN", "MANAGER", "FINANCE", "SALES_MANAGER", "TECH_MANAGER", "OPS", "FRONT_DESK"].includes(user.role)
    || hasExtraPermission(user, "can_approve_invoices")),

  runFinancialReports: (user: PermissionUser) =>
    !limited(user, "hide_financials")
    && (["ADMIN", "MANAGER", "SALES_MANAGER", "FINANCE"].includes(user.role)
    || hasExtraPermission(user, "can_run_financial_reports")),

  /**
   * The business's own money: the finance pages, totals, payables. Not the
   * price and payments on one job, sale or invoice, which are viewFinancials.
   * Someone kept to their own expenses would find everyone's in it.
   */
  viewBusinessMoney: (user: PermissionUser) =>
    can.viewFinancials(user) && !limited(user, "hide_financials") && !limited(user, "own_expenses_only"),

  /**
   * Totals on a list or dashboard the role already opens. Unlike
   * viewBusinessMoney this gives nobody a total their role does not have.
   */
  viewTotals: (user: PermissionUser) => !limited(user, "hide_financials"),

  /** What things cost the business. Callers still check the role's own right to stock or bills. */
  viewCosts: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL" && !limited(user, "hide_financials"),

  /** Salary expenses and their accounts: administrators, and people picked by one. */
  viewSalaries: (user: PermissionUser) =>
    user.role === "ADMIN"
    || (user.role !== "TECHNICIAN_EXTERNAL" && Boolean(user.permissions?.includes("can_view_salaries"))),

  /** Setting pay, giving advances and paying the month (ADR-017). Seeing salaries is not enough. */
  managePay: (user: PermissionUser) => user.role === "ADMIN",

  /** Every expense and the totals. */
  viewAllExpenses: (user: PermissionUser) =>
    EXPENSE_ROLES.includes(user.role) && can.viewBusinessMoney(user) && !limited(user, "own_expenses_only"),

  /** Entering one. Without viewAllExpenses the person sees only their own. */
  recordExpenses: (user: PermissionUser) =>
    user.role !== "TECHNICIAN_EXTERNAL"
    && (EXPENSE_ROLES.includes(user.role) || limited(user, "own_expenses_only")),

  /** Taking lists, reports and records out as files. Sending a client their own document is not this. */
  exportData: (user: PermissionUser) => !limited(user, "no_exports"),

  /** A file with amounts in it can be added up, so it also needs the totals. */
  exportMoney: (user: PermissionUser) => can.exportData(user) && can.viewTotals(user),

  // Intake
  manageIntake: (user: PermissionUser) =>
    ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "FRONT_DESK"].includes(user.role)
    || hasExtraPermission(user, "can_manage_intake"),

  viewIntake: (user: PermissionUser) =>
    ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "FRONT_DESK"].includes(user.role)
    || hasExtraPermission(user, "can_intake")
    || hasExtraPermission(user, "can_manage_intake"),

  // Sales & CRM
  createLeads: (user: PermissionUser) =>
    SALES_ROLES.includes(user.role)
    || hasExtraPermission(user, "can_create_leads"),

  viewAllSales: (user: PermissionUser) =>
    ["ADMIN", "MANAGER", "SALES_MANAGER", "FINANCE"].includes(user.role)
    || hasExtraPermission(user, "can_view_all_sales"),

  createQuotations: (user: PermissionUser) =>
    // Not internal technicians (owner, 2026-12-06): pricing stays with the
    // front desk, sales and managers. One can still be granted it by name.
    [...SALES_ROLES, "TECH_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_create_quotations"),

  approveQuotations: (user: PermissionUser) =>
    ["ADMIN", "MANAGER", "SALES_MANAGER", "TECH_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_approve_quotations"),

  /** Whether they may set a price other than the item's own, or lower one already given. */
  changePrices: (user: PermissionUser) => !limited(user, "no_discounts"),

  /** Not a right of its own: a screen that lets a role credit, refund or cancel asks this too. */
  undoSales: (user: PermissionUser) => !limited(user, "no_refunds"),

  issueCreditNotes: (user: PermissionUser) =>
    can.undoSales(user) && ["ADMIN", "OPS", "MANAGER"].includes(user.role),

  giveRefunds: (user: PermissionUser) =>
    can.undoSales(user) && ["ADMIN", "OPS", "MANAGER", "FINANCE"].includes(user.role),

  overrideDiscount: (user: PermissionUser) =>
    !limited(user, "no_discounts")
    && (["ADMIN", "MANAGER", "SALES_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_override_discount")),

  createInvoices: (user: PermissionUser) =>
    SALES_ROLES.includes(user.role)
    || hasExtraPermission(user, "can_create_invoices"),

  voidInvoices: (user: PermissionUser) =>
    !limited(user, "no_refunds")
    && (["ADMIN", "FINANCE"].includes(user.role)
    || hasExtraPermission(user, "can_void_invoices")),

  // POS
  openPosSession: (user: PermissionUser) =>
    ["ADMIN", "MANAGER", "OPS", "FRONT_DESK", "SALES", "SALES_MANAGER", "SALES_RETAIL", "SALES_POS"].includes(user.role)
    || hasExtraPermission(user, "can_open_pos_session"),

  applyPosDiscount: (user: PermissionUser) =>
    !limited(user, "no_discounts")
    && (["ADMIN", "MANAGER", "SALES_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_apply_pos_discount")),

  processRefunds: (user: PermissionUser) =>
    !limited(user, "no_refunds")
    && (["ADMIN", "MANAGER", "SALES_MANAGER", "FINANCE"].includes(user.role)
    || hasExtraPermission(user, "can_process_refunds")),

  // Inventory
  manageInventory: (user: PermissionUser) =>
    ["ADMIN", "MANAGER", "OPS", "TECH_MANAGER"].includes(user.role)
    || hasExtraPermission(user, "can_manage_inventory"),
  /** Suppliers, orders, deliveries, bills: every page of it shows what things cost. */
  manageBuying: (user: PermissionUser) => can.manageInventory(user) && can.viewCosts(user),
  // Switching many items off or on at once, and deleting never-used items.
  retireInventory: (user: PermissionUser) => user.role === "ADMIN",

  // Targets
  setTargets: (user: PermissionUser) =>
    !limited(user, "hide_financials")
    && (MANAGER_ROLES.includes(user.role)
    || hasExtraPermission(user, "can_set_targets")),

  viewTeamTargets: (user: PermissionUser) =>
    !limited(user, "hide_financials")
    && ([...MANAGER_ROLES, "FINANCE"].includes(user.role)
    || hasExtraPermission(user, "can_view_team_targets")),

  // Team progress and its chart: every seller sees how the team is doing,
  // on purpose, so the team can compete (owner, 2026-12-07).
  viewSalesLeaderboard: (user: PermissionUser) =>
    !limited(user, "hide_financials")
    && ([...SALES_ROLES, "SALES_POS", ...MANAGER_ROLES, "FINANCE"].includes(user.role)
    || hasExtraPermission(user, "can_view_team_targets")),

  // Field work
  manageFieldVisits: (user: PermissionUser) =>
    ["ADMIN", "MANAGER", "OPS", "TECH_MANAGER", "TECH_FIELD"].includes(user.role)
    || hasExtraPermission(user, "can_manage_field_visits"),

  // In-house technicians go on visits too (owner, 2026-12-17, AL3c); they
  // see and update only the visits given to them.
  recordFieldSignoffs: (user: PermissionUser) =>
    ["ADMIN", "TECH_FIELD", "TECHNICIAN_INTERNAL"].includes(user.role)
    || hasExtraPermission(user, "can_record_field_signoffs"),

  // Users & system
  manageUsers: (user: PermissionUser) => ADMIN_ROLES.includes(user.role),

  /** Plan, usage and renewal. Paying and changing the plan stay with manageUsers. */
  viewBilling: (user: PermissionUser) => ["ADMIN", "MANAGER", "FINANCE"].includes(user.role),

  /** The bell. Everyone: the front desk is who answers a client's WhatsApp reply. */
  viewNotifications: (user: PermissionUser) => Boolean(user.role),
};

export function asPermissionUser(role: Role, permissions?: string[]): PermissionUser {
  return { role, permissions };
}

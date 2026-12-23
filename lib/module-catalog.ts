// Type-only: this module is imported by client components (onboarding,
// module toggles, icons), and a runtime @prisma/client import crashes the
// browser bundle (the generated .prisma/client entry does not exist
// client-side). The runtime enum stays available to server code via
// lib/module-access, which re-exports it from @prisma/client directly.
import type { OrgModule, OrgPlan } from "@prisma/client";

export const MODULE_LABELS: Record<OrgModule, string> = {
  JOBS: "Repairs",
  INVENTORY: "Inventory",
  POS: "Point of Sale",
  PURCHASE_ORDERS: "Purchase orders",
  INVOICING: "Invoicing and documents",
  COMPLAINTS: "Complaints",
  REPORTS: "Reports",
  SALES: "Sales and leads",
  FIELD: "Field visits",
  TARGETS: "Targets",
};

/**
 * Line-icon path data per module (Lucide-style, 24x24 viewBox, stroke-based).
 * Rendered monochrome in the accent colour via <ModuleIcon> so module chips
 * stay on-brand instead of using multi-colour emoji.
 */
export const MODULE_ICON_PATHS: Record<OrgModule, string> = {
  JOBS: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z",
  INVENTORY: "M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z M3.3 7l8.7 5 8.7-5 M12 22V12",
  POS: "M8 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z M19 21a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z M2 3h2l2.4 12.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6",
  PURCHASE_ORDERS: "M8 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-2 M9 3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z M8 12h8 M8 16h8 M8 8h1",
  INVOICING: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8",
  COMPLAINTS: "M3 11l18-5v12L3 14v-3z M11.6 16.8a3 3 0 1 1-5.8-1.6",
  REPORTS: "M3 3v18h18 M19 9l-5 5-4-4-3 3",
  SALES: "M2 7h20v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16",
  FIELD: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z M12 10a3 3 0 1 0 0-.01",
  TARGETS: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12Z M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
};

/** The jobs module's line for a business in a trade other than repair (lib/trades). */
export const TRADE_JOBS_DESCRIPTION = "Jobs from booking in to handover, in your trade's stages";

export const MODULE_DESCRIPTIONS: Record<OrgModule, string> = {
  JOBS: "Repair jobs from intake to handover",
  INVENTORY: "Stock levels and reorder alerts",
  POS: "Counter sales and receipts",
  PURCHASE_ORDERS: "Orders to suppliers and goods received",
  INVOICING: "Quotations, invoices and payments",
  COMPLAINTS: "Customer complaints and how they were resolved",
  REPORTS: "Revenue and performance reports, with exports",
  SALES: "Leads, corporate accounts and the sales team",
  FIELD: "On-site visits and field staff",
  TARGETS: "Revenue and performance targets",
};

export const MODULE_MIN_PLAN: Record<OrgModule, OrgPlan> = {
  JOBS: "STARTER",
  REPORTS: "STARTER",
  COMPLAINTS: "STARTER",
  // Free too, with a monthly number of documents (PLAN_LIMITS.maxDocumentsPerMonth).
  INVOICING: "STARTER",
  SALES: "STANDARD",
  INVENTORY: "STANDARD",
  TARGETS: "STANDARD",
  POS: "GROWTH",
  PURCHASE_ORDERS: "GROWTH",
  FIELD: "GROWTH",
};

const PLAN_ORDER: OrgPlan[] = ["STARTER", "STANDARD", "GROWTH", "PREMIUM", "ENTERPRISE"];

/** Whether a plan includes a module (an unknown plan includes nothing beyond the free ones). */
export function planCoversModule(plan: string, module: OrgModule): boolean {
  const have = PLAN_ORDER.indexOf(plan as OrgPlan);
  const need = PLAN_ORDER.indexOf(MODULE_MIN_PLAN[module]);
  return have >= 0 ? have >= need : need === 0;
}

export function recommendPlanForModules(modules: OrgModule[]): OrgPlan {
  if (modules.length === 0) return "STARTER";
  return modules.reduce<OrgPlan>((max, module) => {
    const plan = MODULE_MIN_PLAN[module];
    return PLAN_ORDER.indexOf(plan) > PLAN_ORDER.indexOf(max) ? plan : max;
  }, "STARTER");
}

/**
 * The plan a new business starts on. Invoicing is on the free plan, but a
 * business that picks it at sign-up starts with the trial all the same (owner,
 * 2026-12-13): it can move to the free plan whenever it likes.
 */
export function signUpPlanForModules(modules: OrgModule[]): OrgPlan {
  const needed = recommendPlanForModules(modules);
  return needed === "STARTER" && modules.includes("INVOICING") ? "STANDARD" : needed;
}

// Static list on purpose (see header): deriving this from the Prisma enum at
// runtime reintroduces the client-bundle crash this module was fixed for.
export const ALL_MODULES: OrgModule[] = [
  "JOBS",
  "INVENTORY",
  "POS",
  "PURCHASE_ORDERS",
  "INVOICING",
  "COMPLAINTS",
  "REPORTS",
  "SALES",
  "FIELD",
  "TARGETS",
];

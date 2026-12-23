import { type Role } from "@prisma/client";

import { canAccessCommunications } from "@/lib/communications/routes";
import { DOCUMENTS_ROUTES } from "@/lib/documents/routes";
import { routeLabel } from "@/lib/nav/registry";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";

import type { CommandPaletteAction } from "./types";

export type CommandPaletteUser = {
  role: Role;
  permissions?: string[];
  /** The person's branch; search stays inside it (ADR-012). */
  branchId?: string | null;
};

export function normalizeCommandQuery(value: string) {
  return value.trim().toLowerCase();
}

export function filterCommandPaletteActions(actions: CommandPaletteAction[], query: string) {
  const q = normalizeCommandQuery(query);
  if (!q) return actions;
  return actions.filter((action) => {
    const haystack = [action.label, action.description ?? "", ...(action.keywords ?? [])]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

/**
 * A business in a trade other than repair (lib/trades): its words for the item
 * a job is about and for its jobs module. Null or absent for repair.
 */
export type CommandPaletteTrade = { item: string; module: string } | null;

export function buildCommandPaletteQuickActions(user: CommandPaletteUser, trade: CommandPaletteTrade = null): CommandPaletteAction[] {
  const actions: CommandPaletteAction[] = [];

  actions.push({
    id: "help",
    label: routeLabel("/help"),
    description: "How-to guides and installing the app",
    href: "/help",
    group: "Quick actions",
    keywords: ["guide", "how to", "install", "iphone", "android"],
  });

  if (can.createJob(user)) {
    actions.push({
      id: "new-job",
      label: routeLabel("/jobs/new"),
      description: trade ? `Book in a new ${trade.item}` : "Capture a new repair intake",
      href: "/jobs/new",
      group: "Quick actions",
      keywords: trade ? ["create", "intake", "job", trade.item] : ["create", "intake", "repair"],
    });
  }

  if (canOpenPage("/intake", user)) {
    actions.push({
      id: "new-intake",
      label: "New Intake",
      description: trade ? "Front-desk request" : "Front-desk repair request",
      href: "/intake",
      group: "Quick actions",
      keywords: ["request", "walk-in"],
    });
  }

  if (can.viewFinancials(user)) {
    actions.push({
      id: "record-payment",
      label: "Record Payment",
      description: "Issue a receipt against an invoice or sale",
      href: `${DOCUMENTS_ROUTES.receipts}?new=1`,
      group: "Quick actions",
      keywords: ["collect", "receipt", "cash"],
    });
    actions.push({
      id: "invoices",
      label: `Open ${routeLabel("/documents/invoices")}`,
      description: "Browse and collect receivables",
      href: DOCUMENTS_ROUTES.invoices,
      group: "Go to",
      keywords: ["billing", "invoice"],
    });
  }

  if (can.recordExpenses(user)) {
    actions.push({
      id: "expenses",
      label: "Add Expense",
      description: "Log a business expense",
      href: "/finance/expenses",
      group: "Quick actions",
      keywords: ["cost", "spend"],
    });
  }

  if (can.openPosSession(user)) {
    actions.push({
      id: "pos-sale",
      label: routeLabel("/pos"),
      description: "Walk-in product sale and checkout",
      href: "/pos",
      group: "Quick actions",
      keywords: ["retail", "sale", "pos"],
    });
  }

  if (["ADMIN", "MANAGER", "TECH_MANAGER", "OPS"].includes(user.role)) {
    actions.push({
      id: "purchase-order",
      label: "Purchase Order",
      description: "Create a supplier purchase order",
      href: "/inventory/purchase-orders/new",
      group: "Quick actions",
      keywords: ["procurement", "stock", "supplier"],
    });
  }

  if (can.searchJobs(user)) {
    actions.push({
      id: "jobs",
      label: `Open ${routeLabel("/jobs")}`,
      description: trade ? `${trade.module} queue` : "Repair job queue",
      href: "/jobs",
      group: "Go to",
      keywords: trade ? ["jobs", "queue", trade.module.toLowerCase()] : ["repairs", "queue"],
    });
  }

  if (can.viewClientInfo(user)) {
    actions.push({
      id: "clients",
      label: `Open ${routeLabel("/clients")}`,
      description: "Customer directory",
      href: "/clients",
      group: "Go to",
      keywords: ["customer", "phone"],
    });
  }

  if (canAccessCommunications(user.role)) {
    actions.push({
      id: "outbox",
      label: "Open Outbox",
      description: "WhatsApp and email delivery queue",
      href: "/settings/notifications/outbox",
      group: "Go to",
      keywords: ["messages", "whatsapp", "failed"],
    });
  }

  actions.push({
    id: "dashboard",
    label: `Open ${routeLabel("/dashboard")}`,
    description: "Operations overview",
    href: "/dashboard",
    group: "Go to",
    keywords: ["home", "overview"],
  });

  return actions;
}

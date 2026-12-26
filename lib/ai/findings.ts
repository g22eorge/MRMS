import type { Role } from "@prisma/client";

import type { Severity } from "@/components/insights/severity";
import { pctChange, type BusinessDataPack } from "@/lib/ai/business-metrics";
import { formatMoneyCompact } from "@/lib/currency";
import { HREF_MODULE } from "@/lib/nav/href-module";
import { canOpenPage } from "@/lib/nav/page-access";
import { canFollow, PAGE_GUARDS } from "@/lib/nav/page-guards";
import { plural } from "@/lib/plural";

/**
 * What needs attention in a business, worked out once from its own figures.
 *
 * Ask Duukar lists all of it, the dashboard shows the first, and the morning
 * email the first three. One list, so the three can never disagree.
 *
 * Severity is set where the finding is built, from the condition that produced
 * it: "critical" is money already at risk or leaving, "serious" is work that
 * has stalled long enough to cost a customer, "warning" is worth knowing
 * before it becomes either.
 */
export type Finding = {
  key: string;
  severity: Extract<Severity, "critical" | "serious" | "warning">;
  text: string;
  todo: string;
  /** Where to act on it; null when the reader cannot open that page. */
  href: string | null;
  linkLabel: string;
  /** True of the business whichever modules it uses, so said even without a link. */
  always?: boolean;
};

/** A drop smaller than this is an ordinary week, not a finding. */
const INCOME_DROP_PCT = 5;

export type FindingFigures = {
  currency: string;
  repairs: Pick<BusinessDataPack["repairs"], "overdueJobs" | "staleJobs" | "awaitingApproval" | "waitingForParts">;
  finance: Pick<
    BusinessDataPack["finance"],
    "overdueInvoices" | "overdueInvoicesTotal" | "overdueSupplierBills" | "payables" | "cashReceived" | "cashReceivedPrevToDate" | "cashMarginSignal"
  >;
  inventory: Pick<BusinessDataPack["inventory"], "lowStockParts">;
  /** Why no WhatsApp reaches a client now (lib/notifications/whatsapp-renewal), or nothing. */
  whatsAppTrouble?: string | null;
};

const ORDER: Finding["severity"][] = ["critical", "serious", "warning"];
const are = (n: number) => (n === 1 ? "is" : "are");
const have = (n: number) => (n === 1 ? "has" : "have");

/** Worst first. Within a level, the order written here: stopped messages, then money owed. */
export function businessFindings(
  { currency, repairs, finance, inventory, whatsAppTrouble }: FindingFigures,
  /** "December", when the figures are for a month that is over. */
  closedMonth?: string,
): Finding[] {
  const incomeDrop = finance.cashReceivedPrevToDate > 0 ? -pctChange(finance.cashReceived, finance.cashReceivedPrevToDate) : 0;
  const money = (n: number) => formatMoneyCompact(n, currency);
  const all: Array<Finding | null> = [
    // First: while it lasts no client hears that a job is ready or an invoice
    // is due. It once went unseen from September to November.
    whatsAppTrouble ? {
      key: "whatsapp-stopped", severity: "critical",
      text: `${whatsAppTrouble}.`,
      todo: "Clients may be missing messages. Fix this, and call the ones who are waiting to hear.",
      href: "/settings/notifications/whatsapp", linkLabel: "See WhatsApp settings",
    } : null,
    finance.overdueInvoices ? {
      key: "overdue-invoices", severity: "critical",
      text: `${plural(finance.overdueInvoices, "invoice")} ${are(finance.overdueInvoices)} overdue, ${money(finance.overdueInvoicesTotal)} in all.`,
      todo: "Ask for payment today, oldest and largest first.",
      href: "/documents/invoices?aging=overdue", linkLabel: "See overdue invoices",
    } : null,
    repairs.overdueJobs ? {
      key: "overdue-jobs", severity: "critical",
      text: `${plural(repairs.overdueJobs, "repair job")} ${are(repairs.overdueJobs)} past the promised time, or over 7 days old with no time promised.`,
      todo: "Check diagnosis, approvals and parts, or give the job to another technician.",
      href: "/jobs?overdue=1", linkLabel: "See overdue jobs",
    } : null,
    finance.cashMarginSignal < 0 ? {
      key: "more-out-than-in", severity: "critical",
      text: closedMonth
        ? `More money went out than came in during ${closedMonth}, once expenses, suppliers and outside repair costs are counted.`
        : "More money has gone out than come in this month, once expenses, suppliers and outside repair costs are counted.",
      always: true,
      todo: "Hold spending that can wait, or collect what is owed to you.",
      href: "/finance", linkLabel: "See the money",
    } : null,
    finance.overdueSupplierBills ? {
      key: "overdue-bills", severity: "serious",
      text: `${plural(finance.overdueSupplierBills, "supplier bill")} ${are(finance.overdueSupplierBills)} overdue. You owe ${money(finance.payables)} in all.`,
      todo: "Decide which bills to pay first.",
      href: "/inventory/supplier-bills?status=overdue", linkLabel: "See overdue bills",
    } : null,
    // The same days of last month, not the whole of it: against a full month,
    // every business looked down until the last week.
    incomeDrop >= INCOME_DROP_PCT ? {
      key: "income-down", severity: "serious",
      text: closedMonth
        ? `Money received in ${closedMonth} was ${incomeDrop.toFixed(0)}% less than the month before.`
        : `Money received is down ${incomeDrop.toFixed(0)}% on the same days last month.`,
      always: true,
      todo: "Check collections, shop sales and invoice payments.",
      href: "/finance", linkLabel: "See the money",
    } : null,
    repairs.staleJobs ? {
      key: "stale-jobs", severity: "warning",
      text: `${plural(repairs.staleJobs, "open job")} ${have(repairs.staleJobs)} not been updated for 3 days or more.`,
      todo: "Ask whoever has the job to add a note or move it on.",
      href: "/jobs", linkLabel: "See the jobs",
    } : null,
    repairs.awaitingApproval ? {
      key: "awaiting-approval", severity: "warning",
      text: `${plural(repairs.awaitingApproval, "job")} ${are(repairs.awaitingApproval)} waiting for the client to approve.`,
      todo: "Follow up before they go quiet.",
      href: "/jobs?status=AWAITING_APPROVAL", linkLabel: "See these jobs",
    } : null,
    repairs.waitingForParts ? {
      key: "waiting-for-parts", severity: "warning",
      text: `${plural(repairs.waitingForParts, "job")} ${are(repairs.waitingForParts)} waiting for parts.`,
      todo: "Check low stock and orders not yet received.",
      href: "/jobs?status=WAITING_FOR_PARTS", linkLabel: "See these jobs",
    } : null,
    inventory.lowStockParts ? {
      key: "low-stock", severity: "warning",
      text: `${plural(inventory.lowStockParts, "item")} ${are(inventory.lowStockParts)} at or below the reorder level.`,
      todo: "Order what you need most.",
      href: "/inventory?stock=low", linkLabel: "See low stock",
    } : null,
  ];
  return all
    .filter((f): f is Finding => f !== null)
    .sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
}

/** Whether the module is on and the page lets this person in. */
export function canReach(href: string, modules: Set<string>, viewer: { role: Role; permissions?: string[] }): boolean {
  const path = href.split("?")[0];
  const mod = HREF_MODULE[path];
  if (mod && !modules.has(mod)) return false;
  return PAGE_GUARDS[path] ? canOpenPage(path, viewer) : canFollow(href, viewer);
}

/**
 * What this person can act on. The state of the money is said even to a
 * business without the finance pages, only without the link to them.
 */
export function findingsFor(
  figures: FindingFigures,
  modules: Set<string>,
  viewer: { role: Role; permissions?: string[] },
  closedMonth?: string,
): Finding[] {
  return businessFindings(figures, closedMonth).flatMap((f) => {
    if (f.href && canReach(f.href, modules, viewer)) return [f];
    return f.always ? [{ ...f, href: null }] : [];
  });
}

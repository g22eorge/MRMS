import type { NotificationType } from "@prisma/client";

import { branchLimit } from "@/lib/branches/scope";
import { hrefModuleAllowed } from "@/lib/nav/href-module";
import { canFollow, PAGE_GUARDS, type LinkUser } from "@/lib/nav/page-guards";
import { canOpenPage } from "@/lib/nav/page-access";
import { can } from "@/lib/permissions";

/** The page for each kind that is not about one job. */
const PAGE_FOR: Partial<Record<NotificationType, string>> = {
  JOB_CREATED: "/jobs",
  JOB_OVERDUE: "/jobs?overdue=1",
  REPAIR_REQUEST_RECEIVED: "/intake",
  QUOTATION_ACCEPTED: "/documents/quotations",
  QUOTATION_REJECTED: "/documents/quotations",
  LEAD_WON: "/sales?tab=leads",
  LEAD_LOST: "/sales?tab=leads",
  LEAD_FOLLOW_UP: "/sales?tab=leads&overdue=1",
  PURCHASE_REQUEST_SUBMITTED: "/inventory/purchase-requests",
  PURCHASE_REQUEST_APPROVED: "/inventory/purchase-requests",
  PO_OVERDUE: "/inventory/purchase-orders?status=overdue",
  STOCK_LOW: "/inventory",
  STOCK_OUT: "/inventory",
  STOCK_RECEIVED: "/inventory/goods-received",
  STOCK_TRANSFER_UPDATED: "/inventory/transfers",
  STOCK_COUNT_APPROVED: "/inventory/stock-counts",
  FIELD_VISIT_COMPLETED: "/field?status=COMPLETED",
  CREDIT_NOTE_ISSUED: "/documents/credit-notes",
  REFUND_ISSUED: "/documents/refunds",
  PAYABLE_DUE: "/payables",
  PAYMENT_RECEIVED: "/documents/receipts",
  PAYOUT_GENERATED: "/payout-followups",
  COMPLAINT_RECEIVED: "/complaints",
  BILLING: "/settings/billing",
};

export type Recipient = LinkUser & { id: string; branchId?: string | null };

type JobRef = { id: string; assignedToId: string | null; branchId: string | null };

function admits(href: string, user: Recipient, modules: Set<string>): boolean {
  const path = href.split("?")[0];
  if (!hrefModuleAllowed(path, modules)) return false;
  return PAGE_GUARDS[path] ? canOpenPage(path, user) : canFollow(path, user);
}

/** The job page's own rule: app/(app)/jobs/[id]/page.tsx. */
function opensJob(job: JobRef, user: Recipient, modules: Set<string>): boolean {
  if (!modules.has("JOBS")) return false;
  const branch = branchLimit(user);
  if (branch && branch !== job.branchId) return false;
  const oversees = ["can_view_external_updates", "can_view_external_quotes"].some((p) => user.permissions?.includes(p)) || can.approveInvoices(user);
  const ownOnly = user.role === "TECHNICIAN_EXTERNAL" || (user.role === "TECHNICIAN_INTERNAL" && !oversees);
  return !ownOnly || job.assignedToId === user.id;
}

/** Where pressing a notification goes, or null when there is nowhere this person may go. */
export function notificationHref(
  n: { type: NotificationType; title?: string; message: string; job?: JobRef | null },
  user: Recipient,
  modules: Set<string>,
): string | null {
  if (n.type === "COMPLAINT_RECEIVED" && admits("/complaints", user, modules)) return "/complaints";
  if (n.job) {
    if (!opensJob(n.job, user, modules)) return null;
    // A WhatsApp reply is on the job's Messages tab, for those who have it.
    const reply = n.title?.startsWith("WhatsApp reply") && ["ADMIN", "OPS", "FRONT_DESK"].includes(user.role);
    return `/jobs/${n.job.id}${reply ? "?tab=messages" : ""}`;
  }
  const pages = [PAGE_FOR[n.type]];
  // Sales quotations are also listed under Sales, for a business without invoicing.
  if (n.type.startsWith("QUOTATION_")) pages.push("/sales?tab=quotations");
  const page = pages.find((p) => p && admits(p, user, modules));
  if (!page) return null;
  // A stock alert about one item carries its id in brackets, after its name.
  const part = page === "/inventory" ? [...n.message.matchAll(/\[(c[a-z0-9]{20,})\]/g)].at(-1)?.[1] : null;
  return part ? `/inventory/${part}` : page;
}

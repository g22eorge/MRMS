import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed, jobAmountOwed } from "@/lib/commercial/amount-owed";
import { COMMUNICATIONS_ROUTES } from "@/lib/communications/routes";
import { roundMoney, toBaseAmount } from "@/lib/currency";
import {
  LONG_STUCK_DAYS,
  longStuckBefore,
  needFilterWhere,
} from "@/lib/dashboard/needs-action-filters";
import type { Prisma } from "@prisma/client";
import { overdueJobWhere } from "@/lib/jobs/overdue";
import { prisma } from "@/lib/prisma";

import { alertStaysClosed, type MessagingAlert } from "./messaging-alert";
import { keepBranchLink } from "@/lib/reports/branch-view";

/**
 * Everything the "Needs action" card shows, grouped by what the reader will
 * do about it. Every query is scoped to the organisation; a group whose
 * module is switched off is not queried at all.
 *
 * Rows that link to the job list use the same conditions as its `?need=`
 * filter (lib/dashboard/needs-action-filters), so a row's number is the
 * number of jobs it opens.
 */

export type NeedSeverity = "crit" | "warn" | "info";

export type NeedRow = {
  key: string;
  label: string;
  /** Short line under the label; only shown when count > 0. */
  sub: string;
  count: number;
  /** Money involved, in base currency, for rows about money. */
  amount?: number;
  sev: NeedSeverity;
  href: string;
};

export type NeedGroup = { key: string; title: string; rows: NeedRow[] };

export { ALERT_DISMISS_COOKIE, type MessagingAlert } from "./messaging-alert";

export type NeedsActionData = {
  alert: MessagingAlert | null;
  groups: NeedGroup[];
  /** Distinct jobs behind the job rows (they overlap; this counts each once). */
  jobsNeedingAction: number;
};

const DAY_MS = 86_400_000;
const MESSAGE_WINDOW_DAYS = 7;
const LEAD_TERMINAL = ["WON", "LOST", "STALE"] as const;
const OPEN_COMPLAINT = ["RECEIVED", "ACKNOWLEDGED", "INVESTIGATING"] as const;

const daysSince = (date: Date | null | undefined, now: Date) =>
  date ? Math.max(0, Math.floor((now.getTime() - date.getTime()) / DAY_MS)) : 0;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Turn a provider error into the one thing to fix. The outbox already shows
 * every row; the dashboard only needs the reason sending is broken.
 *
 * WhatsApp failures are not counted (owner's decision 2026-12-04): many
 * organisations do not use WhatsApp, and a warning they cannot act on is noise.
 */
export function messagingCause(error: string | null | undefined): { title: string; href: string } {
  const e = String(error ?? "");
  if (/domain is not verified|domain.*verif/i.test(e)) return { title: "Email domain isn't verified", href: COMMUNICATIONS_ROUTES.outbox };
  return { title: "Messages are failing to send", href: COMMUNICATIONS_ROUTES.outbox };
}

export async function loadNeedsActionData(params: {
  orgId: string | null;
  baseCurrency: string;
  modules: Set<string>;
  now?: Date;
  /** `latestAt` of a warning the reader closed; hidden unless something failed since. */
  alertDismissedAt?: number | null;
  /** The branch condition (ADR-012), spread beside orgId on branch records. */
  branch?: { branchId?: string };
}): Promise<NeedsActionData> {
  const { orgId, baseCurrency, modules } = params;
  const branch = params.branch ?? {};
  const now = params.now ?? new Date();
  if (!orgId) return { alert: null, groups: [], jobsNeedingAction: 0 };

  const has = (m: string) => modules.has(m);
  const jobs = has("JOBS");
  const invoicing = has("INVOICING");
  const purchasing = has("PURCHASE_ORDERS");
  const inventory = has("INVENTORY");
  const sales = has("SALES");
  const complaints = has("COMPLAINTS");

  // "Overdue" (lib/jobs/overdue.ts): the same rule as the job list's overdue
  // filter, which this row opens.
  const stuck: Prisma.JobWhereInput = jobs ? await overdueJobWhere(prisma, { orgId, ...branch }, now) : {};
  const unassigned = needFilterWhere("unassigned", now);
  const uncontacted = needFilterWhere("uncontacted", now);
  const unpaid = needFilterWhere("unpaid", now);
  const none = <T,>(value: T) => Promise.resolve(value);

  const [
    stuckCount,
    stuckOldest,
    stuckLong,
    unassignedCount,
    uncontactedCount,
    awaitingApprovalCount,
    readyJobs,
    unpaidJobs,
    warrantyOpen,
    complaintsOpen,
    intakePending,
    jobsNeedingAction,
    issuedInvoices,
    acceptedQuotes,
    supplierBills,
    reorderRows,
    leadsDue,
    leadsNew,
    recentFailures,
  ] = await Promise.all([
    jobs ? prisma.job.count({ where: { orgId, ...branch, ...stuck } }) : none(0),
    jobs
      ? prisma.job.findFirst({ where: { orgId, ...branch, ...stuck }, orderBy: { receivedAt: "asc" }, select: { receivedAt: true } })
      : none(null),
    jobs ? prisma.job.count({ where: { orgId, ...branch, ...stuck, receivedAt: { lt: longStuckBefore(now) } } }) : none(0),
    jobs ? prisma.job.count({ where: { orgId, ...branch, ...unassigned } }) : none(0),
    jobs ? prisma.job.count({ where: { orgId, ...branch, ...uncontacted } }) : none(0),
    jobs ? prisma.job.count({ where: { orgId, ...branch, status: "AWAITING_APPROVAL" } }) : none(0),
    jobs
      ? prisma.job.findMany({
          where: { orgId, ...branch, status: "READY_FOR_PICKUP" },
          select: { id: true, clientBill: true, clientPaid: true, updatedAt: true },
          take: 500,
        })
      : none([] as { id: string; clientBill: number | null; clientPaid: boolean; updatedAt: Date }[]),
    jobs
      ? prisma.job.findMany({ where: { orgId, ...branch, ...unpaid }, select: { id: true, clientBill: true }, take: 1000 })
      : none([] as { id: string; clientBill: number | null }[]),
    jobs ? prisma.warrantyClaim.count({ where: { orgId, ...branch, status: "OPEN" } }) : none(0),
    complaints ? prisma.complaint.count({ where: { orgId, ...branch, status: { in: [...OPEN_COMPLAINT] } } }) : none(0),
    jobs
      ? prisma.repairRequest.count({ where: { orgId, ...branch, requestStatus: { in: ["PENDING_INTAKE", "PENDING_FRONT_DESK"] } } })
      : none(0),
    jobs
      ? prisma.job.count({
          where: {
            orgId,
            ...branch,
            OR: [stuck, unassigned, uncontacted, unpaid, { status: "AWAITING_APPROVAL" }, { status: "READY_FOR_PICKUP" }],
          },
        })
      : none(0),
    invoicing
      ? prisma.invoice.findMany({
          where: { orgId, ...branch, status: "ISSUED" },
          select: {
            dueDate: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true,
            creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
          },
          take: 5000,
        })
      : none([]),
    invoicing
      ? prisma.quotation.findMany({
          where: { orgId, ...branch, status: "ACCEPTED", convertedToInvoiceId: null },
          select: { totalAmount: true, currency: true, exchangeRateToBase: true },
          take: 1000,
        })
      : none([] as { totalAmount: number; currency: string; exchangeRateToBase: number | null }[]),
    purchasing
      ? prisma.supplierBill.findMany({
          where: { orgId, ...branch, status: { in: ["POSTED", "PART_PAID"] } },
          select: { totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, dueAt: true },
          take: 2000,
        })
      : none([] as { totalAmount: number; paidAmount: number; currency: string; exchangeRateToBase: number | null; dueAt: Date | null }[]),
    // A column-to-column comparison, which a Prisma where cannot express.
    inventory
      ? prisma.$queryRaw<{ n: number }[]>`
          SELECT count(*)::int AS n FROM "Part"
          WHERE "orgId" = ${orgId} AND "isActive" AND "reorderLevel" > 0 AND "qtyOnHand" <= "reorderLevel"`
      : none([{ n: 0 }]),
    sales
      ? prisma.lead.count({ where: { orgId, ...branch, status: { notIn: [...LEAD_TERMINAL] }, followUpAt: { lte: now } } })
      : none(0),
    sales ? prisma.lead.count({ where: { orgId, ...branch, status: "NEW" } }) : none(0),
    prisma.outboundMessage.findMany({
      where: {
        orgId,
        channel: { not: "WHATSAPP" },
        status: { in: ["FAILED", "DEAD"] },
        createdAt: { gte: new Date(now.getTime() - MESSAGE_WINDOW_DAYS * DAY_MS) },
      },
      select: { lastError: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
  ]);

  // ── Messaging: one warning with the cause, not a count of history ──
  let alert: MessagingAlert | null = null;
  const latestFailureAt = recentFailures[0]?.createdAt.getTime() ?? 0;
  const closed = alertStaysClosed(params.alertDismissedAt, latestFailureAt);
  if (recentFailures.length > 0 && !closed) {
    const tally = new Map<string, { title: string; href: string; n: number }>();
    for (const row of recentFailures) {
      const cause = messagingCause(row.lastError);
      const entry = tally.get(cause.title) ?? { ...cause, n: 0 };
      entry.n += 1;
      tally.set(cause.title, entry);
    }
    const top = [...tally.values()].sort((a, b) => b.n - a.n)[0];
    alert = {
      title: top.title,
      detail: `${plural(recentFailures.length, "message")} failed in the last ${MESSAGE_WINDOW_DAYS} days`,
      href: top.href,
      latestAt: latestFailureAt,
    };
  }

  // ── Money owed on jobs: the job's invoice after credits and payments when it
  // has one, otherwise the bill on the job ──
  const owedJobIds = [...unpaidJobs.map((j) => j.id), ...readyJobs.filter((j) => !j.clientPaid).map((j) => j.id)];
  const jobInvoices = owedJobIds.length
    ? await prisma.invoice.findMany({
        where: { orgId, jobId: { in: owedJobIds }, status: { not: "VOID" } },
        select: {
          jobId: true, status: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true,
          creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
        },
      })
    : [];
  // One rule (lib/commercial/amount-owed.ts): the issued invoice, else the bill.
  const invoiceByJob = new Map(jobInvoices.flatMap((inv) => (inv.jobId ? [[inv.jobId, inv] as const] : [])));
  const jobOwed = (job: { id: string; clientBill: number | null; clientPaid?: boolean }) =>
    jobAmountOwed({ clientBill: job.clientBill, clientPaid: job.clientPaid ?? false }, invoiceByJob.get(job.id), baseCurrency);
  const unpaidAmount = roundMoney(unpaidJobs.reduce((s, j) => s + jobOwed(j), 0), baseCurrency);
  const readyAmount = roundMoney(
    readyJobs.filter((j) => !j.clientPaid).reduce((s, j) => s + jobOwed(j), 0),
    baseCurrency,
  );

  // How long the oldest ready job has waited: when it became ready, from the
  // status history, falling back to its last update.
  let readyOldestDays = 0;
  if (readyJobs.length > 0) {
    const history = await prisma.jobStatusHistory.findMany({
      where: { orgId, jobId: { in: readyJobs.map((j) => j.id) }, toStatus: "READY_FOR_PICKUP" },
      select: { jobId: true, changedAt: true },
    });
    const readySince = new Map<string, Date>();
    for (const h of history) {
      const prev = readySince.get(h.jobId);
      if (!prev || h.changedAt > prev) readySince.set(h.jobId, h.changedAt);
    }
    readyOldestDays = Math.max(...readyJobs.map((j) => daysSince(readySince.get(j.id) ?? j.updatedAt, now)));
  }

  // ── Invoices: past due, and owed with no due date (which can never go overdue) ──
  let overdueInvCount = 0, overdueInvAmount = 0, noDueCount = 0, noDueAmount = 0;
  for (const inv of issuedInvoices) {
    const owed = documentOwed(inv, baseCurrency).base.owed;
    if (owed <= 0) continue;
    if (!inv.dueDate) {
      noDueCount += 1;
      noDueAmount += owed;
    } else if (now.getTime() - inv.dueDate.getTime() >= DAY_MS) {
      // A full day past due, as the invoice list's overdue filter counts it.
      overdueInvCount += 1;
      overdueInvAmount += owed;
    }
  }
  const acceptedAmount = roundMoney(
    acceptedQuotes.reduce(
      (s, q) => s + toBaseAmount({ amount: q.totalAmount, currency: q.currency, baseCurrency, exchangeRateToBase: q.exchangeRateToBase }),
      0,
    ),
    baseCurrency,
  );

  // ── Supplier bills ──
  let billsCount = 0, billsAmount = 0, billsOverdue = 0;
  for (const bill of supplierBills) {
    const balance = bill.totalAmount - bill.paidAmount;
    if (balance <= 0) continue;
    billsCount += 1;
    billsAmount += toBaseAmount({ amount: balance, currency: bill.currency, baseCurrency, exchangeRateToBase: bill.exchangeRateToBase });
    if (bill.dueAt && bill.dueAt < now) billsOverdue += 1;
  }
  const reorderCount = Number(reorderRows[0]?.n ?? 0);

  const stuckOldestDays = daysSince(stuckOldest?.receivedAt, now);

  const groups: NeedGroup[] = [];

  if (jobs || complaints) {
    const rows: NeedRow[] = [];
    if (jobs) {
      rows.push(
        {
          key: "stuck",
          label: "Overdue",
          sub: stuckLong > 0
            ? `Oldest ${stuckOldestDays} days · ${stuckLong} over ${LONG_STUCK_DAYS}, close or chase`
            : `Oldest ${stuckOldestDays} days`,
          count: stuckCount,
          sev: "crit",
          href: "/jobs?overdue=1",
        },
        { key: "unassigned", label: "No technician", sub: "Active, not assigned", count: unassignedCount, sev: "warn", href: "/jobs?need=unassigned" },
        { key: "uncontacted", label: "Client never updated", sub: "Active, no update sent", count: uncontactedCount, sev: "warn", href: "/jobs?need=uncontacted" },
        { key: "approval", label: "Quote not answered", sub: "Awaiting the client's approval", count: awaitingApprovalCount, sev: "warn", href: "/jobs?status=AWAITING_APPROVAL" },
        { key: "warranty", label: "Warranty claims", sub: "Open, client is back", count: warrantyOpen, sev: "crit", href: "/warranty?tab=open" },
      );
    }
    if (complaints) {
      rows.push({ key: "complaints", label: "Complaints", sub: "Not yet resolved", count: complaintsOpen, sev: "crit", href: "/complaints" });
    }
    if (jobs) {
      rows.push({ key: "intake", label: "Intake queue", sub: "Requests to book in", count: intakePending, sev: "warn", href: "/intake" });
    }
    groups.push({ key: "customers", title: "Customers waiting", rows });
  }

  {
    const rows: NeedRow[] = [];
    if (jobs) {
      rows.push({ key: "unpaid", label: "Completed, unpaid", sub: plural(unpaidJobs.length, "job"), count: unpaidJobs.length, amount: unpaidAmount, sev: "warn", href: "/jobs?need=unpaid" });
    }
    if (invoicing) {
      rows.push(
        {
          key: "overdue-invoices",
          label: "Overdue invoices",
          sub: noDueCount > 0
            ? `${plural(overdueInvCount, "invoice")} · ${noDueCount} more owed with no due date`
            : plural(overdueInvCount, "invoice"),
          count: overdueInvCount,
          amount: roundMoney(overdueInvAmount, baseCurrency),
          sev: "crit",
          href: "/documents/invoices?aging=overdue",
        },
        { key: "accepted-quotes", label: "Accepted, not invoiced", sub: plural(acceptedQuotes.length, "quotation"), count: acceptedQuotes.length, amount: acceptedAmount, sev: "warn", href: "/documents/quotations?status=accepted" },
      );
      // Shown on its own only when nothing is overdue, so the no-due-date
      // invoices are not lost when the overdue row is empty.
      if (overdueInvCount === 0 && noDueCount > 0) {
        rows.push({ key: "no-due-date", label: "Owed, no due date", sub: `${plural(noDueCount, "invoice")} · can never show as overdue`, count: noDueCount, amount: roundMoney(noDueAmount, baseCurrency), sev: "warn", href: "/documents/invoices?status=ISSUED" });
      }
    }
    if (jobs) {
      rows.push({ key: "ready", label: "Ready, not collected", sub: `${plural(readyJobs.length, "job")} · oldest ${readyOldestDays} days`, count: readyJobs.length, amount: readyAmount, sev: "info", href: "/jobs?status=READY_FOR_PICKUP" });
    }
    if (rows.length) groups.push({ key: "money-in", title: "Money to collect", rows });
  }

  if (purchasing || inventory) {
    const rows: NeedRow[] = [];
    if (purchasing) {
      rows.push({
        key: "supplier-bills",
        label: "Supplier bills to pay",
        sub: billsOverdue > 0 ? `${plural(billsCount, "bill")} · ${billsOverdue} past due` : plural(billsCount, "bill"),
        count: billsCount,
        amount: roundMoney(billsAmount, baseCurrency),
        sev: billsOverdue > 0 ? "crit" : "info",
        href: billsOverdue > 0 ? "/inventory/supplier-bills?status=overdue" : "/inventory/supplier-bills?sort=due",
      });
    }
    if (inventory) {
      rows.push({ key: "reorder", label: "Parts to reorder", sub: "At or below reorder level", count: reorderCount, sev: "warn", href: "/inventory?stock=low" });
    }
    groups.push({ key: "money-out", title: "Money out and stock", rows });
  }

  if (sales) {
    groups.push({
      key: "sales",
      title: "Sales",
      rows: [{
        key: "leads",
        label: "Lead follow-ups due",
        sub: leadsNew > 0 ? `${leadsNew} new leads not yet contacted` : "Follow-up date passed",
        count: leadsDue,
        sev: "warn",
        href: "/sales?overdue=1",
      }],
    });
  }

  // A row opening the Jobs list keeps the branch these counts cover (ADR-012).
  for (const group of groups) {
    group.rows = group.rows.map((row) => ({ ...row, href: keepBranchLink(row.href, branch) }));
  }
  return { alert, groups, jobsNeedingAction };
}

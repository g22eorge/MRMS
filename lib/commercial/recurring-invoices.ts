import { orgsWithModule } from "@/lib/module-where";
import type { InvoiceStatus } from "@prisma/client";

import { prisma, type TxClient } from "@/lib/prisma";
import { branchForNewRecord, type BranchActor } from "@/lib/branches/scope";
import { recordAudit } from "@/lib/audit/record";
import { DocumentLimitReached, claimDocument } from "@/lib/plan-limits";
import { nextDocumentNumber } from "@/lib/commercial/document-workflow";
import { advanceRecurringDate, type RecurringFrequency } from "@/lib/commercial/recurring-schedule";
import { normalizeCurrency, roundMoney } from "@/lib/currency";
import { computeVat } from "@/lib/commercial/vat";
import { getReferenceRate } from "@/lib/currency/reference-rate";
import { findRecentDuplicate } from "@/lib/dedup";
import { clientDisplayName } from "@/lib/client-name";
import { startOfMonthIn } from "@/lib/date-ranges";
import { loadOrgZone } from "@/lib/org-zone";
import { alertStaff } from "@/lib/notifications/staff-alerts";

/** Recurring invoices do not offer MONTH_END; anything else repeats monthly. */
const INVOICE_FREQUENCIES = ["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"] as const;

function invoiceFrequency(value: string): RecurringFrequency {
  return (INVOICE_FREQUENCIES as readonly string[]).includes(value) ? (value as RecurringFrequency) : "MONTHLY";
}

/** The first date on the invoice's own schedule that is after `now`. */
export function nextScheduledDate(from: Date, frequency: RecurringFrequency, now: Date): Date {
  let next = advanceRecurringDate(from, frequency);
  // A recurring invoice left due for months raises one invoice, not a backlog.
  for (let i = 0; i < 2000 && next.getTime() <= now.getTime(); i += 1) {
    next = advanceRecurringDate(next, frequency);
  }
  return next;
}

/**
 * The rate an invoice raised from a recurring invoice carries (owner
 * 2026-12-08, finding 28): the day's published rate when the daily job has a
 * fresh one, else the rate saved on the recurring invoice. In the home
 * currency there is no rate. With neither, the invoice waits in Settings >
 * Currencies for one, like any other record missing its rate.
 */
export async function recurringInvoiceRate(
  tx: TxClient,
  orgId: string,
  rec: { currency: string; exchangeRateToBase: number | null },
): Promise<number | null> {
  const org = await tx.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
  const home = normalizeCurrency(org?.baseCurrency, "UGX");
  if (normalizeCurrency(rec.currency, home) === home) return null;
  const published = await getReferenceRate(rec.currency, home);
  if (published && !published.stale) return published.rate;
  return rec.exchangeRateToBase ?? null;
}

export type RaiseRecurringInvoiceResult =
  | { raised: true; invoiceId: string; invoiceNumber: string; nextDueAt: Date }
  | { raised: false; reason: "not-found" | "duplicate" | "not-due" }
  /** The plan has no document left this month. The next date stays, so it is raised once there is room. */
  | { raised: false; reason: "plan-limit"; message: string };

/**
 * Raises one invoice from a recurring invoice and moves its next date on.
 * The only way a recurring invoice becomes an invoice: the "Raise the invoice
 * now" button and the daily job both come here.
 *
 * By hand (`scheduledFor` not given): the next date is counted from today, and
 * a second click within seconds raises nothing.
 *
 * By the daily job (`scheduledFor` is the next date the job read): the
 * recurring invoice is claimed first, by moving its next date on only if it is
 * still active, still ticked and still on that date. A run that loses the
 * claim raises nothing, so two runs at once cannot bill the client twice. The
 * next date stays on the invoice's own schedule.
 */
export async function raiseRecurringInvoice(input: {
  orgId: string;
  recurringId: string;
  /** Who pressed the button; none for the daily job. */
  actorUserId?: string | null;
  /** Kept for callers; the invoice now always takes the template's branch. */
  actor?: BranchActor;
  scheduledFor?: Date;
  now?: Date;
}): Promise<RaiseRecurringInvoiceResult> {
  const { orgId, recurringId, scheduledFor } = input;
  const now = input.now ?? new Date();

  const rec = await prisma.recurringInvoice.findFirst({
    where: { id: recurringId, orgId },
    include: { items: true },
  });
  if (!rec) return { raised: false, reason: "not-found" };

  // VAT when the template has it on, at the business's rate, added to each
  // line as a manual invoice does (owner 2026-12-08, finding 69).
  let vatRate = 0;
  if (rec.vatApplicable) {
    const branding = await prisma.documentBrandingSettings.findFirst({
      where: { OR: [{ id: orgId }, { orgId }] },
      select: { vatRatePercent: true },
    });
    vatRate = Math.max(0, Number(branding?.vatRatePercent ?? 18)) || 0;
  }
  const lineTaxes = rec.items.map((item) =>
    computeVat(item.lineTotal, { applicable: vatRate > 0, ratePercent: vatRate, inclusive: false }).vatAmount,
  );
  const subtotal = rec.items.reduce((s, item) => s + item.lineTotal, 0);
  const totalAmount = roundMoney(subtotal + lineTaxes.reduce((s, t) => s + t, 0), rec.currency);
  const frequency = invoiceFrequency(rec.frequency);
  const nextDueAt = scheduledFor
    ? nextScheduledDate(scheduledFor, frequency, now)
    : advanceRecurringDate(now, frequency);

  return prisma.$transaction(async (tx: TxClient): Promise<RaiseRecurringInvoiceResult> => {
    await claimDocument(tx, orgId);
    if (scheduledFor) {
      const claim = await tx.recurringInvoice.updateMany({
        where: { id: rec.id, orgId, isActive: true, autoIssue: true, nextDueAt: scheduledFor },
        data: { lastIssuedAt: now, nextDueAt },
      });
      if (claim.count === 0) return { raised: false, reason: "not-due" };
    } else {
      // Generating the same recurring invoice twice bills the client twice and
      // burns a document number. Inside the transaction so a racing second
      // request sees the first one's row.
      const dup = await findRecentDuplicate(tx.invoice, {
        orgId, clientId: rec.clientId, totalAmount, subject: rec.subject,
      });
      if (dup) return { raised: false, reason: "duplicate" };
    }

    const exchangeRateToBase = await recurringInvoiceRate(tx, orgId, rec);
    const invoiceNumber = await nextDocumentNumber(tx, "INV", "invoice", orgId);
    // The template's own branch (finding 69), whoever raises it.
    const branchId = await branchForNewRecord(tx, orgId, null, rec.branchId);
    const invoice = await tx.invoice.create({
      data: {
        orgId,
        branchId,
        clientId: rec.clientId,
        // Belongs to whoever set the recurring invoice up, whoever generates it.
        createdById: rec.createdById,
        invoiceType: rec.invoiceType,
        subject: rec.subject,
        invoiceNumber,
        currency: rec.currency,
        exchangeRateToBase,
        status: "ISSUED" as InvoiceStatus,
        totalAmount,
        notes: rec.notes ?? undefined,
        lines: {
          create: rec.items.map((item, i) => ({
            orgId,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discountAmount: item.discountAmount,
            taxAmount: lineTaxes[i] ?? 0,
            lineTotal: item.lineTotal,
          })),
        },
      },
    });

    if (!scheduledFor) {
      await tx.recurringInvoice.updateMany({
        where: { id: rec.id, orgId },
        data: { lastIssuedAt: now, nextDueAt },
      });
    }

    await recordAudit({
      orgId,
      entityType: "Invoice",
      entityId: invoice.id,
      action: "RECURRING_INVOICE_ISSUED",
      summary: scheduledFor
        ? `Issued ${invoiceNumber} from recurring template, by the daily job — ${rec.subject}`
        : `Issued ${invoiceNumber} from recurring template — ${rec.subject}`,
      actorUserId: input.actorUserId ?? null,
    }, tx);

    return { raised: true, invoiceId: invoice.id, invoiceNumber, nextDueAt };
  }).catch((error) => {
    if (error instanceof DocumentLimitReached) return { raised: false, reason: "plan-limit", message: error.message } as const;
    throw error;
  });
}

export type RecurringInvoiceRun = { due: number; raised: number; skipped: number; failed: number };

/**
 * The daily job for one business: raises every recurring invoice that is
 * active, ticked to raise by itself, and whose next date has come. One that
 * fails is logged and counted; the rest still run.
 */
export async function raiseDueRecurringInvoicesForOrg(orgId: string, now = new Date()): Promise<RecurringInvoiceRun> {
  const run: RecurringInvoiceRun = { due: 0, raised: 0, skipped: 0, failed: 0 };
  const due = await prisma.recurringInvoice.findMany({
    where: { orgId, org: orgsWithModule("INVOICING"), isActive: true, autoIssue: true, nextDueAt: { lte: now } },
    select: { id: true, nextDueAt: true, frequency: true, subject: true, branchId: true, client: { select: { fullName: true, organization: true } } },
    orderBy: { nextDueAt: "asc" },
  });
  run.due = due.length;
  const waiting: typeof due = [];
  for (const rec of due) {
    try {
      const result = await raiseRecurringInvoice({ orgId, recurringId: rec.id, scheduledFor: rec.nextDueAt, now });
      if (result.raised) run.raised += 1;
      else run.skipped += 1;
      if (!result.raised && result.reason === "plan-limit") waiting.push(rec);
    } catch (error) {
      console.error(`[recurring-invoices] raising ${rec.id} for org ${orgId} failed:`, error);
      run.failed += 1;
    }
  }
  await alertWaiting(orgId, waiting, now).catch((error) => {
    console.error(`[recurring-invoices] org ${orgId}: the waiting alert failed:`, error);
  });
  return run;
}

type Waiting = { id: string; nextDueAt: Date; frequency: string; subject: string; branchId: string; client: { fullName: string; organization: string | null } };

/**
 * Tells those who can see the plan that a recurring invoice is due but the
 * month's documents are used. Once for each due date, and again in each new
 * month it still waits; the audit entry is what remembers it.
 */
async function alertWaiting(orgId: string, waiting: Waiting[], now: Date): Promise<void> {
  if (waiting.length === 0) return;
  const monthStart = startOfMonthIn(now, await loadOrgZone(orgId));
  const action = "RECURRING_INVOICE_WAITING";
  const byBranch = new Map<string, Waiting[]>();
  for (const rec of waiting) {
    const told = await prisma.systemAuditEvent.findFirst({
      where: { orgId, entityType: "RecurringInvoice", entityId: rec.id, action, createdAt: { gte: rec.nextDueAt > monthStart ? rec.nextDueAt : monthStart } },
      select: { id: true },
    });
    if (!told) byBranch.set(rec.branchId, [...(byBranch.get(rec.branchId) ?? []), rec]);
  }
  for (const [branchId, recs] of byBranch) {
    const one = recs.length === 1;
    const names = recs.slice(0, 3).map((r) => `${clientDisplayName(r.client)} (${r.subject})`).join(", ");
    await alertStaff(orgId, {
      type: "BILLING",
      title: one ? "A recurring invoice is waiting" : `${recs.length} recurring invoices are waiting`,
      message: `${names}${recs.length > 3 ? ` and ${recs.length - 3} more` : ""}. Your plan's quotations and invoices for this month are used. ${one ? "It is" : "They are"} raised when there is room: next month, or after an upgrade.${
        recs.some((r) => r.frequency === "WEEKLY") ? " A weekly one is raised once, not for each week missed." : ""
      }`,
    }, { roles: ["ADMIN", "MANAGER", "FINANCE"], branchId });
    for (const rec of recs) {
      await recordAudit({ orgId, entityType: "RecurringInvoice", entityId: rec.id, action, summary: `Waiting: no quotations or invoices left this month (${rec.subject})` });
    }
  }
}

/** The daily job for every business. One business's failure never stops the rest. */
export async function raiseDueRecurringInvoices(now = new Date()): Promise<RecurringInvoiceRun & { organisations: number }> {
  // Only businesses with something due: walking every business made the run
  // grow with sign-ups rather than with work.
  const orgs = (
    await prisma.recurringInvoice.findMany({
      where: { isActive: true, autoIssue: true, nextDueAt: { lte: now } },
      select: { orgId: true },
      distinct: ["orgId"],
    })
  ).map((r) => ({ id: r.orgId }));
  const total = { due: 0, raised: 0, skipped: 0, failed: 0, organisations: orgs.length };
  for (const { id } of orgs) {
    try {
      const run = await raiseDueRecurringInvoicesForOrg(id, now);
      total.due += run.due;
      total.raised += run.raised;
      total.skipped += run.skipped;
      total.failed += run.failed;
    } catch (error) {
      console.error(`[recurring-invoices] org ${id} failed:`, error);
      total.failed += 1;
    }
  }
  return total;
}

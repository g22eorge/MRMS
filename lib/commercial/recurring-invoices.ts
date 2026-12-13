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

/** A due date, as the Recurring page shows it. */
const DATE_WORDS = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Recurring invoices do not offer MONTH_END; anything else repeats monthly. */
const INVOICE_FREQUENCIES = ["WEEKLY", "MONTHLY", "QUARTERLY", "ANNUAL"] as const;

const NOT_HELD = { heldSince: null, heldUntil: null };
const PRESSED_TWICE_MS = 10_000;
const LONGEST_GAP_MS = 7 * 86_400_000;

function invoiceFrequency(value: string): RecurringFrequency {
  return (INVOICE_FREQUENCIES as readonly string[]).includes(value) ? (value as RecurringFrequency) : "MONTHLY";
}

/** The first date on the invoice's own schedule that is after `now`. */
export function nextScheduledDate(from: Date, frequency: RecurringFrequency, now: Date): Date {
  let next = advanceRecurringDate(from, frequency);
  // Left due for months (a start date in the past, a pause) it raises one
  // invoice, not a backlog. One held by the plan's limit is stepped from the
  // day it was held instead, so each date it missed is raised.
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
  /** `owesMore`: it was held by the plan's limit and another date it missed is still to be raised. */
  | { raised: true; invoiceId: string; invoiceNumber: string; nextDueAt: Date; owesMore: boolean }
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
 *
 * Held by the plan's monthly limit: each date missed from `heldSince` to
 * `heldUntil`, the last day the limit refused it, is raised as its own invoice,
 * oldest first, with its date in the subject (owner, 2026-12-13). Raising one
 * by hand then takes the oldest. Dates after that were missed for another
 * reason (Invoicing switched off, the job not running) and raise one, as usual.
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
  const held = rec.heldSince && rec.isActive && rec.autoIssue && rec.nextDueAt <= now ? rec.heldSince : null;
  const dueDate = scheduledFor ?? (held ? rec.nextDueAt : undefined);
  const nextDueAt = dueDate
    ? nextScheduledDate(dueDate, frequency, held ?? now)
    : advanceRecurringDate(now, frequency);
  const stillHeld = held !== null && rec.heldUntil !== null && nextDueAt <= rec.heldUntil;
  const subject = held && dueDate ? `${rec.subject}, ${DATE_WORDS.format(dueDate)}` : rec.subject;

  return prisma.$transaction(async (tx: TxClient): Promise<RaiseRecurringInvoiceResult> => {
    await claimDocument(tx, orgId);
    // Pressed twice, or by two people: the second would be a different date's
    // invoice, or one with a different subject, so the check below misses it.
    if (!scheduledFor) {
      const justNow = await tx.recurringInvoice.count({ where: { id: rec.id, orgId, lastIssuedAt: { gte: new Date(now.getTime() - PRESSED_TWICE_MS) } } });
      if (justNow > 0) return { raised: false, reason: "duplicate" };
    }
    if (dueDate) {
      const claim = await tx.recurringInvoice.updateMany({
        where: { id: rec.id, orgId, isActive: true, autoIssue: true, nextDueAt: dueDate, heldSince: rec.heldSince },
        data: { lastIssuedAt: now, nextDueAt, ...(stillHeld ? {} : NOT_HELD) },
      });
      if (claim.count === 0) return { raised: false, reason: "not-due" };
    } else {
      // Generating the same recurring invoice twice bills the client twice and
      // burns a document number. Inside the transaction so a racing second
      // request sees the first one's row.
      const dup = await findRecentDuplicate(tx.invoice, {
        orgId, clientId: rec.clientId, totalAmount,
        // With or without the date a held one carries.
        OR: [{ subject: rec.subject }, { subject: { startsWith: `${rec.subject}, ` } }],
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
        subject,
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

    if (!dueDate) {
      await tx.recurringInvoice.updateMany({
        where: { id: rec.id, orgId },
        data: { lastIssuedAt: now, nextDueAt, ...NOT_HELD },
      });
    }

    await recordAudit({
      orgId,
      entityType: "Invoice",
      entityId: invoice.id,
      action: "RECURRING_INVOICE_ISSUED",
      summary: scheduledFor
        ? `Issued ${invoiceNumber} from recurring template, by the daily job — ${subject}`
        : `Issued ${invoiceNumber} from recurring template — ${subject}`,
      actorUserId: input.actorUserId ?? null,
    }, tx);

    return { raised: true, invoiceId: invoice.id, invoiceNumber, nextDueAt, owesMore: held !== null && nextDueAt <= now };
  }).catch(async (error) => {
    if (error instanceof DocumentLimitReached && scheduledFor) {
      // After a long gap (Invoicing switched off) the wait is not stretched
      // across it: the dates in the gap were not missed for want of room.
      const unbroken = !rec.heldUntil || now.getTime() - rec.heldUntil.getTime() <= LONGEST_GAP_MS;
      await prisma.recurringInvoice.updateMany({
        where: { id: rec.id, orgId, isActive: true, autoIssue: true, nextDueAt: scheduledFor, heldSince: rec.heldSince },
        data: { heldSince: rec.heldSince ?? now, heldUntil: unbroken ? now : rec.heldUntil },
      });
    }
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
  const waiting: typeof due = [];
  // Grows while it runs: one that was held comes back for its next missed date.
  for (let i = 0; i < due.length; i += 1) {
    const rec = due[i];
    try {
      const result = await raiseRecurringInvoice({ orgId, recurringId: rec.id, scheduledFor: rec.nextDueAt, now });
      if (result.raised) {
        run.raised += 1;
        if (result.owesMore) {
          // In date order among those still to do, so the oldest goes first.
          const at = due.findIndex((other, n) => n > i && other.nextDueAt > result.nextDueAt);
          due.splice(at === -1 ? due.length : at, 0, { ...rec, nextDueAt: result.nextDueAt });
        }
      } else run.skipped += 1;
      if (!result.raised && result.reason === "plan-limit") waiting.push(rec);
    } catch (error) {
      console.error(`[recurring-invoices] raising ${rec.id} for org ${orgId} failed:`, error);
      run.failed += 1;
    }
  }
  run.due = due.length;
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
        recs.some((r) => r.frequency === "WEEKLY") ? " A weekly one gets an invoice for each week it waits." : ""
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

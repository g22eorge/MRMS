import { OutboundMessageType } from "@prisma/client";
import { DEFAULT_PAYMENT_TERMS_DAYS, invoiceDueDate, paymentTermsDaysFor } from "@/lib/finance/invoice-due";

import { businessNameFor, signedBy } from "@/lib/notifications/client-words";
import { formatMoney } from "@/lib/currency";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed, type CreditedRow } from "@/lib/commercial/amount-owed";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import {
  customerPortalLink,
  resolveLinkedDocumentRecipient,
} from "@/lib/notifications/share-document";
import { startOfDay } from "@/lib/notifications/payment-reminder-schedule";
import { eatDateKey, formatEATDocDate } from "@/lib/date-eat";
import { approvedWording } from "@/lib/notifications/templates";
import { askedToStop } from "@/lib/notifications/whatsapp-opt-out";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { prisma } from "@/lib/prisma";

export type OverdueAgingBucket = "1-30" | "31-60" | "61+" | "all";

export type ReminderDispatchResult =
  | { ok: true; channel: "whatsapp" | "email"; invoiceId: string; invoiceNumber: string }
  | { ok: false; invoiceId: string; invoiceNumber?: string; error: string };

export type BulkReminderSummary = {
  sent: number;
  skipped: number;
  failed: number;
  errors: string[];
};

const invoiceReminderSelect = {
  id: true,
  invoiceNumber: true,
  issuedAt: true,
  dueDate: true,
  currency: true,
  totalAmount: true,
  paidAmount: true,
  exchangeRateToBase: true,
  creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
  status: true,
  job: {
    select: {
      id: true,
      client: { select: { fullName: true, phone: true, email: true, organization: true } },
    },
  },
  client: { select: { fullName: true, phone: true, email: true, organization: true } },
} as const;

type InvoiceReminderRow = {
  id: string;
  invoiceNumber: string;
  issuedAt: Date;
  dueDate: Date | null;
  currency: string | null;
  totalAmount: number;
  paidAmount: number;
  exchangeRateToBase: number | null;
  creditNotes: CreditedRow[];
  status: string;
  job: {
    id: string;
    client: { fullName: string; phone: string | null; email: string | null };
  } | null;
  client: { fullName: string; phone: string | null; email: string | null } | null;
};

export function computeInvoiceDaysOverdue(args: {
  dueDate: Date | null;
  issuedAt: Date;
  now?: Date;
  /** The business's days to pay, for an invoice with no due date (AK2a). */
  paymentTermsDays?: number;
}): number {
  const now = args.now ?? new Date();
  const due = invoiceDueDate(args, args.paymentTermsDays ?? DEFAULT_PAYMENT_TERMS_DAYS);
  return Math.floor((now.getTime() - due.getTime()) / 86400000);
}

export function matchesOverdueAgingBucket(daysOverdue: number, bucket: OverdueAgingBucket): boolean {
  if (daysOverdue <= 0) return false;
  if (bucket === "all") return true;
  if (bucket === "1-30") return daysOverdue >= 1 && daysOverdue <= 30;
  if (bucket === "31-60") return daysOverdue >= 31 && daysOverdue <= 60;
  return daysOverdue >= 61;
}

export function buildOverdueReminderMessages(args: {
  recipientName: string;
  invoiceNumber: string;
  balance: number;
  currency: string;
  daysOverdue: number;
  /** The customer's portal, when they have an account; otherwise no link. */
  portalUrl?: string | null;
}): { whatsappBody: string; emailSubject: string; emailBody: string } {
  const balanceLine = `Outstanding balance: ${formatMoney(args.balance, args.currency)}`;
  const overdueLine = `${args.daysOverdue} day${args.daysOverdue === 1 ? "" : "s"} overdue`;
  const pdfLine = args.portalUrl ? `\nView it in your portal: ${args.portalUrl}` : "";

  return {
    whatsappBody:
      `Hi ${args.recipientName}, friendly reminder: invoice ${args.invoiceNumber} is ${overdueLine}.\n` +
      `${balanceLine}${pdfLine}\n\nPlease arrange payment at your earliest convenience. Thank you.`,
    emailSubject: `Payment reminder: invoice ${args.invoiceNumber}`,
    emailBody:
      `Hi ${args.recipientName},\n\nThis is a friendly reminder that invoice ${args.invoiceNumber} is ${overdueLine}.\n\n` +
      `${balanceLine}${pdfLine}\n\nPlease arrange payment at your earliest convenience. Thank you.`,
  };
}

/** The same for an invoice that is not late yet: it says when it is due, and asks for nothing sooner. */
export function buildUpcomingReminderMessages(args: {
  recipientName: string;
  invoiceNumber: string;
  balance: number;
  currency: string;
  dueLabel: string;
  portalUrl?: string | null;
}): { whatsappBody: string; emailSubject: string; emailBody: string } {
  const body =
    `Hello ${args.recipientName},\n\nInvoice ${args.invoiceNumber} for ${formatMoney(args.balance, args.currency)} is due on ${args.dueLabel}.` +
    `${args.portalUrl ? `\nView it in your portal: ${args.portalUrl}` : ""}\n\nIf you have already paid, thank you, and please ignore this message.`;
  return { whatsappBody: body, emailSubject: `Invoice ${args.invoiceNumber} is due on ${args.dueLabel}`, emailBody: body };
}

/**
 * Only an issued invoice is chased. A DRAFT has not been sent to the customer
 * and is not owed; PAID and VOID have nothing to collect.
 */
export const REMINDABLE_INVOICE_STATUSES = ["ISSUED"] as const;

export function isRemindableInvoiceStatus(status: string | null | undefined): boolean {
  return (REMINDABLE_INVOICE_STATUSES as readonly string[]).includes(String(status ?? ""));
}

/** What is still owed, in the invoice's own currency, after credit notes. */
function outstandingBalance(invoice: InvoiceReminderRow, baseCurrency: string): number {
  return documentOwed(invoice, baseCurrency).doc.owed;
}

async function orgBaseCurrency(orgId: string): Promise<string> {
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
  return org?.baseCurrency ?? "UGX";
}

export async function dispatchOverdueInvoiceReminder(
  orgId: string,
  invoice: InvoiceReminderRow,
  actorUserId?: string,
  baseCurrency?: string,
  /** A person chose this one invoice: it may go before the due date, in words that say so. */
  options: { beforeDue?: boolean } = {},
): Promise<ReminderDispatchResult> {
  const balance = outstandingBalance(invoice, baseCurrency ?? (await orgBaseCurrency(orgId)));
  if (balance <= 0 || !isRemindableInvoiceStatus(invoice.status)) {
    return {
      ok: false,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      error: invoice.status === "DRAFT" ? "Invoice is a draft and has not been issued" : "Invoice is not outstanding",
    };
  }

  const paymentTermsDays = await paymentTermsDaysFor(orgId);
  // By the calendar, not by 24 hours: the day after the due day is late already.
  const dueAt = invoiceDueDate(invoice, paymentTermsDays);
  const beforeDue = eatDateKey(new Date()) <= eatDateKey(dueAt);
  const daysOverdue = Math.max(beforeDue ? 0 : 1, computeInvoiceDaysOverdue({ dueDate: invoice.dueDate, issuedAt: invoice.issuedAt, paymentTermsDays }));
  if (beforeDue && !options.beforeDue) {
    return {
      ok: false,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      error: "Invoice is not overdue",
    };
  }

  // One reminder an invoice a day, by hand or by the schedule (finding 67).
  const remindedToday = await prisma.outboundMessage.findFirst({
    where: {
      orgId,
      invoiceId: invoice.id,
      type: OutboundMessageType.INVOICE_REMINDER,
      status: { not: "PREVIEW" },
      createdAt: { gte: startOfDay(new Date()) },
    },
    select: { id: true },
  });
  if (remindedToday) {
    return { ok: false, invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber, error: "Already reminded today" };
  }

  const recipient = resolveLinkedDocumentRecipient({
    jobClient: invoice.job?.client ?? null,
    invoiceClient: invoice.client ?? null,
  });
  if (!recipient) {
    return {
      ok: false,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      error: "No client contact on invoice",
    };
  }

  const currency = invoice.currency ?? "UGX";
  const companyName = await businessNameFor(orgId);
  // Not the /api/... PDF: that only opens for someone signed in as staff.
  const portalUrl = await customerPortalLink(orgId, recipient);
  const dueLabel = formatEATDocDate(dueAt);
  const words = { recipientName: recipient.fullName, invoiceNumber: invoice.invoiceNumber, balance, currency, portalUrl };
  const copy = beforeDue
    ? buildUpcomingReminderMessages({ ...words, dueLabel })
    : buildOverdueReminderMessages({ ...words, daysOverdue });

  // Logged as an invoice reminder on the invoice, with no ladder rung, so the
  // automatic schedule's once-a-day check sees it and does not chase the same
  // client again that day (finding 67).
  // Someone who replied STOP on WhatsApp is reminded by email, or not at all.
  const stopped = await askedToStop(orgId, recipient.phone);
  let channel: "whatsapp" | "email" | null = null;
  if (recipient.phone && !stopped) {
    await sendMessage({
      channel: "WHATSAPP",
      orgId,
      jobId: invoice.job?.id,
      invoiceId: invoice.id,
      to: recipient.phone,
      type: OutboundMessageType.INVOICE_REMINDER,
      body: signedBy(copy.whatsappBody, companyName),
      ...(await approvedWording(orgId, beforeDue ? "PAYMENT_REMINDER_UPCOMING" : "PAYMENT_REMINDER_OVERDUE", {
        customerName: recipient.fullName,
        companyName,
        invoiceNumber: invoice.invoiceNumber,
        amount: formatMoney(balance, currency),
        dueDate: dueLabel,
      })),
    });
    channel = "whatsapp";
  } else if (recipient.email) {
    await sendMessage({
      channel: "EMAIL",
      orgId,
      jobId: invoice.job?.id,
      invoiceId: invoice.id,
      to: recipient.email,
      subject: copy.emailSubject,
      body: signedBy(copy.emailBody, companyName),
      type: OutboundMessageType.INVOICE_REMINDER,
    });
    channel = "email";
  } else {
    return {
      ok: false,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      error: stopped ? "The client replied STOP on WhatsApp and has no email. Call them." : "No phone or email for client",
    };
  }

  await writeSystemAuditEvent({
    orgId,
    actorUserId: actorUserId ?? null,
    entityType: "Invoice",
    entityId: invoice.id,
    action: beforeDue ? "PAYMENT_REMINDER_SENT" : "OVERDUE_REMINDER_SENT",
    summary: `${beforeDue ? "Reminder" : "Overdue reminder"} sent for ${invoice.invoiceNumber} via ${channel}`,
    after: { channel, daysOverdue, balance },
  }).catch(() => null);

  return {
    ok: true,
    channel,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
  };
}

export async function sendOverdueInvoiceReminder(params: {
  orgId: string;
  invoiceId: string;
  actorUserId?: string;
}): Promise<ReminderDispatchResult> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: params.invoiceId, orgId: params.orgId },
    select: invoiceReminderSelect,
  });
  if (!invoice) {
    return { ok: false, invoiceId: params.invoiceId, error: "Invoice not found" };
  }
  return dispatchOverdueInvoiceReminder(params.orgId, invoice, params.actorUserId, undefined, { beforeDue: true });
}

export type BucketReminderScope = {
  orgId: string;
  bucket: OverdueAgingBucket;
  /** Only this branch (ADR-012): the person's own, or the one picked on the list. */
  branchId?: string | null;
  /** Only invoices this person raised: set when they see only their own documents. */
  createdById?: string | null;
};

/** The invoices a bucket send looks at, capped as the send is. */
async function bucketCandidates(scope: BucketReminderScope) {
  const invoices = await prisma.invoice.findMany({
    where: {
      orgId: scope.orgId,
      ...(scope.branchId ? { branchId: scope.branchId } : {}),
      ...(scope.createdById ? { createdById: scope.createdById } : {}),
      status: { in: [...REMINDABLE_INVOICE_STATUSES] },
    },
    select: invoiceReminderSelect,
    orderBy: { issuedAt: "asc" },
    take: 200,
  });
  const baseCurrency = await orgBaseCurrency(scope.orgId);
  const paymentTermsDays = await paymentTermsDaysFor(scope.orgId);
  const reached = (invoice: (typeof invoices)[number]) =>
    outstandingBalance(invoice, baseCurrency) > 0 &&
    matchesOverdueAgingBucket(computeInvoiceDaysOverdue({ dueDate: invoice.dueDate, issuedAt: invoice.issuedAt, paymentTermsDays }), scope.bucket);
  return { invoices, baseCurrency, reached };
}

/**
 * How many invoices a bucket send would try to remind: the number for its
 * button, from the same query, branch, own-documents rule and cap as the send.
 */
export async function countOverdueInvoiceRemindersForBucket(scope: BucketReminderScope): Promise<number> {
  const { invoices, reached } = await bucketCandidates(scope);
  return invoices.filter(reached).length;
}

export async function sendOverdueInvoiceRemindersForBucket(params: BucketReminderScope & {
  actorUserId?: string;
}): Promise<BulkReminderSummary> {
  const { invoices, baseCurrency, reached } = await bucketCandidates(params);

  const summary: BulkReminderSummary = { sent: 0, skipped: 0, failed: 0, errors: [] };

  for (const invoice of invoices) {
    if (!reached(invoice)) {
      summary.skipped += 1;
      continue;
    }

    const result = await dispatchOverdueInvoiceReminder(params.orgId, invoice, params.actorUserId, baseCurrency);
    if (result.ok) {
      summary.sent += 1;
    } else {
      summary.failed += 1;
      if (summary.errors.length < 5) {
        summary.errors.push(`${invoice.invoiceNumber}: ${result.error}`);
      }
    }
  }

  return summary;
}

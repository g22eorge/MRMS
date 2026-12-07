import { OutboundMessageType } from "@prisma/client";

import { formatMoney } from "@/lib/currency";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed, type CreditedRow } from "@/lib/commercial/amount-owed";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import {
  customerPortalLink,
  resolveLinkedDocumentRecipient,
} from "@/lib/notifications/share-document";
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
}): number {
  const now = args.now ?? new Date();
  const dueOrIssued = args.dueDate ?? args.issuedAt;
  return Math.floor((now.getTime() - dueOrIssued.getTime()) / 86400000);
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
    emailSubject: `Payment reminder: Invoice ${args.invoiceNumber}`,
    emailBody:
      `Hi ${args.recipientName},\n\nThis is a friendly reminder that invoice ${args.invoiceNumber} is ${overdueLine}.\n\n` +
      `${balanceLine}${pdfLine}\n\nPlease arrange payment at your earliest convenience.\n\nThank you.`,
  };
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

  const daysOverdue = computeInvoiceDaysOverdue({
    dueDate: invoice.dueDate,
    issuedAt: invoice.issuedAt,
  });
  if (daysOverdue <= 0) {
    return {
      ok: false,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      error: "Invoice is not overdue",
    };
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
  // Not the /api/... PDF: that only opens for someone signed in as staff.
  const portalUrl = await customerPortalLink(orgId, recipient);
  const copy = buildOverdueReminderMessages({
    recipientName: recipient.fullName,
    invoiceNumber: invoice.invoiceNumber,
    balance,
    currency,
    daysOverdue,
    portalUrl,
  });

  let channel: "whatsapp" | "email" | null = null;
  if (recipient.phone) {
    await sendMessage({
      channel: "WHATSAPP",
      orgId,
      jobId: invoice.job?.id,
      to: recipient.phone,
      type: OutboundMessageType.JOB_STATUS_UPDATE,
      body: copy.whatsappBody,
    });
    channel = "whatsapp";
  } else if (recipient.email) {
    await sendMessage({
      channel: "EMAIL",
      orgId,
      jobId: invoice.job?.id,
      to: recipient.email,
      subject: copy.emailSubject,
      body: copy.emailBody,
      type: OutboundMessageType.JOB_STATUS_UPDATE,
    });
    channel = "email";
  } else {
    return {
      ok: false,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      error: "No phone or email for client",
    };
  }

  await writeSystemAuditEvent({
    orgId,
    actorUserId: actorUserId ?? null,
    entityType: "Invoice",
    entityId: invoice.id,
    action: "OVERDUE_REMINDER_SENT",
    summary: `Overdue reminder sent for ${invoice.invoiceNumber} via ${channel}`,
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
  return dispatchOverdueInvoiceReminder(params.orgId, invoice, params.actorUserId);
}

export async function sendOverdueInvoiceRemindersForBucket(params: {
  orgId: string;
  bucket: OverdueAgingBucket;
  actorUserId?: string;
  /** Only this branch (ADR-012): set for a person limited to one. */
  branchId?: string | null;
}): Promise<BulkReminderSummary> {
  const invoices = await prisma.invoice.findMany({
    where: {
      orgId: params.orgId,
      ...(params.branchId ? { branchId: params.branchId } : {}),
      status: { in: [...REMINDABLE_INVOICE_STATUSES] },
    },
    select: invoiceReminderSelect,
    orderBy: { issuedAt: "asc" },
    take: 200,
  });

  const summary: BulkReminderSummary = { sent: 0, skipped: 0, failed: 0, errors: [] };
  const baseCurrency = await orgBaseCurrency(params.orgId);

  for (const invoice of invoices) {
    const balance = outstandingBalance(invoice, baseCurrency);
    if (balance <= 0) {
      summary.skipped += 1;
      continue;
    }

    const daysOverdue = computeInvoiceDaysOverdue({
      dueDate: invoice.dueDate,
      issuedAt: invoice.issuedAt,
    });
    if (!matchesOverdueAgingBucket(daysOverdue, params.bucket)) {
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

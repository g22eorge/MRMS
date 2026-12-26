import { recordAudit } from "@/lib/audit/record";
import { loadDocTrade } from "@/lib/trades/org-trade";
import { OutboundMessageType } from "@prisma/client";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";

import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { businessNameFor, signedBy } from "@/lib/notifications/client-words";
import { formatEATDocDate, formatEATDocDateTime } from "@/lib/date-eat";
import { approvedWording } from "@/lib/notifications/templates";
import { getClientStatement } from "@/lib/commercial/statements";
import { sendMessage } from "@/lib/notifications/whatsapp-outbox";
import { renderDeliveryNotePdf, renderInvoicePdf, renderQuotationPdf } from "@/lib/pdf/document-renderers";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { creditNoteParent } from "@/lib/commercial/credit-note-parent";
import { legacyReceiptReference, refundDisplayNumber } from "@/lib/commercial/legacy-references";
import { refundableOnCreditNotes } from "@/lib/commercial/refundable";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { linkOriginForOrg } from "@/lib/org-links";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { generateInvoiceBuffer } from "@/lib/pdf/generate-invoice";
import { generateQuotationBuffer } from "@/lib/pdf/generate-quotation";
import { generateStatementBuffer } from "@/lib/pdf/generate-statement";
import type { EagleInfoLineItem } from "@/lib/pdf/EagleInfoDocument";
import { clientContactName } from "@/lib/client-name";
import { creditNoteTerms } from "@/lib/quote-terms";

export type DocumentShareChannel = "whatsapp" | "email";

export type DocumentRecipient = {
  fullName: string;
  phone: string | null;
  email: string | null;
};

/** Prefer job-linked client, then invoice client, then sale client, then credit-note sale client. */
export function resolveLinkedDocumentRecipient(sources: {
  jobClient?: DocumentRecipient | null;
  invoiceClient?: DocumentRecipient | null;
  saleClient?: DocumentRecipient | null;
  creditNoteSaleClient?: DocumentRecipient | null;
}): DocumentRecipient | null {
  return (
    sources.jobClient ??
    sources.invoiceClient ??
    sources.saleClient ??
    sources.creditNoteSaleClient ??
    null
  );
}

export function documentPdfUrl(path: string, orgId?: string): string {
  const base = linkOriginForOrg(orgId) || "http://localhost:3000";
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Where to send a customer for a document.
 *
 * NOT an /api/... path: every document PDF route is behind requireOrgSession,
 * so a customer clicking one lands on a staff login screen. The portal is the
 * only place they can authenticate and read their own documents.
 */
function portalDocumentsUrl(orgId: string): string {
  return documentPdfUrl("/portal/documents", orgId);
}

/**
 * A link a customer can actually open: their portal, when they have an active
 * portal account (matched by email or phone). Null otherwise, so a message says
 * nothing rather than pointing at a /api/... PDF that only opens for staff.
 */
export async function customerPortalLink(orgId: string, recipient: Pick<DocumentRecipient, "email" | "phone">): Promise<string | null> {
  const or = [
    recipient.email ? { email: recipient.email } : null,
    recipient.phone ? { phone: recipient.phone } : null,
  ].filter((c): c is { email: string } | { phone: string } => c !== null);
  if (or.length === 0) return null;
  const account = await prisma.portalUser
    .findFirst({ where: { orgId, isActive: true, OR: or }, select: { id: true } })
    .catch(() => null);
  return account ? portalDocumentsUrl(orgId) : null;
}

const DEFAULT_BRANDING = {
  companyName: "",
  companyTagline: null as string | null,
  companyAddressLine1: "",
  companyAddressLine2: "",
  companyContacts: "",
  companyEmail: null as string | null,
  companyWebsite: null as string | null,
  companyTaxId: null as string | null,
  paymentInstructions: null as string | null,
  termsText: "",
  footerText: null as string | null,
} as const;

/**
 * Send a pre-rendered PDF buffer as a WhatsApp document or email attachment.
 * The outbox writes the row and sends the file once: the PDF is built in
 * memory and not stored, so a failure is final and the person resends from
 * the document.
 */
async function sendDocumentAsPDF(params: {
  orgId: string;
  channel: DocumentShareChannel;
  recipient: DocumentRecipient;
  buffer: Buffer;
  filename: string;
  caption: string;
  /** The email subject: what the document is, not the WhatsApp caption. */
  subject: string;
  jobId?: string | null;
  /** The approved WhatsApp message this document goes with, and its values. */
  approved?: { key: string; variables: Record<string, string> };
  /** A monthly statement: whose it is and for which month, so it goes once. */
  clientId?: string;
  reminderStage?: string;
}): Promise<boolean> {
  const to = params.channel === "whatsapp" ? params.recipient.phone : params.recipient.email;
  if (!to) return false;
  const body = signedBy(params.caption, await businessNameFor(params.orgId));
  const common = {
    orgId: params.orgId,
    to,
    type: OutboundMessageType.JOB_STATUS_UPDATE,
    jobId: params.jobId ?? undefined,
    clientId: params.clientId,
    reminderStage: params.reminderStage,
    attachment: { file: { filename: params.filename, content: params.buffer } },
  };
  const wording = params.approved && params.channel === "whatsapp"
    ? await approvedWording(params.orgId, params.approved.key, params.approved.variables)
    : null;
  const result = await sendMessage(
    params.channel === "whatsapp"
      ? { channel: "WHATSAPP", ...common, body, ...wording }
      : { channel: "EMAIL", ...common, subject: params.subject, body },
  ).catch(() => null);
  return result?.status === "SENT";
}

/** Resolve the staff name/role/userId for PDF branding and audit stamping. */
async function getStaffInfo(orgId: string): Promise<{ name: string; role: string; userId: string }> {
  try {
    const { user } = await requireOrgSession();
    return {
      name: user.name ?? user.email ?? "Staff",
      role: String(user.role),
      userId: user.id,
    };
  } catch {
    return { name: "Staff", role: "STAFF", userId: "" };
  }
}

async function renderInvoicePDF(
  invoice: { id: string; job: { id: string } | null },
  orgId: string,
  staff: { name: string; role: string; userId: string },
): Promise<Buffer | null> {
  // A repair invoice renders as the job's invoice; any other invoice as the
  // invoice itself, the same document Documents downloads. This used to give
  // up on every invoice not linked to a job, so those could not be sent.
  if (!invoice.job?.id) {
    const result = await renderInvoicePdf(orgId, invoice.id);
    return result.ok ? result.buffer : null;
  }
  const result = await generateInvoiceBuffer(invoice.job.id, staff.name, staff.role, orgId);
  return result.ok ? result.buffer : null;
}

async function renderQuotationPDF(
  quotation: { id: string; job: { id: string } | null },
  orgId: string,
  staff: { name: string; role: string; userId: string },
): Promise<Buffer | null> {
  // As for invoices: a quotation not linked to a job is sent as itself.
  if (!quotation.job?.id) {
    const result = await renderQuotationPdf(orgId, quotation.id);
    return result.ok ? result.buffer : null;
  }
  const result = await generateQuotationBuffer(quotation.job.id, staff.name, staff.role, orgId);
  return result.ok ? result.buffer : null;
}

async function renderStatementPDF(
  orgId: string,
  clientId: string,
  baseCurrency: string,
): Promise<Buffer | null> {
  const result = await generateStatementBuffer(orgId, clientId, baseCurrency);
  return result.ok ? result.buffer : null;
}

async function renderReceiptPDF(
  orgId: string,
  payment: {
    id: string;
    amount: number;
    currency: string | null;
    method: string | null;
    reference: string | null;
    receivedAt: Date | null;
    createdBy: { name: string | null } | null;
    sale: {
      id: string;
      saleNumber: string;
      totalAmount: number;
      paidAmount: number | null;
      subtotal: number;
      discountAmount: number | null;
      vatAmount: number | null;
      taxApplicable: boolean | null;
      client: { fullName: string | null; organization: string | null; phone: string | null; address: string | null; accountNumber: string | null };
      items: { description: string; quantity: number; unitPrice: number; lineTotal: number }[];
    } | null;
    invoice: {
      id: string;
      invoiceNumber: string;
      customerName?: string | null;
      totalAmount: number;
      paidAmount: number | null;
      lines: { description: string; quantity: number; unitPrice: number; lineTotal: number; taxAmount: number | null }[];
      job: { id: string; jobNumber: string; client: { fullName: string | null; organization: string | null; phone: string | null; address: string | null; accountNumber: string | null } } | null;
      client: { fullName: string | null; organization: string | null; phone: string | null; address: string | null; accountNumber: string | null };
    } | null;
  },
): Promise<Buffer | null> {
  try {
    const { PaymentReceiptDocument } = await import("@/lib/pdf/PaymentReceiptDocument");
    const { amountInWords } = await import("@/lib/amount-in-words");
    const [brandingRaw, logoUrl] = await Promise.all([
      getDocumentBrandingSettings(orgId).catch(() => null),
      resolveInvoiceLogo(orgId).catch(() => undefined),
    ]);
    const branding = { ...(brandingRaw ?? DEFAULT_BRANDING), companyLogoUrl: logoUrl ?? null };
    const receipt = await prisma.receipt.findFirst({
      where: { orgId, paymentId: payment.id },
      select: { receiptNumber: true },
    });
    const currency = normalizeCurrency(payment.currency ?? "", "");
    const docTrade = await loadDocTrade(orgId);
    const forLabel = payment.invoice?.job?.jobNumber
      ? `${docTrade.job} ${payment.invoice.job.jobNumber} (${payment.invoice.invoiceNumber})`
      : payment.sale?.saleNumber
        ? `Sale ${payment.sale.saleNumber}`
        : payment.invoice?.invoiceNumber
          ? `Invoice ${payment.invoice.invoiceNumber}`
          : "Payment";
    const clientName = payment.invoice?.customerName?.trim()
      || (payment.invoice?.job?.client?.fullName
      ?? payment.invoice?.client?.fullName
      ?? payment.sale?.client?.fullName
      ?? null);
    const clientOrganization = payment.invoice?.customerName?.trim() ? null : payment.invoice?.job?.client?.organization
      ?? payment.invoice?.client?.organization
      ?? payment.sale?.client?.organization
      ?? null;
    const clientPhone = payment.invoice?.job?.client?.phone
      ?? payment.invoice?.client?.phone
      ?? payment.sale?.client?.phone
      ?? null;
    const clientAddress = payment.invoice?.job?.client?.address
      ?? payment.invoice?.client?.address
      ?? payment.sale?.client?.address
      ?? null;
    const clientAccountNumber = payment.invoice?.job?.client?.accountNumber
      ?? payment.invoice?.client?.accountNumber
      ?? payment.sale?.client?.accountNumber
      ?? null;
    const docTotal = payment.invoice?.totalAmount ?? payment.sale?.totalAmount ?? null;
    const docPaid = payment.invoice?.paidAmount ?? payment.sale?.paidAmount ?? null;
    const docBalance = docTotal != null && docPaid != null ? Math.max(0, docTotal - docPaid) : null;
    const sourceLines = payment.invoice?.lines?.length
      ? payment.invoice.lines
      : payment.sale?.items?.length
        ? payment.sale.items
        : [];
    const lineItems = sourceLines.map((l) => ({
      name: l.description,
      quantity: l.quantity,
      rate: formatMoney(l.unitPrice, currency),
      amount: formatMoney(l.lineTotal, currency),
    }));
    const money = (v: number | null | undefined) =>
      v != null && v !== 0 ? formatMoney(v, currency) : null;
    let subtotalLabel: string | null = null;
    let discountLabel: string | null = null;
    let vatLabel: string | null = null;
    if (payment.invoice) {
      const sub = payment.invoice.lines.reduce((s, l) => s + l.lineTotal, 0);
      const tax = payment.invoice.lines.reduce((s, l) => s + (l.taxAmount ?? 0), 0);
      subtotalLabel = formatMoney(sub, currency);
      vatLabel = money(tax);
    } else if (payment.sale) {
      subtotalLabel = formatMoney(payment.sale.subtotal, currency);
      discountLabel = money(payment.sale.discountAmount);
      vatLabel = payment.sale.taxApplicable ? money(payment.sale.vatAmount) : null;
    }
    const element = createElement(PaymentReceiptDocument as never, {
      tradeTerms: docTrade.terms,
      branding: { ...branding, companyLogoUrl: logoUrl ?? null },
      receiptNumber: receipt?.receiptNumber ?? legacyReceiptReference(payment.id),
      receivedAt: (payment.receivedAt ? formatEATDocDateTime(payment.receivedAt) : ""),
      method: payment.method ? payment.method.replaceAll("_", " ") : "Payment",
      reference: payment.reference ?? null,
      amountLabel: formatMoney(payment.amount, currency),
      paidLabel: docPaid != null ? formatMoney(docPaid, currency) : null,
      balanceLabel: docBalance != null ? formatMoney(docBalance, currency) : null,
      forLabel,
      receivedBy: payment.createdBy?.name ?? "Staff",
      clientName,
      clientOrganization,
      clientPhone,
      clientAddress,
      clientAccountNumber,
      lineItems,
      docTotalLabel: docTotal != null ? formatMoney(docTotal, currency) : null,
      subtotalLabel,
      discountLabel,
      vatLabel,
      amountWords: amountInWords(payment.amount, currency),
    });
    const pdf = await renderToBuffer(element as never);
    return Buffer.from(pdf);
  } catch {
    return null;
  }
}

async function renderCreditNotePDF(
  orgId: string,
  creditNote: {
    id: string;
    creditNoteNumber: string;
    currency: string | null;
    totalAmount: number;
    issuedAt: Date | null;
    reason: string | null;
    itemsReceivedBackAt: Date | null;
    itemsReceivedBackNote: string | null;
    sale: {
      saleNumber: string | null;
      client: { fullName: string | null; phone: string | null; email: string | null; organization: string | null; address: string | null; accountNumber: string | null } | null;
    } | null;
    invoice: {
      invoiceNumber: string | null;
      client: { fullName: string | null; phone: string | null; email: string | null; organization: string | null; address: string | null; accountNumber: string | null } | null;
      job: { jobNumber: string | null; client: { fullName: string | null; phone: string | null; email: string | null; organization: string | null; address: string | null; accountNumber: string | null } | null } | null;
    } | null;
    items: { description: string; quantity: number; unitPrice: number; lineTotal: number }[];
    refunds: { amount: number }[];
    exchangeRateToBase: number | null;
    invoiceId: string | null;
    saleId: string | null;
  },
): Promise<Buffer | null> {
  try {
    const { EagleInfoDocument } = await import("@/lib/pdf/EagleInfoDocument");
    const [brandingRaw, logoUrl] = await Promise.all([
      getDocumentBrandingSettings(orgId).catch(() => null),
      resolveInvoiceLogo(orgId).catch(() => undefined),
    ]);
    const branding = { ...(brandingRaw ?? DEFAULT_BRANDING), companyLogoUrl: logoUrl ?? null };
    const address = [branding.companyAddressLine1, branding.companyAddressLine2].filter(Boolean).join("\n");
    const currency = creditNote.currency ?? "";
    const parent = creditNoteParent(creditNote as any);
    const refundedTotal = creditNote.refunds.reduce((sum, r) => sum + r.amount, 0);
    // Credit still to hand back in cash: none on a write-off of an unpaid invoice.
    const org = await prisma.organization.findFirst({ where: { id: orgId }, select: { baseCurrency: true } });
    const outstandingCredit =
      (await refundableOnCreditNotes({ orgId, baseCurrency: org?.baseCurrency ?? (currency || "UGX"), creditNotes: [creditNote] })).get(creditNote.id) ?? 0;
    const lineItems: EagleInfoLineItem[] = creditNote.items.length > 0
      ? creditNote.items.map((item) => ({
          name: item.description,
          quantity: item.quantity,
          rate: formatMoney(item.unitPrice, currency),
          amount: formatMoney(item.lineTotal, currency),
        }))
      : [{
          name: creditNote.reason ?? "Credit adjustment",
          quantity: 1,
          rate: formatMoney(creditNote.totalAmount, currency),
          amount: formatMoney(creditNote.totalAmount, currency),
        }];
    const docElement = createElement(EagleInfoDocument as never, {
      companyName: branding.companyName,
      companyAddress: address,
      companyPhone: branding.companyContacts || null,
      companyEmail: branding.companyEmail || null,
      companyWebsite: branding.companyWebsite || null,
      companyLogoUrl: logoUrl || null,
      docTitle: "Credit note",
      docNumber: creditNote.creditNoteNumber,
      docDate: creditNote.issuedAt ? formatEATDocDate(creditNote.issuedAt) : "",
      termsLabel: "Type",
      terms: "Sales return / adjustment",
      dueDate: null,
      clientName: parent.clientName,
      clientAttn: clientContactName(parent.client),
      clientEmail: parent.client?.email ?? null,
      clientPhone: parent.client?.phone ?? null,
      clientAddress: parent.client?.address ?? null,
      clientAccountNumber: parent.client?.accountNumber ?? null,
      clientLocation: null,
      lineItems,
      subTotal: formatMoney(creditNote.totalAmount, currency),
      headlineLabel: "Credit issued",
      headlineAmount: formatMoney(creditNote.totalAmount, currency),
      totalLabel: "Credit total",
      totalAmount: formatMoney(creditNote.totalAmount, currency),
      paymentMade: formatMoney(refundedTotal, currency),
      paymentMadeLabel: "Refunded",
      balanceDueLabel: "Credit remaining",
      balanceDue: formatMoney(outstandingCredit, currency),
      notes: [
        parent.label || null,
        creditNote.reason ? `Reason: ${creditNote.reason}` : null,
        creditNote.itemsReceivedBackAt ? `Items received back: ${formatEATDocDate(creditNote.itemsReceivedBackAt)}` : "Items return pending",
        creditNote.itemsReceivedBackNote ? `Return note: ${creditNote.itemsReceivedBackNote}` : null,
      ].filter(Boolean).join("\n"),
      paymentTo: null,
      termsText: creditNoteTerms(branding.termsText),
    });
    const pdf = await renderToBuffer(docElement as never);
    return Buffer.from(pdf);
  } catch {
    return null;
  }
}

async function renderRefundPDF(
  orgId: string,
  refund: {
    id: string;
    refundNumber: string | null;
    amount: number;
    currency: string | null;
    invoice: {
      invoiceNumber: string | null;
      job: { jobNumber: string | null } | null;
    } | null;
    sale: { saleNumber: string | null } | null;
    creditNote: { creditNoteNumber: string | null } | null;
  },
): Promise<Buffer | null> {
  try {
    const { EagleInfoDocument } = await import("@/lib/pdf/EagleInfoDocument");
    const [brandingRaw, logoUrl] = await Promise.all([
      getDocumentBrandingSettings(orgId).catch(() => null),
      resolveInvoiceLogo(orgId).catch(() => undefined),
    ]);
    const branding = { ...(brandingRaw ?? DEFAULT_BRANDING), companyLogoUrl: logoUrl ?? null };
    const address = [branding.companyAddressLine1, branding.companyAddressLine2].filter(Boolean).join("\n");
    const currency = refund.currency ?? "";
    const source =
      refund.invoice?.invoiceNumber ??
      refund.sale?.saleNumber ??
      refund.creditNote?.creditNoteNumber ??
      "refund";
    const docElement = createElement(EagleInfoDocument as never, {
      companyName: branding.companyName,
      companyAddress: address,
      companyPhone: branding.companyContacts || null,
      companyEmail: branding.companyEmail || null,
      companyWebsite: branding.companyWebsite || null,
      companyLogoUrl: logoUrl || null,
      docTitle: "Refund",
      docNumber: refundDisplayNumber(refund),
      docDate: "",
      terms: null,
      dueDate: null,
      clientName: null,
      clientAttn: null,
      clientEmail: null,
      clientPhone: null,
      clientAddress: null,
      clientAccountNumber: null,
      clientLocation: null,
      lineItems: [{
        name: `Refund for ${source}`,
        quantity: 1,
        rate: formatMoney(refund.amount, currency),
        amount: formatMoney(refund.amount, currency),
      }],
      subTotal: formatMoney(refund.amount, currency),
      headlineLabel: "Refund amount",
      headlineAmount: formatMoney(refund.amount, currency),
      totalLabel: "Total refunded",
      totalAmount: formatMoney(refund.amount, currency),
      paymentMade: null,
      balanceDue: formatMoney(0, currency),
      showBalance: false,
      notes: [`Refund document for ${source}`],
      paymentTo: null,
      // As the refund PDF route prints: not the quotation terms from Branding.
      termsText: "Refund issued and recorded in the finance ledger.",
    });
    const pdf = await renderToBuffer(docElement as never);
    return Buffer.from(pdf);
  } catch {
    return null;
  }
}

async function renderDeliveryNotePDF(orgId: string, note: { id: string }): Promise<Buffer | null> {
  // The same delivery note the download gives. The copy built here had no
  // date, no items and none of the delivery details.
  const result = await renderDeliveryNotePdf(orgId, note.id).catch(() => null);
  return result?.ok ? result.buffer : null;
}

async function dispatchDocumentShare(params: {
  orgId: string;
  channel: DocumentShareChannel;
  jobId?: string | null;
  clientId?: string | null;
  reminderStage?: string | null;
  recipient: DocumentRecipient;
  whatsappBody: string;
  emailSubject: string;
  emailBody: string;
  /** Defaults to JOB_STATUS_UPDATE, which is what the job-linked shares use. */
  type?: OutboundMessageType;
}): Promise<boolean> {
  const messageType = params.type ?? OutboundMessageType.JOB_STATUS_UPDATE;
  const companyName = await businessNameFor(params.orgId);

  // sendMessage writes the row and delivers it now. A provider failure is not
  // a failure of the share: the row carries the error and the sweep retries it.
  if (params.channel === "whatsapp") {
    if (!params.recipient.phone) return false;
    await sendMessage({
      channel: "WHATSAPP",
      orgId: params.orgId,
      jobId: params.jobId ?? undefined,
      clientId: params.clientId ?? undefined,
      reminderStage: params.reminderStage ?? undefined,
      to: params.recipient.phone,
      type: messageType,
      body: signedBy(params.whatsappBody, companyName),
    });
    return true;
  }

  if (!params.recipient.email) return false;
  await sendMessage({
    channel: "EMAIL",
    orgId: params.orgId,
    jobId: params.jobId ?? undefined,
    clientId: params.clientId ?? undefined,
    reminderStage: params.reminderStage ?? undefined,
    to: params.recipient.email,
    subject: params.emailSubject,
    body: signedBy(params.emailBody, companyName),
    type: messageType,
  });
  return true;
}

const invoiceClientSelect = {
  fullName: true,
  phone: true,
  email: true,
  organization: true,
} as const;

const linkedInvoiceSelect = {
  invoiceNumber: true,
  customerName: true,
  job: {
    select: {
      id: true,
      jobNumber: true,
      client: { select: invoiceClientSelect },
    },
  },
  client: { select: invoiceClientSelect },
} as const;

const linkedSaleSelect = {
  saleNumber: true,
  client: { select: invoiceClientSelect },
} as const;

export async function shareReceiptDocument(params: {
  orgId: string;
  paymentId: string;
  channel: DocumentShareChannel;
}): Promise<boolean> {
  const payment = await prisma.payment.findFirst({
    where: { id: params.paymentId, orgId: params.orgId },
    select: {
      id: true,
      amount: true,
      currency: true,
      method: true,
      reference: true,
      receivedAt: true,
      createdBy: { select: { name: true } },
      sale: {
        select: {
          id: true, saleNumber: true, totalAmount: true, paidAmount: true,
          subtotal: true, discountAmount: true, vatAmount: true, taxApplicable: true,
          client: { select: { fullName: true, phone: true, email: true, organization: true, address: true, accountNumber: true } },
          items: {
            select: { description: true, quantity: true, unitPrice: true, lineTotal: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
      invoice: {
        select: {
          id: true, invoiceNumber: true, customerName: true, totalAmount: true, paidAmount: true,
          lines: {
            select: { description: true, quantity: true, unitPrice: true, lineTotal: true, taxAmount: true },
            orderBy: { createdAt: "asc" },
          },
          job: { select: { id: true, jobNumber: true, client: { select: { fullName: true, phone: true, email: true, organization: true, address: true, accountNumber: true } } } },
          client: { select: { fullName: true, phone: true, email: true, organization: true, address: true, accountNumber: true } },
        },
      },
    },
  });
  if (!payment) return false;

  const recipient = resolveLinkedDocumentRecipient({
    jobClient: payment.invoice?.job?.client ?? null,
    invoiceClient: payment.invoice?.client ?? null,
    saleClient: payment.sale?.client ?? null,
  });
  if (!recipient) return false;

  const source = payment.invoice?.invoiceNumber ?? payment.sale?.saleNumber ?? null;
  const receiptFor = source ? `your receipt for ${source} is ready.` : "your receipt is ready.";
  // The portal link only for a customer who has a portal account; anyone
  // else was being sent a link to a sign-in they cannot get past.
  const pdfUrl = await customerPortalLink(params.orgId, recipient);
  const amountLine = `Amount: ${formatMoney(payment.amount, payment.currency)}`;

  // The file carries the receipt number, as the download does; the payment id
  // only when no receipt row exists.
  const receipt = await prisma.receipt.findFirst({ where: { orgId: params.orgId, paymentId: payment.id }, select: { receiptNumber: true } });
  const receiptName = receipt?.receiptNumber ?? payment.id.slice(0, 8);

  // Try to send the actual PDF; fall back to link-only share.
  const buffer = await renderReceiptPDF(params.orgId, payment as never);
  if (buffer) {
    const sent = await sendDocumentAsPDF({
      orgId: params.orgId,
      channel: params.channel,
      recipient,
      buffer,
      filename: `receipt-${receiptName}.pdf`,
      caption: `Hi ${recipient.fullName}, ${receiptFor}\n\n${amountLine}${pdfUrl ? `\nView it here: ${pdfUrl}` : ""}`,
      subject: source ? `Receipt for ${source}` : `Receipt ${receiptName}`,
      jobId: payment.invoice?.job?.id,
      approved: { key: "RECEIPT_READY", variables: { customerName: recipient.fullName, amount: formatMoney(payment.amount, payment.currency) } },
    });
    if (sent) return true;
  }

  // No PDF went. A text saying the document is ready, with no document and
  // nowhere to open it, misleads the customer: report the failure instead,
  // unless there is a portal account to point them to.
  if (!pdfUrl) return false;
  return dispatchDocumentShare({
    orgId: params.orgId,
    channel: params.channel,
    jobId: payment.invoice?.job?.id,
    recipient,
    whatsappBody: `Hi ${recipient.fullName}, ${receiptFor}\n\n${amountLine}${pdfUrl ? `\nView it here: ${pdfUrl}` : ""}`,
    emailSubject: source ? `Receipt for ${source}` : `Receipt ${receiptName}`,
    emailBody: `Hi ${recipient.fullName},\n\nY${receiptFor.slice(1)}\n\n${amountLine}${pdfUrl ? `\nView it here: ${pdfUrl}` : ""}`,
  });
}

export async function shareCreditNoteDocument(params: {
  orgId: string;
  creditNoteId: string;
  channel: DocumentShareChannel;
}): Promise<boolean> {
  const creditNote = await prisma.creditNote.findFirst({
    where: { id: params.creditNoteId, orgId: params.orgId },
    select: {
      id: true,
      creditNoteNumber: true,
      currency: true,
      exchangeRateToBase: true,
      invoiceId: true,
      saleId: true,
      totalAmount: true,
      issuedAt: true,
      reason: true,
      itemsReceivedBackAt: true,
      itemsReceivedBackNote: true,
      sale: { select: linkedSaleSelect },
      invoice: { select: linkedInvoiceSelect },
      items: {
        select: { description: true, quantity: true, unitPrice: true, lineTotal: true },
        orderBy: { createdAt: "asc" },
      },
      refunds: { select: { amount: true } },
    },
  });
  if (!creditNote) return false;

  // Either parent can carry the customer, and a repair invoice usually carries
  // it on the job rather than on itself.
  const parent = creditNoteParent(creditNote);
  const recipient = resolveLinkedDocumentRecipient({
    saleClient: creditNote.sale?.client ?? null,
    invoiceClient: creditNote.invoice?.client ?? null,
    jobClient: creditNote.invoice?.job?.client ?? null,
  });
  if (!recipient) return false;

  const amountLine = `Amount: ${formatMoney(creditNote.totalAmount, creditNote.currency)}`;
  const intro = parent.reference
    ? `your credit note ${creditNote.creditNoteNumber} for ${parent.reference} is ready.`
    : `your credit note ${creditNote.creditNoteNumber} is ready.`;

  // Try to send the actual PDF; fall back to link-only share.
  const buffer = await renderCreditNotePDF(params.orgId, creditNote as never);
  if (buffer) {
    const sent = await sendDocumentAsPDF({
      orgId: params.orgId,
      channel: params.channel,
      recipient,
      buffer,
      filename: `credit-note-${creditNote.creditNoteNumber}.pdf`,
      caption: `Hi ${recipient.fullName}, ${intro}\n\n${amountLine}`,
      subject: `Credit note ${creditNote.creditNoteNumber}`,
      jobId: creditNote.invoice?.job?.id,
    });
    if (sent) return true;
  }

  // No PDF went. A text saying the document is ready, with no document and
  // nowhere to open it, misleads the customer: report the failure instead.
  return false;
}

export async function shareRefundDocument(params: {
  orgId: string;
  refundId: string;
  channel: DocumentShareChannel;
}): Promise<boolean> {
  const refund = await prisma.refund.findFirst({
    where: { id: params.refundId, orgId: params.orgId },
    select: {
      id: true,
      refundNumber: true,
      amount: true,
      currency: true,
      invoice: { select: linkedInvoiceSelect },
      sale: { select: linkedSaleSelect },
      creditNote: {
        select: {
          creditNoteNumber: true,
          sale: { select: { client: { select: invoiceClientSelect } } },
        },
      },
    },
  });
  if (!refund) return false;

  const recipient = resolveLinkedDocumentRecipient({
    jobClient: refund.invoice?.job?.client ?? null,
    invoiceClient: refund.invoice?.client ?? null,
    saleClient: refund.sale?.client ?? null,
    creditNoteSaleClient: refund.creditNote?.sale?.client ?? null,
  });
  if (!recipient) return false;

  const source =
    refund.invoice?.invoiceNumber ??
    refund.sale?.saleNumber ??
    refund.creditNote?.creditNoteNumber ??
    null;
  const amountLine = `Amount: ${formatMoney(refund.amount, refund.currency)}`;
  const intro = source ? `here is the record of your refund for ${source}.` : "here is the record of your refund.";

  // Try to send the actual PDF; fall back to link-only share.
  const buffer = await renderRefundPDF(params.orgId, {
    id: refund.id,
    refundNumber: refund.refundNumber,
    amount: refund.amount,
    currency: refund.currency ?? null,
    invoice: refund.invoice ? {
      invoiceNumber: refund.invoice.invoiceNumber ?? null,
      job: refund.invoice.job ? { jobNumber: refund.invoice.job.jobNumber ?? null } : null,
    } : null,
    sale: refund.sale ? { saleNumber: refund.sale.saleNumber ?? null } : null,
    creditNote: refund.creditNote ? { creditNoteNumber: refund.creditNote.creditNoteNumber ?? null } : null,
  });
  if (buffer) {
    const sent = await sendDocumentAsPDF({
      orgId: params.orgId,
      channel: params.channel,
      recipient,
      buffer,
      filename: `refund-${refundDisplayNumber(refund)}.pdf`,
      caption: `Hi ${recipient.fullName}, ${intro}\n\n${amountLine}`,
      subject: `Refund ${refundDisplayNumber(refund)}`,
      jobId: refund.invoice?.job?.id,
    });
    if (sent) return true;
  }

  // No PDF went. A text saying the document is ready, with no document and
  // nowhere to open it, misleads the customer: report the failure instead.
  return false;
}

export async function shareDeliveryNoteDocument(params: {
  orgId: string;
  deliveryNoteId: string;
  channel: DocumentShareChannel;
}): Promise<boolean> {
  const note = await prisma.deliveryNote.findFirst({
    where: { id: params.deliveryNoteId, orgId: params.orgId },
    select: {
      id: true,
      deliveryNoteNumber: true,
      invoice: { select: linkedInvoiceSelect },
      sale: { select: linkedSaleSelect },
    },
  });
  if (!note) return false;

  const recipient = resolveLinkedDocumentRecipient({
    jobClient: note.invoice?.job?.client ?? null,
    invoiceClient: note.invoice?.client ?? null,
    saleClient: note.sale?.client ?? null,
  });
  if (!recipient) return false;

  const source = note.invoice?.invoiceNumber ?? note.sale?.saleNumber ?? note.deliveryNoteNumber;
  const intro = source === note.deliveryNoteNumber
    ? `your delivery note ${note.deliveryNoteNumber} is ready.`
    : `your delivery note ${note.deliveryNoteNumber} for ${source} is ready.`;

  // Try to send the actual PDF; fall back to link-only share.
  const buffer = await renderDeliveryNotePDF(params.orgId, { id: note.id });
  if (buffer) {
    const sent = await sendDocumentAsPDF({
      orgId: params.orgId,
      channel: params.channel,
      recipient,
      buffer,
      filename: `delivery-note-${note.deliveryNoteNumber}.pdf`,
      caption: `Hi ${recipient.fullName}, ${intro}`,
      subject: `Delivery note ${note.deliveryNoteNumber}`,
      jobId: note.invoice?.job?.id,
    });
    if (sent) return true;
  }

  // No PDF went. A text saying the document is ready, with no document and
  // nowhere to open it, misleads the customer: report the failure instead.
  return false;
}

type InvoiceShare = { orgId: string; invoiceId: string; channel: DocumentShareChannel };

/** Send an invoice to its customer. A send is recorded: lib/billing/document-customer.ts reads it. */
export async function shareInvoiceDocument(params: InvoiceShare): Promise<boolean> {
  const sent = await deliverInvoice(params);
  if (sent) {
    await recordAudit({
      orgId: params.orgId,
      entityType: "Invoice",
      entityId: params.invoiceId,
      action: "INVOICE_SENT",
      summary: `Invoice sent by ${params.channel === "email" ? "email" : "WhatsApp"}`,
    });
  }
  return sent;
}

async function deliverInvoice(params: InvoiceShare): Promise<boolean> {
  const invoice = await prisma.invoice.findFirst({
    where: { id: params.invoiceId, orgId: params.orgId },
    select: {
      id: true,
      invoiceNumber: true,
      totalAmount: true,
      currency: true,
      status: true,
      client: { select: invoiceClientSelect },
      job: { select: { id: true, client: { select: invoiceClientSelect } } },
    },
  });
  // A void invoice is cancelled: telling the client it is "ready" is wrong (finding 62).
  if (!invoice || invoice.status === "VOID") return false;

  // Job-linked or standalone: prefer the job's client, else the invoice's own.
  const recipient = resolveLinkedDocumentRecipient({
    jobClient: invoice.job?.client ?? null,
    invoiceClient: invoice.client ?? null,
  });
  if (!recipient) return false;

  // The portal link only for a customer who has a portal account; anyone
  // else was being sent a link to a sign-in they cannot get past.
  const pdfUrl = await customerPortalLink(params.orgId, recipient);
  const amountLine = `Amount: ${formatMoney(invoice.totalAmount, invoice.currency)}`;
  const intro = `your invoice ${invoice.invoiceNumber} is ready.`;

  // Try to send the actual PDF; fall back to link-only share.
  const staff = await getStaffInfo(params.orgId);
  const buffer = await renderInvoicePDF(invoice as never, params.orgId, staff);
  if (buffer) {
    const sent = await sendDocumentAsPDF({
      orgId: params.orgId,
      channel: params.channel,
      recipient,
      buffer,
      filename: `invoice-${invoice.invoiceNumber}.pdf`,
      caption: `Hi ${recipient.fullName}, ${intro}\n\n${amountLine}${pdfUrl ? `\nView it here: ${pdfUrl}` : ""}`,
      subject: `Invoice ${invoice.invoiceNumber}`,
      jobId: invoice.job?.id,
      approved: { key: "INVOICE_READY", variables: { customerName: recipient.fullName, invoiceNumber: invoice.invoiceNumber } },
    });
    if (sent) return true;
  }

  // No PDF went. A text saying the document is ready, with no document and
  // nowhere to open it, misleads the customer: report the failure instead,
  // unless there is a portal account to point them to.
  if (!pdfUrl) return false;
  return dispatchDocumentShare({
    orgId: params.orgId,
    channel: params.channel,
    jobId: invoice.job?.id,
    recipient,
    whatsappBody: `Hi ${recipient.fullName}, ${intro}\n\n${amountLine}${pdfUrl ? `\nView it here: ${pdfUrl}` : ""}`,
    emailSubject: `Invoice ${invoice.invoiceNumber}`,
    emailBody: `Hi ${recipient.fullName},\n\nY${intro.slice(1)}\n\n${amountLine}${pdfUrl ? `\nView it here: ${pdfUrl}` : ""}`,
  });
}

export async function shareQuotationDocument(params: {
  orgId: string;
  quotationId: string;
  channel: DocumentShareChannel;
}): Promise<boolean> {
  const quotation = await prisma.quotation.findFirst({
    where: { id: params.quotationId, orgId: params.orgId },
    select: {
      id: true,
      quoteNumber: true,
      totalAmount: true,
      currency: true,
      status: true,
      leadId: true,
      client: { select: invoiceClientSelect },
      job: { select: { id: true, client: { select: invoiceClientSelect } } },
      lead: { select: invoiceClientSelect },
    },
  });
  // A void or rejected quotation is not offered again (finding 62).
  if (!quotation || quotation.status === "VOID" || quotation.status === "REJECTED") return false;

  // A quotation for a lead goes to the lead until they become a client.
  const recipient = resolveLinkedDocumentRecipient({
    jobClient: quotation.job?.client ?? null,
    invoiceClient: quotation.client ?? quotation.lead ?? null,
  });
  if (!recipient) return false;
  const sentOk = await deliverQuotation();
  if (sentOk) await markQuotationSent(params.orgId, quotation.id, quotation.leadId);
  return sentOk;

  async function deliverQuotation(): Promise<boolean> {
  if (!quotation || !recipient) return false;

  // The portal link only for a customer who has a portal account; anyone
  // else was being sent a link to a sign-in they cannot get past.
  const pdfUrl = await customerPortalLink(params.orgId, recipient);
  const amountLine = `Amount: ${formatMoney(quotation.totalAmount, quotation.currency)}`;
  const intro = `your quotation ${quotation.quoteNumber} is ready.`;

  // Try to send the actual PDF; fall back to link-only share.
  const staff = await getStaffInfo(params.orgId);
  const buffer = await renderQuotationPDF(quotation as never, params.orgId, staff);
  if (buffer) {
    const sent = await sendDocumentAsPDF({
      orgId: params.orgId,
      channel: params.channel,
      recipient,
      buffer,
      filename: `quotation-${quotation.quoteNumber}.pdf`,
      caption: `Hi ${recipient.fullName}, ${intro}\n\n${amountLine}${pdfUrl ? `\nView it here: ${pdfUrl}` : ""}`,
      subject: `Quotation ${quotation.quoteNumber}`,
      jobId: quotation.job?.id,
      approved: { key: "QUOTATION_READY", variables: { customerName: recipient.fullName, quoteNumber: quotation.quoteNumber } },
    });
    if (sent) return true;
  }

  // No PDF went. A text saying the document is ready, with no document and
  // nowhere to open it, misleads the customer: report the failure instead,
  // unless there is a portal account to point them to.
  if (!pdfUrl) return false;
  return dispatchDocumentShare({
    orgId: params.orgId,
    channel: params.channel,
    jobId: quotation.job?.id,
    recipient,
    whatsappBody: `Hi ${recipient.fullName}, ${intro}\n\n${amountLine}${pdfUrl ? `\nView it here: ${pdfUrl}` : ""}`,
    emailSubject: `Quotation ${quotation.quoteNumber}`,
    emailBody: `Hi ${recipient.fullName},\n\nY${intro.slice(1)}\n\n${amountLine}${pdfUrl ? `\nView it here: ${pdfUrl}` : ""}`,
  });
  }
}

/**
 * A quotation delivered to the customer is SENT: the portal shows it, they
 * can approve it, follow-ups chase it and it is no longer a stale draft. Its
 * lead moves to "proposal sent", as the Mark as sent button does.
 */
async function markQuotationSent(orgId: string, quotationId: string, leadId: string | null): Promise<void> {
  const moved = await prisma.quotation.updateMany({
    where: { id: quotationId, orgId, status: "DRAFT" },
    data: { status: "SENT", sentAt: new Date() },
  });
  if (moved.count > 0 && leadId) {
    await prisma.lead.updateMany({
      where: { id: leadId, orgId, status: { notIn: ["PROPOSAL_SENT", "WON", "LOST", "STALE"] } },
      data: { status: "PROPOSAL_SENT" },
    });
  }
}

/**
 * Statement of account for a client.
 *
 * Unlike the document shares above this is client-scoped, not job-scoped, and it
 * links to the customer portal rather than a /api/... PDF path: those routes
 * require a STAFF session, so a customer clicking one only reaches a login
 * screen. The portal link lands them where they can authenticate and download
 * the same statement.
 */
export async function shareStatementDocument(params: {
  orgId: string;
  clientId: string;
  channel: DocumentShareChannel;
  baseCurrency: string;
  /** Stamped on the outbox row so a scheduled statement can be deduped. */
  reminderStage?: string;
}): Promise<boolean> {
  const client = await prisma.client.findFirst({
    where: { id: params.clientId, orgId: params.orgId },
    select: { fullName: true, phone: true, email: true },
  });
  if (!client) return false;

  const recipient: DocumentRecipient = { fullName: client.fullName, phone: client.phone, email: client.email };
  if (params.channel === "whatsapp" ? !recipient.phone : !recipient.email) return false;

  const statement = await getClientStatement(params.orgId, params.clientId, params.baseCurrency);
  const balance = formatMoney(statement.totals.outstanding, statement.currency);

  const oldest = statement.lines.at(0)?.date ?? null;

  // A statement is sent by the business first, so outside the 24 hours it needs
  // the approved message, which carries the PDF and speaks of unpaid invoices:
  // a settled account goes with the plain caption.
  const owes = statement.totals.outstanding > 0 && oldest !== null;
  const approved = owes
    ? {
        key: "PAYMENT_REMINDER_STATEMENT",
        variables: {
          customerName: client.fullName,
          companyName: await businessNameFor(params.orgId),
          documentCount: String(statement.lines.length),
          amount: balance,
          oldestDate: formatEATDocDate(oldest),
        },
      }
    : undefined;
  const portalUrl = await customerPortalLink(params.orgId, recipient);
  const docCount = statement.lines.length;
  const intro = statement.totals.outstanding > 0
    ? `Your account balance is ${balance} across ${docCount} document${docCount === 1 ? "" : "s"}.`
    : `Your account is fully settled — balance ${balance}.`;

  // Try to send the actual statement PDF; fall back to link-only share.
  const buffer = await renderStatementPDF(params.orgId, params.clientId, params.baseCurrency);
  if (buffer) {
    const sent = await sendDocumentAsPDF({
      orgId: params.orgId,
      channel: params.channel,
      recipient,
      buffer,
      filename: `statement-${client.fullName.replace(/\s+/g, "-")}-${balance}.pdf`,
      caption: `Hi ${recipient.fullName}, here is your statement of account.\n\n${intro}${portalUrl ? `\nView and download it here: ${portalUrl}` : ""}`,
      subject: `Statement of account — balance ${balance}`,
      approved,
      clientId: params.clientId,
      reminderStage: params.reminderStage,
    });
    if (sent) return true;
  }

  // No PDF went. A text saying the document is ready, with no document and
  // nowhere to open it, misleads the customer: report the failure instead,
  // unless there is a portal account to point them to.
  if (!portalUrl) return false;
  return dispatchDocumentShare({
    orgId: params.orgId,
    channel: params.channel,
    recipient,
    clientId: params.clientId,
    reminderStage: params.reminderStage,
    whatsappBody: `Hi ${recipient.fullName}, here is your statement of account.\n\n${intro}${portalUrl ? `\nView and download it here: ${portalUrl}` : ""}`,
    type: OutboundMessageType.INVOICE_REMINDER,
    emailSubject: `Statement of account — balance ${balance}`,
    emailBody: `Hi ${recipient.fullName},\n\nHere is your statement of account.\n\n${intro}\n${portalUrl ? `\nView and download it here: ${portalUrl}` : ""}`,
  });
}

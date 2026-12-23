import { serialsByInvoiceLine, withSerials } from "@/lib/documents/line-serials";
import { renderToBuffer } from "@react-pdf/renderer";
import { EIS_ORG_ID } from "@/lib/org";
import { loadDocTrade } from "@/lib/trades/org-trade";
import { createElement } from "react";

import { amountInWords } from "@/lib/amount-in-words";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { clientContactName, clientDisplayName } from "@/lib/client-name";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { formatEATDocDate, formatEATDocDateTime } from "@/lib/date-eat";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { DeliveryNoteDocument } from "@/lib/pdf/DeliveryNoteDocument";
import { EagleInfoDocument, type EagleInfoLineItem } from "@/lib/pdf/EagleInfoDocument";
import { compactText, resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { hasCustomerNameOverride, printedCustomerName } from "@/lib/documents/printed-customer";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { defaultQuotationPromo } from "@/lib/pdf/QuotationPromoStrip";
import { InvoiceTemplateComponent, resolveTemplateKey } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";
import { invoiceTerms, quotationTerms } from "@/lib/quote-terms";
import { printedDeviceName } from "@/lib/jobs/device-name";

/**
 * One renderer per document, shared by the download route and the WhatsApp /
 * email send.
 *
 * The send used to build its own copies: it rendered only invoices and
 * quotations linked to a repair job (so any other invoice or quotation could
 * not be sent at all), and its delivery note had no date and none of the
 * delivery details. Both callers now get the same document. Permission checks
 * stay with the caller; these take an organisation and an id.
 */

export type DocumentPdfResult =
  | { ok: true; buffer: Buffer; filename: string }
  | { ok: false; status: number; error: string };

type PrintableInvoiceLine = { description: string; quantity: number; unitPrice: number; discountAmount: number; lineTotal: number; taxAmount: number | null };

/**
 * What an invoice prints as its lines, subtotal and tax.
 *
 * Normally that is its stored lines. An invoice whose lines are missing, or
 * add up to nothing while the invoice itself has a total, used to print
 * "UGX 0" and "Zero Only": the page was added up from the lines alone. Such an
 * invoice now prints one line for its own total, named after its subject.
 */
export function invoicePrintFigures(invoice: {
  totalAmount: number;
  subject?: string | null;
  invoiceType?: string | null;
  lines: PrintableInvoiceLine[];
}): { subtotal: number; taxAmount: number; lines: PrintableInvoiceLine[] } {
  const subtotal = invoice.lines.reduce((s, l) => s + l.lineTotal, 0);
  const taxAmount = invoice.lines.reduce((s, l) => s + (l.taxAmount ?? 0), 0);
  if (subtotal + taxAmount > 0 || !(invoice.totalAmount > 0)) {
    return { subtotal, taxAmount, lines: invoice.lines };
  }
  const total = invoice.totalAmount;
  const description = invoice.subject?.trim() || invoice.lines[0]?.description?.trim() || "Invoice total";
  return {
    subtotal: total,
    taxAmount: 0,
    lines: [{ description, quantity: 1, unitPrice: total, discountAmount: 0, lineTotal: total, taxAmount: 0 }],
  };
}

export async function renderInvoicePdf(orgId: string, id: string): Promise<DocumentPdfResult> {
  const invoice = await prisma.invoice.findFirst({
    where: { id, orgId },
    select: {
      id: true,
      orgId: true,
      invoiceNumber: true,
      invoiceType: true,
      customerName: true,
      subject: true,
      issuedAt: true,
      dueDate: true,
      totalAmount: true,
      paidAmount: true,
      notes: true,
      currency: true,
      exchangeRateToBase: true,
      creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      status: true,
      jobId: true,
      job: { select: { jobNumber: true } },
      lines: {
        select: {
          id: true,
          description: true,
          quantity: true,
          unitPrice: true,
          discountAmount: true,
          lineTotal: true,
          taxAmount: true,
        },
        orderBy: { createdAt: "asc" },
      },
      client: {
        select: {
          fullName: true,
          phone: true,
          email: true,
          organization: true,
          address: true,
        },
      },
    },
  });

  if (!invoice) return { ok: false, status: 404, error: "Not found" };

  const org = orgId
    ? await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true, baseCurrency: true } }).catch(() => null)
    : null;
  const currency = normalizeCurrency(invoice.currency ?? org?.baseCurrency, "UGX");
  const branding = await getDocumentBrandingSettings(orgId);
  const templateKey = resolveTemplateKey({
    kind: "INVOICE",
    requestedKey: (branding as unknown as { invoiceTemplateKey?: string | null }).invoiceTemplateKey,
    plan: org?.plan ?? "STARTER",
  });
  const InvoiceDoc = InvoiceTemplateComponent(templateKey);
  const logoUrl = await resolveInvoiceLogo(orgId);

  const serials = await serialsByInvoiceLine(orgId, invoice.lines.map((l) => l.id));
  const { subtotal, taxAmount, lines: printedLines } = invoicePrintFigures({
    ...invoice,
    lines: invoice.lines.map((l) => ({ ...l, description: withSerials(l.description, serials.get(l.id) ?? []) })),
  });
  const issuedAtDate = invoice.issuedAt ?? new Date();
  const dueDateVal = invoice.dueDate ?? new Date(issuedAtDate.getTime() + 14 * 86400000);
  const client = invoice.client;
  // total - credited - net paid, in the invoice's currency (lib/commercial/amount-owed).
  const owed = documentOwed(invoice, normalizeCurrency(org?.baseCurrency, currency));
  const paidAmount = owed.netPaid;
  const balanceDue = owed.doc.owed;
  // A trade bill cleared by a credit note (a cancelled job) is not stamped
  // Paid: the money did not come in. Repair keeps its stamp as before.
  const invoiceTrade = orgId ? await loadDocTrade(orgId).catch(() => null) : null;
  const creditedOff = Boolean(invoiceTrade && !invoiceTrade.repair) && owed.credited > 0 && paidAmount < invoice.totalAmount;
  const isPaid = invoice.status === "PAID" && !creditedOff;

  const element = createElement(InvoiceDoc as never, {
    companyName: branding.companyName,
    companyTagline: branding.companyTagline ?? "",
    companyAddressLine1: branding.companyAddressLine1,
    companyAddressLine2: branding.companyAddressLine2,
    companyContacts: branding.companyContacts,
    companyEmail: branding.companyEmail ?? "",
    companyWebsite: branding.companyWebsite ?? "",
    companyTaxId: branding.companyTaxId || null,
    companyLogoUrl: logoUrl,
    documentTitle: "INVOICE",
    invoiceNumber: invoice.invoiceNumber,
    dateIssued: formatEATDocDate(issuedAtDate),
    validUntil: formatEATDocDate(dueDateVal),
    // Only a due date someone set. The 14-day fallback above is not one.
    dueDate: invoice.dueDate ? formatEATDocDate(invoice.dueDate) : null,
    // The job's number as the customer knows it, or nothing: never the
    // database id, and never a dash standing in for one.
    repairId: invoice.job?.jobNumber ?? "",
    preparedByName: "Office",
    preparedByRole: "System",
    // An admin-set name replaces the client's name and organisation on the
    // page; the client record itself is untouched.
    clientName: printedCustomerName(invoice.customerName, client?.fullName ?? ""),
    clientPhone: client?.phone ?? "",
    clientEmail: client?.email ?? "",
    clientOrganization: hasCustomerNameOverride(invoice.customerName) ? "" : client?.organization ?? "",
    clientAddress: client?.address ?? null,
    deviceType: invoice.invoiceType,
    deviceLabel: compactText(invoice.subject ?? invoice.invoiceType, 60),
    serialOrImei: "",
    accessories: "",
    physicalCondition: "",
    customerIssue: invoice.notes ?? "",
    diagnosisSummary: "",
    scopeOfWork: "",
    repairCost: formatMoney(subtotal + taxAmount, currency),
    vatApplicable: taxAmount > 0,
    // The business's own tax label and rate, as on repair invoices ("VAT
    // (18%)"), rather than a bare "Tax". The rate is printed only when the
    // lines actually work out to it; mixed rates print the label alone.
    vatLabel: (() => {
      const label = branding.vatLabel?.trim() || "VAT";
      const rate = Number(branding.vatRatePercent ?? 0);
      const effective = subtotal > 0 ? (taxAmount / subtotal) * 100 : 0;
      return rate > 0 && Math.abs(effective - rate) < 0.05 ? `${label} (${rate}%)` : label;
    })(),
    vatAmount: formatMoney(taxAmount, currency),
    totalAmountPayable: formatMoney(subtotal + taxAmount, currency),
    amountWords: amountInWords(subtotal + taxAmount, currency),
    estimatedDuration: "",
    approvalStatus: invoice.status,
    recommendation: "",
    notes: invoice.notes ?? "",
    customerNotes: invoice.notes ?? null,
    status: invoice.status,
    isPaid,
    creditedAmount: owed.credited > 0 ? formatMoney(owed.credited, currency) : null,
    paymentMade: formatMoney(paidAmount, currency),
    balanceDue: formatMoney(balanceDue, currency),
    currency,
    termsText: invoiceTerms(branding.termsText, invoice.jobId ? "REPAIR" : "SALE", { companyName: branding.companyName, companyTagline: branding.companyTagline, trade: (await loadDocTrade(orgId)).terms }),
    footerText: branding.footerText ?? "",
    // Without this the Payment To block is missing, so an invoice downloaded from
    // Documents carried no bank details while the same invoice generated from the
    // job did. Customers cannot pay what they cannot see.
    paymentInstructions: branding.paymentInstructions ?? "",
    // The same block under the name the other invoice templates read.
    paymentTo: branding.paymentInstructions || null,
    signatureCompanyLabel: "Authorised signatory",
    signatureClientLabel: "Client signature",
    lineItems: printedLines.map((l) => ({
      description: l.description,
      quantity: l.quantity,
      unitPrice: formatMoney(l.unitPrice, currency),
      discount: l.discountAmount > 0 ? formatMoney(l.discountAmount, currency) : undefined,
      lineTotal: formatMoney(l.lineTotal, currency),
    })),
    documentMode: invoice.invoiceType === "MERCHANDISE" ? "PRODUCT" : invoice.invoiceType,
    subtotalValue: formatMoney(subtotal, currency),
  });
  const pdf = await renderToBuffer(element as never);
  return { ok: true, buffer: Buffer.from(pdf), filename: safePdfFilename(`invoice-${invoice.invoiceNumber}.pdf`) };
}

export async function renderQuotationPdf(
  orgId: string,
  id: string,
  /** Staff who may only see their own quotations pass their user id. */
  opts: { createdById?: string | null } = {},
): Promise<DocumentPdfResult> {
  const quotation = await prisma.quotation.findFirst({
    where: {
      id,
      orgId,
      ...(opts.createdById ? { createdById: opts.createdById } : {}),
    },
    include: {
      lead: { select: { fullName: true, phone: true, email: true, organization: true, interest: true } },
      client: { select: { fullName: true, phone: true, email: true, organization: true, address: true } },
      job: { select: { jobNumber: true, brand: true, model: true, issueDescription: true } },
      createdBy: { select: { name: true, role: true } },
      items: { orderBy: { createdAt: "asc" }, include: { part: { select: { sku: true } } } },
    },
  });

  if (!quotation) return { ok: false, status: 404, error: "Not found" };

  const branding = await getDocumentBrandingSettings(orgId);
  // The organisation's own logo. The bundled-logo helper used here before
  // returned Eagle Info's file whoever asked, so every business's quotation
  // carried Eagle's logo.
  const logoUrl = await resolveInvoiceLogo(orgId);
  const recipient = quotation.client ?? quotation.lead;
  // The organisation heads the address block (with the person on the Attn
  // line), so only the street address belongs down here.
  const clientLocation = quotation.client?.address ?? null;
  const issuedAt = quotation.issueDate ?? quotation.sentAt ?? quotation.createdAt;
  const validUntil = quotation.validUntil ?? new Date(issuedAt.getTime() + branding.quoteValidityDays * 86400000);
  const currency = quotation.currency;
  const address = [branding.companyAddressLine1, branding.companyAddressLine2].filter(Boolean).join("\n");
  const docTrade = await loadDocTrade(orgId);
  const lineItems: EagleInfoLineItem[] = quotation.items.length > 0
    ? quotation.items.map((item) => ({
        name: item.description,
        sku: item.part?.sku ?? null,
        quantity: item.quantity,
        rate: formatMoney(item.unitPrice, currency),
        amount: formatMoney(item.lineTotal, currency),
      }))
    : [{
        name: quotation.job
          ? `${docTrade.quote} - ${quotation.job.jobNumber} ${docTrade.repair ? printedDeviceName(quotation.job.brand, quotation.job.model) : (quotation.job.model ?? "")}`.trim()
          : quotation.lead?.interest ?? "Quotation",
        quantity: 1,
        rate: formatMoney(quotation.totalAmount, currency),
        amount: formatMoney(quotation.totalAmount, currency),
      }];
  const documentTaxLabel = quotation.taxLabel ?? branding.vatLabel;
  const documentTaxRate = quotation.taxRate ?? branding.vatRatePercent;

  const docElement = createElement(EagleInfoDocument, {
    companyName: branding.companyName,
    companyAddress: address,
    companyPhone: branding.companyContacts || null,
    companyEmail: branding.companyEmail || null,
    companyWebsite: branding.companyWebsite || null,
    companyTaxId: branding.companyTaxId || null,
    companyLogoUrl: logoUrl || null,
    // "Quotation", the word the system, its menus and its terms all use.
    docTitle: "Quotation",
    docNumber: quotation.quoteNumber,
    docDate: formatEATDocDate(issuedAt),
    termsLabel: "Valid until",
    terms: formatEATDocDate(validUntil),
    dueDate: null,
    clientName: printedCustomerName(quotation.customerName, clientDisplayName(recipient, "Client")),
    clientAttn: hasCustomerNameOverride(quotation.customerName) ? null : clientContactName(recipient),
    clientEmail: recipient?.email ?? null,
    clientPhone: recipient?.phone ?? null,
    clientLocation,
    lineItems,
    subTotal: formatMoney(quotation.subtotal, currency),
    vatLabel: quotation.vatAmount > 0 ? `${documentTaxLabel} (${documentTaxRate}%)` : null,
    vatAmount: quotation.vatAmount > 0 ? formatMoney(quotation.vatAmount, currency) : null,
    totalLabel: "Total",
    totalAmount: formatMoney(quotation.totalAmount, currency),
    // A quotation has no payment yet and nothing owed: it ends on its total.
    headlineLabel: "Quotation total",
    headlineAmount: formatMoney(quotation.totalAmount, currency),
    paymentMade: null,
    balanceDue: formatMoney(quotation.totalAmount, currency),
    showBalance: false,
    acceptanceLine: true,
    notes: [
      quotation.job ? `Job: ${quotation.job.jobNumber} - ${docTrade.repair ? printedDeviceName(quotation.job.brand, quotation.job.model) : (quotation.job.model ?? "")}` : null,
      quotation.job?.issueDescription ? `${docTrade.repair ? "Issue" : "What was asked for"}: ${quotation.job.issueDescription}` : null,
      quotation.lead?.interest ? `Interest: ${quotation.lead.interest}` : null,
      quotation.notes,
    ].filter(Boolean).join("\n"),
    paymentTo: null,
    // Repair quote vs sales quote get concise, relevant terms (unless the org
    // wrote its own). A quote linked to a job is a repair; otherwise a sale.
    termsText: quotationTerms(branding.termsText, quotation.job ? "REPAIR" : "SALE", { companyName: branding.companyName, companyTagline: branding.companyTagline, validityDays: branding.quoteValidityDays, trade: docTrade.terms }),
    // A device repairer's list of services, on a repair business's quote only.
    // Eagle Info's own services: its quotations only, never another
    // business's, whatever its trade (owner, 2026-12-21).
    promo: docTrade.repair && orgId === EIS_ORG_ID ? defaultQuotationPromo(branding.companyName) : null,
  });
  try {
    const pdf = await renderToBuffer(docElement as never);
    return { ok: true, buffer: Buffer.from(pdf), filename: safePdfFilename(`quotation-${quotation.quoteNumber}.pdf`) };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown PDF generation error";
    return { ok: false, status: 500, error: `Quotation PDF generation failed: ${message}` };
  }
}

export async function renderDeliveryNotePdf(orgId: string, id: string): Promise<DocumentPdfResult> {
  const note = await prisma.deliveryNote.findFirst({
    where: { id, orgId },
    select: {
      id: true,
      deliveryNoteNumber: true,
      deliveredAt: true,
      deliveryMethod: true,
      deliveredByName: true,
      receivedByName: true,
      receivedBySignatureText: true,
      note: true,
      sale: {
        select: {
          saleNumber: true,
          invoiceNumber: true,
          name: true,
          client: { select: { fullName: true, organization: true, phone: true, address: true, accountNumber: true } },
        },
      },
      invoice: {
        select: {
          invoiceNumber: true,
          customerName: true,
          // What was ordered: the invoice's subject and the client's own
          // order reference, when it has them.
          subject: true,
          poNumber: true,
          // invoice.client as well as invoice.job.client: an invoice raised
          // without a job — a straight sale of goods — carries its customer
          // directly, and reading only the job's prints "Delivered to —"
          // for every one of them.
          client: { select: { fullName: true, organization: true, phone: true, address: true, accountNumber: true } },
          job: { select: { jobNumber: true, client: { select: { fullName: true, organization: true, phone: true, address: true, accountNumber: true } } } },
        },
      },
      items: { select: { description: true, quantity: true }, orderBy: { description: "asc" } },
    },
  }).catch(async (err) => {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes("Unknown field `invoice`")) throw err;
    // Keep legacy deployments readable until their generated Prisma client includes DeliveryNote.invoice.
    const legacyNote = await prisma.deliveryNote.findFirst({
      where: { id, orgId },
      select: {
        id: true,
        deliveryNoteNumber: true,
        deliveredAt: true,
        deliveryMethod: true,
        deliveredByName: true,
        receivedByName: true,
        receivedBySignatureText: true,
        note: true,
        sale: {
          select: {
            saleNumber: true,
            invoiceNumber: true,
            name: true,
            client: { select: { fullName: true, organization: true, phone: true, address: true, accountNumber: true } },
          },
        },
        items: { select: { description: true, quantity: true }, orderBy: { description: "asc" } },
      },
    });
    return legacyNote ? { ...legacyNote, invoice: null } : null;
  });

  if (!note) return { ok: false, status: 404, error: "Not found" };

  const [branding, logoUrl] = await Promise.all([
    getDocumentBrandingSettings(orgId),
    resolveInvoiceLogo(orgId),
  ]);
  const sourceRef = note.invoice?.invoiceNumber
    ? `${note.invoice.invoiceNumber}${note.invoice.job ? ` / ${note.invoice.job.jobNumber}` : ""}`
    : (note.sale?.invoiceNumber ?? note.sale?.saleNumber ?? "");
  // The client of whatever this delivers: the invoice's job, the invoice, or
  // the sale. With no client on any of them (a walk-in sale) the note is
  // addressed to the person who signed for the goods, never to a dash.
  const client = note.invoice?.job?.client ?? note.invoice?.client ?? note.sale?.client ?? null;
  const overridden = hasCustomerNameOverride(note.invoice?.customerName);
  const clientName = printedCustomerName(note.invoice?.customerName, clientDisplayName(client, ""))
    || note.receivedByName;
  const clientAttn = overridden ? null : clientContactName(client);
  const clientAddress = client?.address ?? null;
  const clientAccountNumber = client?.accountNumber ?? null;
  const element = createElement(DeliveryNoteDocument as never, {
    branding: { ...branding, companyLogoUrl: logoUrl ?? null },
    deliveryNoteNumber: note.deliveryNoteNumber,
    deliveredAt: formatEATDocDateTime(note.deliveredAt),
    saleRef: sourceRef,
    clientName,
    clientAttn,
    clientPhone: client?.phone ?? null,
    clientAddress,
    clientAccountNumber,
    orderReference: note.invoice?.poNumber ?? null,
    subject: note.invoice?.subject ?? note.sale?.name ?? null,
    deliveredByName: note.deliveredByName,
    receivedByName: note.receivedByName,
    receivedBySignatureText: note.receivedBySignatureText,
    deliveryMethod: note.deliveryMethod,
    note: note.note,
    items: note.items.map((it) => ({ description: it.description, quantity: it.quantity })),
  });
  const pdf = await renderToBuffer(element as never);
  return { ok: true, buffer: Buffer.from(pdf), filename: safePdfFilename(`delivery-note-${note.deliveryNoteNumber}.pdf`) };
}

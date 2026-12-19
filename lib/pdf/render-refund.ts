import type { Prisma } from "@prisma/client";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { clientContactName, clientDisplayName } from "@/lib/client-name";
import { refundDisplayNumber } from "@/lib/commercial/legacy-references";
import { formatMoney } from "@/lib/currency";
import { formatEATDocDate } from "@/lib/date-eat";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import type { DocumentPdfResult } from "@/lib/pdf/document-renderers";
import { EagleInfoDocument, type EagleInfoLineItem } from "@/lib/pdf/EagleInfoDocument";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { methodWords } from "@/lib/pdf/pdf-text";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { prisma } from "@/lib/prisma";

/**
 * The refund document for one refund. Shared by the refund route and the
 * Claude connector; permission checks stay with the caller, which narrows the
 * lookup with `scope`. `jobId` lets the caller check that the job's module is on.
 */
export async function renderRefundPdf(
  orgId: string,
  id: string,
  scope: Prisma.RefundWhereInput = {},
): Promise<DocumentPdfResult & { jobId?: string | null }> {
  const refund = await prisma.refund.findFirst({
    where: { id, orgId, ...scope },
    select: {
      id: true,
      refundNumber: true,
      amount: true,
      currency: true,
      method: true,
      reference: true,
      note: true,
      refundedAt: true,
      invoice: {
        select: {
          invoiceNumber: true,
          client: { select: { fullName: true, phone: true, email: true, organization: true } },
          job: {
            select: {
              id: true,
              jobNumber: true,
              client: { select: { fullName: true, phone: true, email: true, organization: true } },
            },
          },
        },
      },
      sale: {
        select: {
          saleNumber: true,
          createdAt: true,
          client: { select: { fullName: true, phone: true, email: true, organization: true } },
        },
      },
      creditNote: {
        select: {
          creditNoteNumber: true,
          sale: { select: { client: { select: { fullName: true, phone: true, email: true, organization: true } } } },
          invoice: {
            select: {
              client: { select: { fullName: true, phone: true, email: true, organization: true } },
              job: { select: { client: { select: { fullName: true, phone: true, email: true, organization: true } } } },
            },
          },
        },
      },
      createdBy: { select: { name: true } },
    },
  });

  if (!refund) return { ok: false, status: 404, error: "Not found" };

  const [branding, logoUrl] = await Promise.all([
    getDocumentBrandingSettings(orgId),
    resolveInvoiceLogo(orgId),
  ]);
  const address = [branding.companyAddressLine1, branding.companyAddressLine2].filter(Boolean).join("\n");
  const recipient = refund.invoice?.job?.client
    ?? refund.invoice?.client
    ?? refund.sale?.client
    ?? refund.creditNote?.sale?.client
    ?? refund.creditNote?.invoice?.client
    ?? refund.creditNote?.invoice?.job?.client
    ?? null;
  // A sale is named by its date: older sales carry a 34-character number
  // (EAGLE-INFO-SOLUTIONS-S-251123-0001) that crowded the line. The number
  // still prints on the small line beneath, to match the client's receipt.
  const saleOnly = !refund.invoice && refund.sale ? refund.sale : null;
  const name = refund.invoice?.invoiceNumber
    ? `Refund for invoice ${refund.invoice.invoiceNumber}`
    : saleOnly
    ? `Refund for the sale of ${formatEATDocDate(saleOnly.createdAt)}`
    : refund.creditNote?.creditNoteNumber
    ? `Refund for credit note ${refund.creditNote.creditNoteNumber}`
    : "Refund";
  const detail = [
    saleOnly ? `Sale number: ${saleOnly.saleNumber}` : null,
    refund.reference ? `Reference: ${refund.reference}` : null,
  ].filter(Boolean).join(" · ");
  const refundNumber = refundDisplayNumber(refund);
  const lineItems: EagleInfoLineItem[] = [{
    name,
    sku: detail || null,
    quantity: 1,
    rate: formatMoney(refund.amount, refund.currency),
    amount: formatMoney(refund.amount, refund.currency),
  }];

  const docElement = createElement(EagleInfoDocument, {
    companyName: branding.companyName,
    companyAddress: address,
    companyPhone: branding.companyContacts || null,
    companyEmail: branding.companyEmail || null,
    companyWebsite: branding.companyWebsite || null,
    companyTaxId: branding.companyTaxId || null,
    companyLogoUrl: logoUrl || null,
    docTitle: "Refund",
    docNumber: refundNumber,
    docDate: formatEATDocDate(refund.refundedAt),
    termsLabel: "Method",
    terms: methodWords(refund.method),
    dueDate: null,
    clientName: clientDisplayName(recipient, "Walk-in"),
    clientAttn: clientContactName(recipient),
    clientEmail: recipient?.email ?? null,
    clientPhone: recipient?.phone ?? null,
    clientLocation: null,
    lineItems,
    subTotal: formatMoney(refund.amount, refund.currency),
    // The headline is the money that moved. "Balance due UGX 0" is true of a
    // refund and tells the reader nothing.
    headlineLabel: "Amount refunded",
    headlineAmount: formatMoney(refund.amount, refund.currency),
    totalLabel: "Refund total",
    totalAmount: formatMoney(refund.amount, refund.currency),
    // Money already returned: nothing paid in, nothing owed. The refund total
    // is the last figure.
    paymentMade: null,
    balanceDue: formatMoney(0, refund.currency),
    showBalance: false,
    notes: [
      // The line above names the source and the reference; only a credit note
      // behind an invoice or sale refund is left to say.
      refund.creditNote?.creditNoteNumber && !name.includes(refund.creditNote.creditNoteNumber)
        ? `Credit note: ${refund.creditNote.creditNoteNumber}`
        : null,
      refund.note,
      refund.createdBy?.name ? `Issued by: ${refund.createdBy.name}` : null,
    ].filter(Boolean).join("\n"),
    paymentTo: null,
    // Nothing internal on paper the client keeps (design review Z5b).
    termsText: null,
  });

  try {
    const pdf = await renderToBuffer(docElement as never);
    return { ok: true, buffer: Buffer.from(pdf), filename: safePdfFilename(`refund-${refundNumber}.pdf`), jobId: refund.invoice?.job?.id ?? null };
  } catch (error) {
    console.error("[refunds pdf]", error);
    return { ok: false, status: 500, error: "Refund PDF generation failed" };
  }
}

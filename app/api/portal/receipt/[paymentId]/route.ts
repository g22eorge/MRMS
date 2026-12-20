import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { legacyReceiptReference } from "@/lib/commercial/legacy-references";
import { formatEATDocDateTime } from "@/lib/date-eat";
import { NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { getPortalApiSession } from "@/lib/portal-auth";
import { portalSectionDenied } from "@/lib/portal/sections";
import { PaymentReceiptDocument } from "@/lib/pdf/PaymentReceiptDocument";
import { loadDocTrade } from "@/lib/trades/org-trade";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { pdfAttachmentResponse, safePdfFilename, pdfInline } from "@/lib/pdf/pdf-response";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, ctx: { params: Promise<{ paymentId: string }> }) {
  const inline = pdfInline(req.nextUrl.searchParams);
  const { paymentId } = await ctx.params;
  const session = await getPortalApiSession();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const documentsOff = await portalSectionDenied(session.org.id, "documents");
  if (documentsOff) return documentsOff;

  const payment = await prisma.payment.findFirst({
    where: { id: paymentId, orgId: session.org.id },
    select: {
      id: true, amount: true, currency: true, method: true, reference: true, receivedAt: true,
      createdBy: { select: { name: true } },
      sale: {
        select: {
          saleNumber: true, clientId: true, totalAmount: true, paidAmount: true,
          currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
        },
      },
      invoice: {
        select: {
          invoiceNumber: true, clientId: true, totalAmount: true, paidAmount: true,
          currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
          job: { select: { jobNumber: true, clientId: true } },
        },
      },
    },
  });
  if (!payment) return new Response("Not found", { status: 404 });

  // Isolation: the payment must belong to THIS customer (via its invoice's job/client or sale).
  const belongsToClient =
    payment.invoice?.job?.clientId === session.client.id ||
    payment.invoice?.clientId === session.client.id ||
    payment.sale?.clientId === session.client.id;
  if (!belongsToClient) return new Response("Not found", { status: 404 });

  const [branding, logoUrl, receipt] = await Promise.all([
    getDocumentBrandingSettings(session.org.id),
    resolveInvoiceLogo(session.org.id),
    prisma.receipt.findFirst({ where: { orgId: session.org.id, paymentId: payment.id }, select: { receiptNumber: true } }),
  ]);
  const currency = normalizeCurrency(payment.currency, session.org.baseCurrency);
  const docTrade = await loadDocTrade(session.org.id);
  const forLabel = payment.invoice?.job?.jobNumber
    ? `${docTrade.job} ${payment.invoice.job.jobNumber} (${payment.invoice.invoiceNumber})`
    : payment.invoice?.invoiceNumber
      ? `Invoice ${payment.invoice.invoiceNumber}`
      : payment.sale?.saleNumber
        ? `Sale ${payment.sale.saleNumber}`
        : "Payment";

  // Balance is total - credited - net paid, as on the staff receipt.
  const parentDoc = payment.invoice ?? payment.sale ?? null;
  const parentOwed = parentDoc ? documentOwed(parentDoc, session.org.baseCurrency) : null;
  const docPaid = parentOwed ? parentOwed.netPaid : null;
  const docBalance = parentOwed ? parentOwed.doc.owed : null;

  const element = createElement(PaymentReceiptDocument as never, {
    tradeTerms: docTrade.terms,
    branding: { ...branding, companyLogoUrl: logoUrl ?? null },
    receiptNumber: receipt?.receiptNumber ?? legacyReceiptReference(payment.id),
    receivedAt: formatEATDocDateTime(payment.receivedAt),
    method: payment.method.replaceAll("_", " "),
    reference: payment.reference,
    amountLabel: formatMoney(payment.amount, currency),
    paidLabel: docPaid != null ? formatMoney(docPaid, currency) : null,
    balanceLabel: docBalance != null ? formatMoney(docBalance, currency) : null,
    forLabel,
    receivedBy: payment.createdBy?.name ?? session.org.name,
    clientName: session.client.fullName,
    clientOrganization: session.client.organization,
    clientPhone: null,
  });

  const pdf = await renderToBuffer(element as never);
  return pdfAttachmentResponse(new Uint8Array(pdf), safePdfFilename(`receipt-${receipt?.receiptNumber ?? payment.id.slice(0, 8)}.pdf`), inline);
}

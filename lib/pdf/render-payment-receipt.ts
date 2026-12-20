import type { Prisma } from "@prisma/client";
import { renderToBuffer } from "@react-pdf/renderer";
import { createElement } from "react";

import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { legacyReceiptReference } from "@/lib/commercial/legacy-references";
import { amountInWords } from "@/lib/amount-in-words";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { formatEATDocDateTime } from "@/lib/date-eat";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import type { DocumentPdfResult } from "@/lib/pdf/document-renderers";
import { PaymentReceiptDocument } from "@/lib/pdf/PaymentReceiptDocument";
import { loadDocTrade } from "@/lib/trades/org-trade";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { prisma } from "@/lib/prisma";

function prettyEnum(value: string) {
  return value.replaceAll("_", " ");
}

/**
 * The receipt for one payment. Shared by the receipt route and the Claude
 * connector; permission checks stay with the caller, which narrows the lookup
 * with `scope` (branch, own documents). `jobId` lets the caller check that the
 * job's module is on.
 */
export async function renderPaymentReceiptPdf(
  orgId: string,
  id: string,
  opts: { baseCurrency: string; receivedByFallback: string | null; scope?: Prisma.PaymentWhereInput },
): Promise<DocumentPdfResult & { jobId?: string | null }> {
  const scope = opts.scope ?? {};
  const payment = await prisma.payment.findFirst({
    where: { id, orgId, ...scope },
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
              currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
              subtotal: true, discountAmount: true, vatAmount: true, taxApplicable: true,
              client: { select: { fullName: true, organization: true, phone: true, address: true, accountNumber: true } },
              items: {
                select: { description: true, quantity: true, unitPrice: true, lineTotal: true },
                orderBy: { createdAt: "asc" },
              },
            },
          },
      // invoice.client as well as invoice.job.client: an invoice raised without
      // a job — a straight sale of goods — carries its customer directly, and
      // reading only the job's meant the receipt printed "Received from: —"
      // for every one of them.
          invoice: {
            select: {
              id: true, invoiceNumber: true, customerName: true, totalAmount: true, paidAmount: true,
              currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
              client: { select: { fullName: true, organization: true, phone: true, address: true, accountNumber: true } },
              lines: {
                select: { description: true, quantity: true, unitPrice: true, lineTotal: true, taxAmount: true },
                orderBy: { createdAt: "asc" },
              },
              job: { select: { id: true, jobNumber: true, client: { select: { fullName: true, organization: true, phone: true, address: true, accountNumber: true } } } },
            },
          },
    },
  });

  if (!payment) return { ok: false, status: 404, error: "Not found" };

  const [branding, logoUrl] = await Promise.all([
    getDocumentBrandingSettings(orgId),
    resolveInvoiceLogo(orgId),
  ]);
  const receipt = await prisma.receipt.findFirst({
    where: { orgId, paymentId: payment.id },
    select: { receiptNumber: true },
  });
  const currency = normalizeCurrency(payment.currency, opts.baseCurrency);
  const docTrade = await loadDocTrade(orgId);
  const forLabel = payment.invoice?.job?.jobNumber
    ? `${docTrade.job} ${payment.invoice.job.jobNumber} (${payment.invoice.invoiceNumber})`
    : payment.sale?.saleNumber
      ? `Sale ${payment.sale.saleNumber}`
      : payment.invoice?.invoiceNumber
        ? `Invoice ${payment.invoice.invoiceNumber}`
        : "Payment";

  // An admin-set name on the invoice is what its receipts print too.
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

  // Cumulative paid + outstanding balance on the linked invoice/sale, so the
  // receipt shows real "Amount paid" and "Balance due" (not a hardcoded zero).
  // Balance is total - credited - net paid (lib/commercial/amount-owed).
  const docTotal = payment.invoice?.totalAmount ?? payment.sale?.totalAmount ?? null;
  const parentDoc = payment.invoice ?? payment.sale ?? null;
  const parentOwed = parentDoc ? documentOwed(parentDoc, opts.baseCurrency) : null;
  const docPaid = parentOwed ? parentOwed.netPaid : null;
  const docBalance = parentOwed ? parentOwed.doc.owed : null;

  // What the money was actually for. The receipt used to print one made-up line
  // reading "Payment received - Invoice X", so a customer who paid for two items
  // got a receipt naming neither, and had no document tying the amount to goods.
  // A partial payment still lists everything: the lines describe the debt, and
  // Total / Payment Made / Balance Due below them say how much of it is settled.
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

  // With real lines on the page the money column has to reconcile: they sum to
  // the subtotal, not to the total. Printing the total alone would give a table
  // whose rows visibly do not add up to the figure beneath them wherever tax or
  // a discount applies. The two documents keep their breakdown in different
  // places — an invoice carries tax per line, a sale carries it on the document
  // — so each is read the way its own PDF route already reads it.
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
    receivedAt: formatEATDocDateTime(payment.receivedAt),
    method: prettyEnum(payment.method),
    reference: payment.reference,
    amountLabel: formatMoney(payment.amount, currency),
    paidLabel: docPaid != null ? formatMoney(docPaid, currency) : null,
    balanceLabel: docBalance != null ? formatMoney(docBalance, currency) : null,
    forLabel,
    receivedBy: payment.createdBy?.name ?? opts.receivedByFallback,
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
  return {
    ok: true,
    buffer: Buffer.from(pdf),
    filename: safePdfFilename(`receipt-${receipt?.receiptNumber ?? payment.id.slice(0, 8)}.pdf`),
    jobId: payment.invoice?.job?.id ?? null,
  };
}

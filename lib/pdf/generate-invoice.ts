import { printedCustomerName } from "@/lib/documents/printed-customer";
import { invoiceTerms } from "@/lib/quote-terms";
import { loadDocTrade } from "@/lib/trades/org-trade";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { createElement } from "react";
import { amountInWords } from "@/lib/amount-in-words";
import { renderToBuffer } from "@react-pdf/renderer";

import { getClientBill } from "@/lib/billing";
import { formatEATDocDate } from "@/lib/date-eat";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { canGenerateInvoiceForStatus, deriveDocNumberFromJob } from "@/lib/documents";
import { compactText, compactListText, prettyEnum, resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import type { PdfLineItem } from "@/lib/pdf/pdf-line-items";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { InvoiceTemplateComponent, resolveTemplateKey } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { INVOICE_NOT_READY } from "@/lib/commercial/job-invoice";
import { printedDeviceName } from "@/lib/jobs/device-name";

export type GenerateInvoiceResult =
  | { ok: true; buffer: Buffer; filename: string; invoiceNumber: string; clientPhone: string }
  | { ok: false; error: string };

/**
 * Render a job's invoice PDF. Reads only; it never issues an invoice or
 * allocates a number. Run issueJobInvoice first when the PDF is going to the
 * customer.
 */
export async function generateInvoiceBuffer(
  jobId: string,
  staffName: string,
  staffRole: string,
  expectedOrgId?: string,
): Promise<GenerateInvoiceResult> {
  const job = await prisma.job.findUnique({
    where: expectedOrgId ? { id: jobId, orgId: expectedOrgId } : { id: jobId },
    select: {
      id: true, jobNumber: true, status: true, repairPath: true,
      invoiceNumber: true, invoiceIssuedAt: true, quotationNumber: true,
      orgId: true,
      deviceType: true, brand: true, model: true, serialOrImei: true,
      accessories: true, physicalNotes: true, issueDescription: true,
      diagnosisNotes: true, externalDiagnosis: true, recommendedRepair: true,
      recommendationOption: true, clientConversationNote: true,
      partsNeeded: true, clientBill: true, vatApplicable: true,
      serviceType: true, softwareOsInstall: true, softwareDriversUpdates: true,
      softwareDataBackupRestore: true, softwareAccountSetup: true,
      softwarePerformanceTune: true, softwareThirdPartyApps: true,
      workDone: true, partsReplaced: true,
      clientApproved: true, approvalDate: true, quotedAt: true,
      repairTimeline: true, timelineNote: true, technicianNotes: true, statusNote: true,
      receivedAt: true, completedAt: true, closedAt: true,
      client: { select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true, accountNumber: true } },
    },
  });

  if (!job) return { ok: false, error: "Job not found" };

  // Pull Invoice record (if one exists) to get line items and document type
  const invoiceRecord = await prisma.invoice.findUnique({
    where: { jobId: job.id },
    select: {
      invoiceNumber: true,
      status: true,
      issuedAt: true,
      invoiceType: true,
      dueDate: true,
      paidAmount: true,
      totalAmount: true,
      creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      lines: {
        select: {
          description: true, quantity: true, unitPrice: true,
          discountAmount: true, lineTotal: true, taxAmount: true,
        },
        orderBy: { createdAt: "asc" },
      },
    },
  }).catch(() => null);

  // A deposit issues the invoice before the job is ready, and the job page
  // lists it, so an issued invoice prints at any stage. Without one, the
  // invoice waits for the job to be ready.
  if (!canGenerateInvoiceForStatus(job.status) && (!invoiceRecord || invoiceRecord.status === "VOID")) {
    return { ok: false, error: INVOICE_NOT_READY };
  }

  const orgId = job.orgId ?? undefined;
  const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true, baseCurrency: true } }).catch(() => null) : null;
  const currency = normalizeCurrency(org?.baseCurrency, "UGX");
  const branding = await getDocumentBrandingSettings(orgId);
  const templateKey = resolveTemplateKey({
    kind: "INVOICE",
    requestedKey: (branding as unknown as { invoiceTemplateKey?: string | null }).invoiceTemplateKey,
    plan: org?.plan ?? "STARTER",
  });
  const InvoiceDoc = InvoiceTemplateComponent(templateKey);
  // An issued invoice prints what it was issued for (owner 2026-12-08, lock
  // once invoiced), not the job's bill as it stands now. A job with no invoice
  // yet (a preview) prints the bill.
  const clientBill = invoiceRecord ? invoiceRecord.totalAmount : getClientBill(job) ?? 0;
  const paidAmount = Math.max(0, invoiceRecord?.paidAmount ?? 0);
  // After credit notes (lib/commercial/amount-owed). This PDF is in base currency.
  const owed = documentOwed({ totalAmount: clientBill, paidAmount, currency, creditNotes: invoiceRecord?.creditNotes }, currency);
  const balanceDue = owed.doc.owed;
  const vatRate = Math.max(0, branding.vatRatePercent) / 100;
  // The VAT on an issued invoice is what its lines carry.
  const lineTax = invoiceRecord?.lines.length ? invoiceRecord.lines.reduce((sum, l) => sum + (l.taxAmount ?? 0), 0) : null;
  const vatApplicable = lineTax !== null ? lineTax > 0 : job.vatApplicable ?? branding.vatDefaultApplicable;
  const vatAmount =
    lineTax !== null ? lineTax : vatApplicable && clientBill > 0 ? Math.max(clientBill - clientBill / (1 + vatRate), 0) : 0;
  const repairCost = clientBill - vatAmount;

  // Build line items from Invoice.lines (if any)
  const rawLines = invoiceRecord?.lines ?? [];
  const lineItems: PdfLineItem[] | undefined = rawLines.length > 0
    ? rawLines.map((l) => ({
        description: l.description,
        quantity:    l.quantity,
        unitPrice:   formatMoney(l.unitPrice, currency),
        discount:    l.discountAmount > 0 ? formatMoney(l.discountAmount, currency) : undefined,
        lineTotal:   formatMoney(l.lineTotal, currency),
      }))
    : undefined;

  // Determine document mode from invoice type
  const invType = invoiceRecord?.invoiceType;
  const documentMode =
    invType === "MERCHANDISE" ? "PRODUCT" :
    invType === "SERVICE"     ? "SERVICE" :
    invType === "CONTRACT"    ? "CONTRACT" :
    "REPAIR";
  // The date it was issued, not today: a re-download must not re-date it.
  const issuedAtDate = invoiceRecord?.issuedAt ?? job.invoiceIssuedAt ?? new Date();
  const dueDate = new Date(issuedAtDate);
  dueDate.setDate(dueDate.getDate() + branding.quoteValidityDays);
  const logoUrl = await resolveInvoiceLogo(orgId);
  const normalizedFooterText = (branding.footerText ?? "").trim();
  // Print the quotation number the customer actually received, not a fresh
  // derivation of it — otherwise the invoice cites a quote number that was
  // never on any quote.
  const quotationNumber = job.quotationNumber?.trim() || deriveDocNumberFromJob(job.jobNumber, "QT");
  // The number this invoice was issued under. Rendering never issues: that is
  // issueJobInvoice (lib/commercial/job-invoice.ts), which callers run first
  // when the PDF is going to the customer. A job with no invoice yet prints a
  // number derived from the job, on a PDF that is not an issued invoice (the
  // read-only workspace preview, the client portal before issue).
  const invoiceNumber =
    invoiceRecord?.invoiceNumber ?? (job.invoiceNumber?.trim() || deriveDocNumberFromJob(job.jobNumber, "INV"));

  // The name an admin may have set on this job's invoice.
  const printedOverride = (await prisma.invoice
    .findFirst({ where: { jobId: job.id, orgId: job.orgId }, select: { customerName: true } })
    .catch(() => null))?.customerName ?? null;

  const docTrade = orgId ? await loadDocTrade(orgId) : null;
  const tradeWords = docTrade && !docTrade.repair && orgId ? await loadScreenWords(orgId) : null;
  const docElement = createElement(InvoiceDoc as never, {
    trade: tradeWords ? { Item: tradeWords.Item } : null,
    companyName: branding.companyName,
    companyTagline: branding.companyTagline ?? "",
    companyAddressLine1: branding.companyAddressLine1,
    companyAddressLine2: branding.companyAddressLine2,
    companyContacts: branding.companyContacts,
    companyEmail: branding.companyEmail ?? "",
    companyWebsite: branding.companyWebsite ?? "",
    companyTaxId: branding.companyTaxId || null,
    companyLogoUrl: logoUrl,
    paymentInstructions: (branding as unknown as { paymentInstructions?: string | null }).paymentInstructions ?? "",
    documentTitle: "INVOICE",
    quotationNumber,
    invoiceNumber,
    dateIssued: formatEATDocDate(issuedAtDate),
    validUntil: formatEATDocDate(dueDate),
    repairId: job.jobNumber,
    preparedByName: staffName,
    preparedByRole: staffRole,
    // An admin-set name on the job's document replaces the client's name and
    // organisation on the page; the client record is untouched.
    clientName: printedCustomerName(printedOverride, job.client.fullName),
    clientPhone: job.client.phone,
    clientEmail: compactText(job.client.email, 36),
    clientOrganization: printedOverride?.trim() ? "" : compactText(job.client.organization, 40),
    clientAddress: compactText(job.client.address, 60),
    clientAccountNumber: job.client.accountNumber ?? null,
    deviceType: prettyEnum(job.deviceType),
    deviceLabel: compactText(tradeWords ? (job.model || job.brand) : printedDeviceName(job.brand, job.model), 45),
    serialOrImei: compactText(job.serialOrImei, 30),
    accessories: compactText(job.accessories, 60),
    physicalCondition: compactText(job.physicalNotes, 80),
    customerIssue: compactListText(job.issueDescription, 180),
    diagnosisSummary: compactListText(job.diagnosisNotes ?? job.externalDiagnosis, 180),
    scopeOfWork: compactListText(job.recommendedRepair ?? job.workDone, 180),
    workDone: compactListText(job.workDone, 180),
    partsReplaced: compactListText(job.partsReplaced, 180),
    repairCost: formatMoney(repairCost, currency),
    vatApplicable,
    vatLabel: `${branding.vatLabel ?? "VAT"} (${branding.vatRatePercent ?? 0}%)`,
    vatAmount: formatMoney(vatAmount, currency),
    totalAmountPayable: formatMoney(clientBill, currency),
    amountWords: amountInWords(clientBill, currency),
    // Actual money received on the linked invoice, and the resulting balance —
    // not the old clientApproved-based guess, so the PDF matches the job's money panel.
    creditedAmount: owed.credited > 0 ? formatMoney(owed.credited, currency) : null,
    paymentMade: formatMoney(paidAmount, currency),
    balanceDue: formatMoney(balanceDue, currency),
    estimatedDuration: compactText(job.repairTimeline ?? job.timelineNote, 60),
    approvalStatus: job.clientApproved === true ? "Approved" : "Not recorded",
    recommendation: compactText(job.recommendationOption ?? job.recommendedRepair, 80),
    notes: compactListText(job.technicianNotes ?? job.statusNote, 160),
    // A trade bill cleared by a credit note is not stamped Paid (cancelled job).
    isPaid: balanceDue <= 0 && clientBill > 0 && !(tradeWords && owed.credited > 0 && paidAmount < clientBill),
    status: prettyEnum(job.status),
    currency,
    // Invoice terms, not the quotation wording stored in Branding: payment,
    // ownership until paid, and the repair clauses that still apply.
    termsText: invoiceTerms(branding.termsText, "REPAIR", { companyName: branding.companyName, companyTagline: branding.companyTagline, trade: docTrade ? docTrade.terms : null }),
    footerText: normalizedFooterText,
    // No terms row: "Net 30 days" was the quotation's validity, and the printed
    // terms already say an invoice with no due date is due on receipt (AI2a).
    // Only a due date someone set on the invoice. The date worked out above
    // from the quotation validity is not one, and printed as if it were.
    dueDate: invoiceRecord?.dueDate ? formatEATDocDate(invoiceRecord.dueDate) : null,
    paymentTo: (branding as unknown as { paymentInstructions?: string | null }).paymentInstructions ?? null,
    signatureCompanyLabel: branding.signatureCompanyLabel ?? "Company",
    signatureClientLabel: branding.signatureClientLabel ?? "Client",
    lineItems,
    documentMode,
    subtotalValue: lineItems ? formatMoney(repairCost, currency) : undefined,
  });

  try {
    const pdf = await renderToBuffer(docElement as never);
    return {
      ok: true,
      buffer: Buffer.from(pdf),
      filename: safePdfFilename(`invoice-${job.jobNumber}.pdf`),
      invoiceNumber,
      clientPhone: job.client.phone,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown PDF generation error";
    return { ok: false, error: `Invoice PDF generation failed: ${message}` };
  }
}

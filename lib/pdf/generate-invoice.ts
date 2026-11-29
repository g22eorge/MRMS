import { printedCustomerName } from "@/lib/documents/printed-customer";
import { invoiceTerms } from "@/lib/quote-terms";
import { createElement } from "react";
import { amountInWords } from "@/lib/amount-in-words";
import { renderToBuffer } from "@react-pdf/renderer";

import { getClientBill } from "@/lib/billing";
import { formatEATDocDate } from "@/lib/date-eat";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { nextAvailableInvoiceNumber } from "@/lib/commercial/document-workflow";
import { canGenerateInvoiceForStatus, deriveDocNumberFromJob } from "@/lib/documents";
import { compactText, compactListText, prettyEnum, resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import type { PdfLineItem } from "@/lib/pdf/pdf-line-items";
import { InvoiceTemplateComponent, resolveTemplateKey } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";
import { syncJobInvoiceLines } from "@/lib/commercial/job-invoice-lines";
import { syncInvoicePaymentState } from "@/lib/commercial/payment-sync";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";

export type GenerateInvoiceResult =
  | { ok: true; buffer: Buffer; filename: string; invoiceNumber: string; clientPhone: string }
  | { ok: false; error: string };

export type GenerateInvoiceOptions = {
  /** HTTP download: create/update Invoice row with org-scoped numbering */
  persistInvoiceRecord?: boolean;
  /** Skip all DB writes (read-only re-download of an existing invoice) */
  skipPersist?: boolean;
};

export async function generateInvoiceBuffer(
  jobId: string,
  staffName: string,
  staffRole: string,
  staffUserId?: string,
  expectedOrgId?: string,
  options: GenerateInvoiceOptions = {},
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
  if (!canGenerateInvoiceForStatus(job.status)) {
    return { ok: false, error: "Invoice can only be generated after repair reaches pickup/completion stage" };
  }

  // Pull Invoice record (if one exists) to get line items and document type
  const invoiceRecord = await prisma.invoice.findUnique({
    where: { jobId: job.id },
    select: {
      invoiceType: true,
      paidAmount: true,
      creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      lines: {
        select: {
          description: true, quantity: true, unitPrice: true,
          discountAmount: true, lineTotal: true,
        },
        orderBy: { createdAt: "asc" },
      },
    },
  }).catch(() => null);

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
  const clientBill = getClientBill(job) ?? 0;
  const paidAmount = Math.max(0, invoiceRecord?.paidAmount ?? 0);
  // After credit notes (lib/commercial/amount-owed). This PDF is in base currency.
  const owed = documentOwed({ totalAmount: clientBill, paidAmount, currency, creditNotes: invoiceRecord?.creditNotes }, currency);
  const balanceDue = owed.doc.owed;
  const vatApplicable = job.vatApplicable ?? true;
  const vatRate = Math.max(0, branding.vatRatePercent) / 100;
  const repairCost = vatApplicable && clientBill > 0 ? clientBill / (1 + vatRate) : clientBill;
  const vatAmount = vatApplicable ? Math.max(clientBill - repairCost, 0) : 0;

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
  const issuedAtDate = new Date();
  const dueDate = new Date(issuedAtDate);
  dueDate.setDate(dueDate.getDate() + branding.quoteValidityDays);
  const paymentTerms = branding.termsText ? `Net ${branding.quoteValidityDays} days` : "Due on receipt";
  const logoUrl = await resolveInvoiceLogo(orgId);
  const normalizedFooterText = (branding.footerText ?? "").trim();
  // Print the quotation number the customer actually received, not a fresh
  // derivation of it — otherwise the invoice cites a quote number that was
  // never on any quote.
  const quotationNumber = job.quotationNumber?.trim() || deriveDocNumberFromJob(job.jobNumber, "QT");
  // Only a number this job has already been issued may be reused. A number
  // derived from the job number must never reach the allocator: job numbering
  // has changed shape four times, and deriving from it is what put four
  // different formats into the invoice book. Jobs still open from the dash era
  // would keep minting fresh legacy invoices today. Without a stored
  // number the invoice takes the next TAG/INV/YYYY/MM/NNN from the monthly
  // DocumentSequence counter, which is what standalone invoices have always done.
  const storedInvoiceNumber = job.invoiceNumber?.trim() || null;
  // Read-only workspaces render without persisting, so there is no allocation
  // to show; the derived number stands in on a PDF that is never issued.
  const unpersistedInvoiceNumber = storedInvoiceNumber ?? deriveDocNumberFromJob(job.jobNumber, "INV");
  let invoiceNumber = unpersistedInvoiceNumber;
  const invoiceTotal = clientBill;

  if (options.skipPersist) {
    invoiceNumber = unpersistedInvoiceNumber;
  } else if (options.persistInvoiceRecord && orgId) {
    try {
      invoiceNumber = await prisma.$transaction(async (tx) => {
        const existingInvoice = await tx.invoice.findFirst({
          where: { orgId, jobId: job.id },
          select: { id: true, invoiceNumber: true },
        });
        const safeInvoiceNumber = await nextAvailableInvoiceNumber(
          tx,
          orgId,
          existingInvoice?.invoiceNumber ?? storedInvoiceNumber,
          existingInvoice?.id,
        );

        if (existingInvoice) {
          await tx.invoice.update({
            where: { id: existingInvoice.id },
            data: {
              invoiceNumber: safeInvoiceNumber,
              issuedAt: issuedAtDate,
              totalAmount: invoiceTotal,
              status: invoiceTotal <= 0 ? "PAID" : "ISSUED",
              ...(job.client?.id ? { clientId: job.client.id } : {}),
            },
          });
        } else {
          await tx.invoice.create({
            data: {
              orgId,
              jobId: job.id,
              // Without clientId the invoice never appears on the client's
              // statement or in receivables, however much it is worth.
              clientId: job.client?.id ?? null,
              invoiceNumber: safeInvoiceNumber,
              issuedAt: issuedAtDate,
              totalAmount: invoiceTotal,
              status: invoiceTotal <= 0 ? "PAID" : "ISSUED",
            },
          });
        }

        // Itemise the repair on whichever invoice row we just wrote, so the
        // line-item block and the subtotal the PDF prints describe the same
        // money — and so the invoice can be credited line by line.
        const persisted = await tx.invoice.findFirst({
          where: { orgId, jobId: job.id },
          select: { id: true },
        });
        if (persisted) {
          await syncJobInvoiceLines(tx, {
            orgId,
            invoiceId: persisted.id,
            job,
            clientBill: invoiceTotal,
            currency,
          });
          // Rewriting the total must not strand a paid invoice as ISSUED:
          // recompute paid state from the payments so a covered invoice
          // leaves the collectables list (and the job mirrors paid).
          await syncInvoicePaymentState(tx, {
            orgId,
            invoiceId: persisted.id,
            baseCurrency: org?.baseCurrency ?? currency,
          });
        }

        await tx.job.update({
          where: { id: job.id },
          data: {
            invoiceIssuedAt: issuedAtDate,
            invoiceNumber: safeInvoiceNumber,
          },
        });

        return safeInvoiceNumber;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to persist invoice record";
      return { ok: false, error: message };
    }

    if (staffUserId) {
      await prisma.auditLog.create({
        data: {
          jobId: job.id,
          userId: staffUserId,
          action: "INVOICE_GENERATED",
          detail: JSON.stringify({ invoiceNumber }),
          orgId: job.orgId,
        },
      }).catch(() => null);
    }
  } else if (staffUserId) {
    // Renders and sends a PDF without creating an Invoice row — but it still
    // stamps the number onto the job, so the number has to be a real one.
    // Stamping a job-derived number here is what seeded Job.invoiceNumber with
    // the dash-era formats that the persist path above then faithfully reused;
    // the WhatsApp send, the PDF queue and the plain download all land here.
    // Allocating burns a sequence number without an Invoice row, which is the
    // right trade: the number is printed and sent, so it is genuinely spent.
    try {
      invoiceNumber = await prisma.$transaction(async (tx) => {
        // If this job already has an Invoice row, that row's number is the
        // invoice's number. Without excluding it, the allocator saw the job's
        // own invoice holding the stored number, called it taken, and minted
        // another on every WhatsApp send or download: the job then carried a
        // number its invoice did not, and one was burned each time.
        const ownInvoice = orgId
          ? await tx.invoice.findFirst({
              where: { orgId, jobId: job.id },
              select: { id: true, invoiceNumber: true },
            })
          : null;
        const allocated = orgId
          ? await nextAvailableInvoiceNumber(
              tx,
              orgId,
              ownInvoice?.invoiceNumber ?? storedInvoiceNumber,
              ownInvoice?.id,
            )
          : unpersistedInvoiceNumber;
        await tx.job.update({
          where: { id: job.id },
          data: { invoiceIssuedAt: issuedAtDate, invoiceNumber: allocated },
        });
        await tx.auditLog.create({
          data: {
            jobId: job.id,
            userId: staffUserId,
            action: "INVOICE_GENERATED",
            detail: JSON.stringify({ invoiceNumber: allocated }),
            orgId: job.orgId,
          },
        });
        return allocated;
      });
    } catch {
      invoiceNumber = unpersistedInvoiceNumber;
    }
  }

  // The name an admin may have set on this job's invoice.
  const printedOverride = (await prisma.invoice
    .findFirst({ where: { jobId: job.id, orgId: job.orgId }, select: { customerName: true } })
    .catch(() => null))?.customerName ?? null;

  const docElement = createElement(InvoiceDoc as never, {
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
    deviceLabel: compactText(`${job.brand} ${job.model}`, 45),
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
    isPaid: balanceDue <= 0 && clientBill > 0,
    status: prettyEnum(job.status),
    currency,
    // Invoice terms, not the quotation wording stored in Branding: payment,
    // ownership until paid, and the repair clauses that still apply.
    termsText: invoiceTerms(branding.termsText, "REPAIR", { companyName: branding.companyName, companyTagline: branding.companyTagline }),
    footerText: normalizedFooterText,
    paymentTerms,
    dueDate: formatEATDocDate(dueDate),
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
      filename: `invoice-${job.jobNumber}.pdf`,
      invoiceNumber,
      clientPhone: job.client.phone,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown PDF generation error";
    return { ok: false, error: `Invoice PDF generation failed: ${message}` };
  }
}

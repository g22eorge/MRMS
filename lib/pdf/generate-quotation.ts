import { printedCustomerName } from "@/lib/documents/printed-customer";
import { EIS_ORG_ID } from "@/lib/org";
import { createElement } from "react";
import { amountInWords } from "@/lib/amount-in-words";
import { renderToBuffer } from "@react-pdf/renderer";

import { getClientBill } from "@/lib/billing";
import { formatEATDocDate } from "@/lib/date-eat";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { canGenerateQuotationForStatus, deriveDocNumberFromJob } from "@/lib/documents";
import { compactText, compactListText, prettyEnum, resolveInvoiceLogo } from "@/lib/pdf/pdf-utils";
import { safePdfFilename } from "@/lib/pdf/pdf-response";
import { QuotationTemplateComponent, resolveTemplateKey } from "@/lib/pdf/templates";
import { prisma } from "@/lib/prisma";

import { quotationTerms } from "@/lib/quote-terms";
import { loadDocTrade } from "@/lib/trades/org-trade";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { defaultQuotationPromo } from "@/lib/pdf/QuotationPromoStrip";
import { printedDeviceName } from "@/lib/jobs/device-name";
export type GenerateQuotationResult =
  | { ok: true; buffer: Buffer; filename: string; quotationNumber: string; clientPhone: string }
  | { ok: false; error: string };

export async function generateQuotationBuffer(
  jobId: string,
  staffName: string,
  staffRole: string,
  expectedOrgId?: string,
): Promise<GenerateQuotationResult> {
  const job = await prisma.job.findUnique({
    where: expectedOrgId ? { id: jobId, orgId: expectedOrgId } : { id: jobId },
    select: {
      id: true, jobNumber: true, status: true, repairPath: true,
      orgId: true,
      deviceType: true, brand: true, model: true, serialOrImei: true,
      accessories: true, physicalNotes: true, issueDescription: true,
      diagnosisNotes: true, externalDiagnosis: true, recommendedRepair: true,
      recommendationOption: true, clientConversationNote: true, partsNeeded: true,
      clientBill: true, vatApplicable: true, clientApproved: true,
      quotedAt: true, quotationNumber: true, quotedAmount: true, quotedVatApplicable: true, repairTimeline: true, workDone: true,
      client: { select: { id: true, fullName: true, phone: true, email: true, organization: true, address: true, accountNumber: true } },
    },
  });

  if (!job) return { ok: false, error: "Job not found" };
  if (!canGenerateQuotationForStatus(job.status)) {
    return { ok: false, error: "Quotation can only be generated after diagnosis starts" };
  }

  const orgId = job.orgId ?? undefined;
  const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { plan: true, baseCurrency: true } }).catch(() => null) : null;
  const currency = normalizeCurrency(org?.baseCurrency, "UGX");
  const branding = await getDocumentBrandingSettings(orgId);
  const templateKey = resolveTemplateKey({
    kind: "QUOTATION",
    requestedKey: (branding as unknown as { quotationTemplateKey?: string | null }).quotationTemplateKey,
    plan: org?.plan ?? "STARTER",
  });
  const QuoteDoc = QuotationTemplateComponent(templateKey);
  // The figures stored when the number was issued (finding 68); a quotation
  // not issued yet, or issued before they were stored, shows the bill.
  const bill = job.quotedAmount ?? getClientBill(job) ?? 0;
  const vatApplicable = job.quotedVatApplicable ?? job.vatApplicable ?? branding.vatDefaultApplicable;
  const vatRate = Math.max(0, branding.vatRatePercent) / 100;
  const repairCost = vatApplicable && bill > 0 ? bill / (1 + vatRate) : bill;
  const vatAmount = vatApplicable ? Math.max(bill - repairCost, 0) : 0;
  const issuedAtDate = job.quotedAt ?? new Date();
  const dueDate = new Date(issuedAtDate);
  dueDate.setDate(dueDate.getDate() + branding.quoteValidityDays);
  const logoUrl = await resolveInvoiceLogo(orgId);
  // Read only (issue #30). The number and the quoted date are stored by
  // issueJobQuotation when the quotation is sent or downloaded by staff; a
  // quotation not issued yet (a portal view, a preview) prints the number
  // derived from the job number until then.
  const quotationNumber = job.quotationNumber?.trim() || deriveDocNumberFromJob(job.jobNumber, "QT");

  // The name an admin may have set on this job's latest quotation.
  const printedOverride = (await prisma.quotation
    .findFirst({ where: { jobId: job.id, orgId: job.orgId }, orderBy: { createdAt: "desc" }, select: { customerName: true } })
    .catch(() => null))?.customerName ?? null;

  // A business in another trade prints its own words and no repair shop's
  // list of services (the strip below lists a device repairer's).
  const docTrade = orgId ? await loadDocTrade(orgId) : null;
  const tradeWords = docTrade && !docTrade.repair && orgId ? await loadScreenWords(orgId) : null;

  const docElement = createElement(QuoteDoc as never, {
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
    quotationNumber,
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
    accessories: compactText(job.accessories, 45),
    physicalCondition: compactText(job.physicalNotes, 45),
    customerIssue: compactText(job.issueDescription, 85),
    diagnosisSummary: compactListText(job.diagnosisNotes ?? job.externalDiagnosis, 180),
    scopeOfWork: compactListText(
      [job.recommendedRepair, job.partsNeeded, job.workDone].filter(Boolean).join("\n") ||
        "To be confirmed after client approval",
      260,
    ),
    repairCost: formatMoney(repairCost, currency),
    vatApplicable,
    vatLabel: `${branding.vatLabel} (${branding.vatRatePercent}%)`,
    vatAmount: formatMoney(vatAmount, currency),
    totalAmountPayable: formatMoney(bill, currency),
    amountWords: amountInWords(bill, currency),
    estimatedDuration: compactText(job.repairTimeline, 35),
    approvalStatus:
      job.clientApproved === true ? "Approved"
      : job.clientApproved === false ? "Declined"
      : "Awaiting approval",
    recommendation: job.recommendationOption
      ? compactListText(prettyEnum(job.recommendationOption), 120)
      : "",
    notes: compactListText(job.clientConversationNote, 180),
    status: prettyEnum(job.status),
    currency,
    termsText: quotationTerms(branding.termsText, "REPAIR", { companyName: branding.companyName, companyTagline: branding.companyTagline, validityDays: branding.quoteValidityDays, trade: docTrade ? docTrade.terms : null }),
    paymentTerms: branding.termsText ? `Net ${branding.quoteValidityDays} days` : "Due on receipt",
    dueDate: formatEATDocDate(dueDate),
    // Eagle Info's own services: its quotations only (owner, 2026-12-21).
    promo: !tradeWords && orgId === EIS_ORG_ID ? defaultQuotationPromo(branding.companyName) : null,
    trade: tradeWords ? { Item: tradeWords.Item } : null,
    footerText: branding.footerText,
    signatureCompanyLabel: branding.signatureCompanyLabel,
    signatureClientLabel: branding.signatureClientLabel,
  });

  const pdf = await renderToBuffer(docElement as never);
  return {
    ok: true,
    buffer: Buffer.from(pdf),
    filename: safePdfFilename(`quotation-${job.jobNumber}.pdf`),
    quotationNumber,
    clientPhone: job.client.phone,
  };
}

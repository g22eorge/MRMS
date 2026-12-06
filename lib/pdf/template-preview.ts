/**
 * The sample document behind Settings > Document templates > Preview.
 *
 * One place builds it so the preview route and the test that renders every
 * template (tests/unit/template-previews.test.ts) show the same thing. The
 * data is invented: no real job or client appears in a preview.
 */
import { collectionTerms } from "@/lib/pdf/pdf-text";
import { createElement } from "react";

import type { getDocumentBrandingSettings } from "@/lib/document-branding";
import {
  type DocKind,
  type TemplateKey,
  InvoiceTemplateComponent,
  JobCardTemplateComponent,
  QuotationTemplateComponent,
  ReceiptTemplateComponent,
} from "@/lib/pdf/templates";
import { invoiceTerms, quotationTerms } from "@/lib/quote-terms";

type Branding = Awaited<ReturnType<typeof getDocumentBrandingSettings>>;

// ── Sample / dummy data ───────────────────────────────────────────────────────

const SAMPLE = {
  companyName:       "Eagle Info Tech Ltd",
  companyTagline:    "Expert Device Repair & Support",
  companyAddressLine1: "Plot 42, Kampala Road",
  companyAddressLine2: "Kampala, Uganda",
  companyContacts:   "+256 700 123 456",
  companyEmail:      "info@eagleinfo.ug",
  companyWebsite:    "www.eagleinfo.ug",

  documentNumber:  "EIS 01/2025/0042",
  invoiceNumber:   "INV-EIS-01/2025/0042",
  dateIssued:      "29 May 2025",
  validUntil:      "12 Jun 2025",
  repairId:        "EI-2025-0042",
  preparedByName:  "Alice Nakato",
  preparedByRole:  "Operations",

  clientName:      "James Ochieng",
  clientPhone:     "+256 772 456 789",
  clientEmail:     "j.ochieng@example.com",
  clientOrganization: "Ochieng & Associates",

  deviceType:      "Android Phone",
  deviceLabel:     "Samsung Galaxy S23 Ultra",
  serialOrImei:    "359123450000001",
  accessories:     "Charger | Back cover",
  physicalCondition: "Cracked screen corner; no other physical damage",
  customerIssue:   "Phone fell and screen is cracked. Touch is unresponsive in top-right quadrant.",
  diagnosisSummary: "LCD + digitizer assembly damaged. Internal components intact.",
  scopeOfWork:     "Replace LCD + digitizer assembly | Clean charging port | Software health check",
  partsNeeded:     "Samsung Galaxy S23 Ultra AMOLED display assembly",
  technicianNotes: "Replacement screen sourced from authorised supplier. Calibration required post-fit.",
  repairCost:      "UGX 480,000",
  vatApplicable:   true,
  vatLabel:        "VAT (18%)",
  vatAmount:       "UGX 86,400",
  totalAmountPayable: "UGX 566,400",
  amountWords: "Ugandan Shillings Five Hundred and Sixty-Six Thousand Four Hundred Only",
  estimatedDuration: "2 – 3 business days",
  approvalStatus:  "Approved",
  recommendation:  "Proceed with repair",
  notes:           "Client to be contacted via WhatsApp when device is ready for pickup.",
  status:          "COMPLETED",
  currency:        "UGX",
  termsText:       "Payment is due on collection.\nAll repairs carry a 30-day limited warranty on parts and labour.\nEagle Info Tech is not liable for pre-existing software issues.",
  footerText:      "Thank you for trusting Eagle Info Tech. We value your business.",
  signatureCompanyLabel: "Authorised by Eagle Info Tech",
  signatureClientLabel:  "Client Signature",
  documentTitle:   "INVOICE",
};

const SAMPLE_SALE = {
  saleNumber:     "POS-2025-0018",
  status:         "PAID",
  createdAt:      new Date("2025-05-29T11:00:00Z"),
  currency:       "UGX",
  branch:         { name: "Main Branch" },
  client:         { fullName: "Grace Apio", phone: "+256 701 987 654" },
  subtotal:       85000,
  discountAmount: 0,
  vatAmount:      15300,
  totalAmount:    100300,
  paidAmount:     100300,
  items: [
    { id: "1", description: "Screen Protector (Samsung S23)", quantity: 1, unitPrice: 35000, lineTotal: 35000 },
    { id: "2", description: "USB-C Fast Charger (65W)",        quantity: 1, unitPrice: 50000, lineTotal: 50000 },
  ],
  payments: [
    { id: "p1", amount: 100300, method: "MOBILE_MONEY", reference: "MPS-2025-A1234", receivedAt: new Date("2025-05-29T11:05:00Z"), createdBy: { name: "Alice Nakato" } },
  ],
};

export function buildTemplatePreview({ kind, key, branding, currency, logoUrl }: {
  kind: DocKind;
  key: TemplateKey;
  branding: Branding;
  currency: string;
  logoUrl?: string;
}) {
  // Apply org branding to sample data where available
  const company = {
    companyName:         branding.companyName       || SAMPLE.companyName,
    companyTagline:      branding.companyTagline    || SAMPLE.companyTagline,
    companyAddressLine1: branding.companyAddressLine1 || SAMPLE.companyAddressLine1,
    companyAddressLine2: branding.companyAddressLine2 || SAMPLE.companyAddressLine2,
    companyContacts:     branding.companyContacts   || SAMPLE.companyContacts,
    companyEmail:        branding.companyEmail      || SAMPLE.companyEmail,
    companyWebsite:      branding.companyWebsite    || SAMPLE.companyWebsite,
    companyTaxId:        branding.companyTaxId       || null,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let element: any;
  let filename: string;

  // Shared full prop object used by all repair document templates
  const sharedRepairProps = {
    ...company,
    companyLogoUrl:    logoUrl,
    // Invoice fields
    documentTitle:     kind === "QUOTATION" ? "QUOTATION" : "INVOICE",
    dueDate:           kind === "INVOICE" ? SAMPLE.validUntil : null,
    invoiceNumber:     SAMPLE.invoiceNumber,
    // Quotation fields
    quotationNumber:   SAMPLE.documentNumber,
    dateIssued:        SAMPLE.dateIssued,
    validUntil:        SAMPLE.validUntil,
    repairId:          SAMPLE.repairId,
    documentNumber:    SAMPLE.repairId,
    preparedByName:    SAMPLE.preparedByName,
    preparedByRole:    SAMPLE.preparedByRole,
    clientName:        SAMPLE.clientName,
    clientPhone:       SAMPLE.clientPhone,
    clientEmail:       SAMPLE.clientEmail,
    clientOrganization: SAMPLE.clientOrganization,
    deviceType:        SAMPLE.deviceType,
    deviceLabel:       SAMPLE.deviceLabel,
    serialOrImei:      SAMPLE.serialOrImei,
    accessories:       SAMPLE.accessories,
    physicalCondition: SAMPLE.physicalCondition,
    customerIssue:     SAMPLE.customerIssue,
    diagnosisSummary:  SAMPLE.diagnosisSummary,
    scopeOfWork:       SAMPLE.scopeOfWork,
    partsNeeded:       SAMPLE.partsNeeded,
    technicianNotes:   SAMPLE.technicianNotes,
    workDone:          SAMPLE.scopeOfWork,
    partsReplaced:     SAMPLE.partsNeeded,
    repairCost:        SAMPLE.repairCost,
    vatApplicable:     SAMPLE.vatApplicable,
    vatLabel:          SAMPLE.vatLabel,
    vatAmount:         SAMPLE.vatAmount,
    totalAmountPayable: SAMPLE.totalAmountPayable,
    amountWords: SAMPLE.amountWords,
    subtotalValue:     SAMPLE.repairCost,
    estimatedDuration: SAMPLE.estimatedDuration,
    approvalStatus:    SAMPLE.approvalStatus,
    recommendation:    SAMPLE.recommendation,
    notes:             SAMPLE.notes,
    status:            SAMPLE.status,
    isPaid:            false,
    documentMode:      "REPAIR",
    lineItems:         undefined,
    currency,
    termsText:         branding.termsText || SAMPLE.termsText,
    footerText:        branding.footerText || SAMPLE.footerText,
    signatureCompanyLabel: branding.signatureCompanyLabel || SAMPLE.signatureCompanyLabel,
    signatureClientLabel:  branding.signatureClientLabel  || SAMPLE.signatureClientLabel,
  };

  // The preview shows the terms each document really prints, not the raw
  // Branding text, so what an owner checks here is what customers get.
  const termsCtx = { companyName: company.companyName, companyTagline: branding.companyTagline, validityDays: branding.quoteValidityDays };
  if (kind === "INVOICE") {
    const Comp = InvoiceTemplateComponent(key);
    element = createElement(Comp as never, { ...sharedRepairProps, termsText: invoiceTerms(branding.termsText, "REPAIR", termsCtx) });
    filename = `preview-invoice-${key}.pdf`;
  } else if (kind === "QUOTATION") {
    const Comp = QuotationTemplateComponent(key);
    element = createElement(Comp as never, { ...sharedRepairProps, termsText: quotationTerms(branding.termsText, "REPAIR", termsCtx) });
    filename = `preview-quotation-${key}.pdf`;
  } else if (kind === "JOB_CARD") {
    const Comp = JobCardTemplateComponent(key);
    element = createElement(Comp as never, {
      ...sharedRepairProps,
      // What a real card carries beside the device: when it is expected, what
      // it is estimated to cost, and the terms for collecting it.
      expectedBy: SAMPLE.validUntil,
      estimatedCost: SAMPLE.totalAmountPayable,
      collectionTerms: collectionTerms(branding.termsText),
    });
    filename = `preview-job-card-${key}.pdf`;
  } else {
    // RECEIPT — use SaleReceiptDocument with dummy sale
    const Comp = ReceiptTemplateComponent(key) as never;
    const brandingForReceipt = {
      companyName:         company.companyName,
      companyContacts:     company.companyContacts,
      companyEmail:        company.companyEmail,
      companyWebsite:      company.companyWebsite,
      companyAddressLine1: company.companyAddressLine1,
      companyAddressLine2: company.companyAddressLine2,
      companyLogoUrl:      logoUrl ?? null,
      vatRatePercent:      branding.vatRatePercent ?? 18,
      termsText:           branding.termsText || SAMPLE.termsText,
      footerText:          branding.footerText || SAMPLE.footerText,
    };
    element = createElement(Comp, {
      sale:     SAMPLE_SALE,
      branding: brandingForReceipt,
    });
    filename = `preview-receipt-${key}.pdf`;
  }

  return { element, filename };
}

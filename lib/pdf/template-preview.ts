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
  companyName:       "Your Business Name",
  companyTagline:    "Expert Device Repair & Support",
  companyAddressLine1: "Plot 42, Kampala Road",
  companyAddressLine2: "Kampala, Uganda",
  companyContacts:   "+256 700 123 456",
  companyEmail:      "info@example.com",
  companyWebsite:    "www.example.com",

  documentNumber:  "ABC 01/2025/0042",
  invoiceNumber:   "INV-ABC-01/2025/0042",
  dateIssued:      "29 May 2025",
  validUntil:      "12 Jun 2025",
  repairId:        "ABC-2025-0042",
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
  termsText:       "Payment is due on collection.\nAll repairs carry a 30-day limited warranty on parts and labour.\nWe are not liable for pre-existing software issues.",
  footerText:      "Thank you for your business.",
  signatureCompanyLabel: "Authorised by the business",
  signatureClientLabel:  "Client signature",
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

export function buildTemplatePreview({ kind, key, branding, currency, logoUrl, trade = null }: {
  kind: DocKind;
  key: TemplateKey;
  branding: Branding;
  currency: string;
  logoUrl?: string;
  /** A business in another trade: a sample job in its own words, not a phone repair. */
  trade?: { item: string; items: string; Item: string; worker: string; terms: { warranty: boolean; collects: boolean } } | null;
}) {
  const SAMPLE_ALL = trade
    ? {
        ...SAMPLE,
        companyTagline: "",
        deviceType: trade.Item,
        deviceLabel: `Sample ${trade.item}`,
        serialOrImei: "",
        accessories: "",
        physicalCondition: "",
        customerIssue: `The client's request for their ${trade.item}, in their own words.`,
        diagnosisSummary: "What was agreed with the client.",
        scopeOfWork: "The work as agreed | Materials | Finishing",
        partsNeeded: "Materials as quoted",
        technicianNotes: `Notes from the ${trade.worker}.`,
        recommendation: "Go ahead",
        notes: `The client is told when their ${trade.item} is ready.`,
        termsText: "",
      }
    : SAMPLE;
  // Apply org branding to sample data where available
  const company = {
    companyName:         branding.companyName       || SAMPLE_ALL.companyName,
    companyTagline:      branding.companyTagline    || SAMPLE_ALL.companyTagline,
    companyAddressLine1: branding.companyAddressLine1 || SAMPLE_ALL.companyAddressLine1,
    companyAddressLine2: branding.companyAddressLine2 || SAMPLE_ALL.companyAddressLine2,
    companyContacts:     branding.companyContacts   || SAMPLE_ALL.companyContacts,
    companyEmail:        branding.companyEmail      || SAMPLE_ALL.companyEmail,
    companyWebsite:      branding.companyWebsite    || SAMPLE_ALL.companyWebsite,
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
    dueDate:           kind === "INVOICE" ? SAMPLE_ALL.validUntil : null,
    invoiceNumber:     SAMPLE_ALL.invoiceNumber,
    // Quotation fields
    quotationNumber:   SAMPLE_ALL.documentNumber,
    dateIssued:        SAMPLE_ALL.dateIssued,
    validUntil:        SAMPLE_ALL.validUntil,
    repairId:          SAMPLE_ALL.repairId,
    documentNumber:    SAMPLE_ALL.repairId,
    preparedByName:    SAMPLE_ALL.preparedByName,
    preparedByRole:    SAMPLE_ALL.preparedByRole,
    clientName:        SAMPLE_ALL.clientName,
    clientPhone:       SAMPLE_ALL.clientPhone,
    clientEmail:       SAMPLE_ALL.clientEmail,
    clientOrganization: SAMPLE_ALL.clientOrganization,
    deviceType:        SAMPLE_ALL.deviceType,
    deviceLabel:       SAMPLE_ALL.deviceLabel,
    serialOrImei:      SAMPLE_ALL.serialOrImei,
    accessories:       SAMPLE_ALL.accessories,
    physicalCondition: SAMPLE_ALL.physicalCondition,
    customerIssue:     SAMPLE_ALL.customerIssue,
    diagnosisSummary:  SAMPLE_ALL.diagnosisSummary,
    scopeOfWork:       SAMPLE_ALL.scopeOfWork,
    partsNeeded:       SAMPLE_ALL.partsNeeded,
    technicianNotes:   SAMPLE_ALL.technicianNotes,
    workDone:          SAMPLE_ALL.scopeOfWork,
    partsReplaced:     SAMPLE_ALL.partsNeeded,
    repairCost:        SAMPLE_ALL.repairCost,
    vatApplicable:     SAMPLE_ALL.vatApplicable,
    vatLabel:          SAMPLE_ALL.vatLabel,
    vatAmount:         SAMPLE_ALL.vatAmount,
    totalAmountPayable: SAMPLE_ALL.totalAmountPayable,
    amountWords: SAMPLE_ALL.amountWords,
    subtotalValue:     SAMPLE_ALL.repairCost,
    estimatedDuration: SAMPLE_ALL.estimatedDuration,
    approvalStatus:    SAMPLE_ALL.approvalStatus,
    recommendation:    SAMPLE_ALL.recommendation,
    notes:             SAMPLE_ALL.notes,
    status:            SAMPLE_ALL.status,
    isPaid:            false,
    documentMode:      "REPAIR",
    lineItems:         undefined,
    currency,
    termsText:         branding.termsText || SAMPLE_ALL.termsText,
    footerText:        branding.footerText || SAMPLE_ALL.footerText,
    signatureCompanyLabel: branding.signatureCompanyLabel || SAMPLE_ALL.signatureCompanyLabel,
    signatureClientLabel:  branding.signatureClientLabel  || SAMPLE_ALL.signatureClientLabel,
    trade:             trade ? { Item: trade.Item } : null,
  };

  // The preview shows the terms each document really prints, not the raw
  // Branding text, so what an owner checks here is what customers get.
  const termsCtx = { companyName: company.companyName, companyTagline: branding.companyTagline, validityDays: branding.quoteValidityDays, trade: trade ? trade.terms : null };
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
      expectedBy: SAMPLE_ALL.validUntil,
      estimatedCost: SAMPLE_ALL.totalAmountPayable,
      collectionTerms: collectionTerms(branding.termsText, trade ? (trade.terms.collects ? { item: trade.item, items: trade.items } : null) : undefined),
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
      termsText:           branding.termsText || SAMPLE_ALL.termsText,
      footerText:          branding.footerText || SAMPLE_ALL.footerText,
    };
    element = createElement(Comp, {
      sale:     SAMPLE_SALE,
      branding: brandingForReceipt,
    });
    filename = `preview-receipt-${key}.pdf`;
  }

  return { element, filename };
}

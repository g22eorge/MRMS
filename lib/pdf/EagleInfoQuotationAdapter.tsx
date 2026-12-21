/**
 * Adapts the existing QuotationDocument prop shape into EagleInfoDocument.
 * Drop-in replacement for QuotationDocument (quote_classic default).
 */
import { EagleInfoDocument, type EagleInfoLineItem } from "./EagleInfoDocument";

import { type QuotationPromo } from "@/lib/pdf/QuotationPromoStrip";
import { hasValue } from "./pdf-utils";
type Props = {
  companyName: string;
  companyTagline?: string;
  companyAddressLine1: string;
  companyAddressLine2: string;
  companyContacts: string;
  companyEmail?: string;
  companyWebsite?: string;
  companyTaxId?: string | null;
  companyLogoUrl?: string;
  paymentInstructions?: string;
  quotationNumber: string;
  dateIssued: string;
  validUntil: string;
  repairId: string;
  preparedByName: string;
  preparedByRole: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  clientOrganization: string;
  clientAddress?: string | null;
  clientAccountNumber?: string | null;
  promo?: QuotationPromo | null;
  /** A business in another trade (lib/trades): no repair words on its quote. */
  trade?: { Item: string } | null;
  deviceType: string;
  deviceLabel: string;
  serialOrImei: string;
  accessories: string;
  physicalCondition: string;
  customerIssue: string;
  diagnosisSummary: string;
  scopeOfWork: string;
  repairCost: string;
  vatApplicable: boolean;
  vatLabel: string;
  vatAmount: string;
  totalAmountPayable: string;
  amountWords?: string | null;
  estimatedDuration: string;
  approvalStatus: string;
  recommendation: string;
  notes: string;
  status: string;
  currency: string;
  termsText: string;
  footerText: string;
  signatureCompanyLabel: string;
  signatureClientLabel: string;
};

export function EagleInfoQuotationAdapter(props: Props) {
  const address = [props.companyAddressLine1, props.companyAddressLine2]
    .filter(Boolean).join("\n");

  const showVat = props.vatApplicable && !!props.vatAmount && props.vatAmount !== "UGX 0";

  const organization = hasValue(props.clientOrganization) ? props.clientOrganization : "";

  // Build description for the repair line item
  const descParts: string[] = [];
  if (hasValue(props.diagnosisSummary)) {
    descParts.push(props.diagnosisSummary);
  }
  if (hasValue(props.scopeOfWork) && props.scopeOfWork !== "To be confirmed after client approval") {
    descParts.push(props.scopeOfWork);
  }

  const items: EagleInfoLineItem[] = [{
    name:     props.trade ? (hasValue(props.deviceLabel) ? props.deviceLabel : props.trade.Item) : `Repair — ${props.deviceLabel}`,
    // The job number, named as such: the line printed it as "SKU:" (AI1d).
    sku:      props.repairId ? `Job number: ${props.repairId}` : null,
    quantity: 1,
    rate:     props.repairCost,
    // Line amount is the pre-VAT charge (= rate × 1); VAT is added in the totals.
    amount:   props.repairCost,
  }];

  // Notes: merge customer issue + internal notes
  const notesArr = [
    hasValue(props.customerIssue) ? `${props.trade ? "What was asked for" : "Issue reported"}: ${props.customerIssue}` : null,
    hasValue(props.notes) ? props.notes : null,
  ].filter(Boolean);

  return (
    <EagleInfoDocument
      companyName={props.companyName}
      companyAddress={address}
      companyPhone={props.companyContacts || null}
      companyEmail={props.companyEmail || null}
      companyWebsite={props.companyWebsite || null}
      companyTaxId={props.companyTaxId || null}
      companyLogoUrl={props.companyLogoUrl || null}
      docTitle="Quotation"
      docNumber={props.quotationNumber}
      docDate={props.dateIssued}
      primaryDateLabel="Quotation date"
      termsLabel="Valid until"
      terms={props.validUntil}
      dueDateLabel="Estimated time"
      dueDate={hasValue(props.estimatedDuration) ? props.estimatedDuration : null}
      clientName={organization || props.clientName}
      clientAttn={organization ? props.clientName : null}
      clientEmail={hasValue(props.clientEmail) ? props.clientEmail : null}
      clientPhone={hasValue(props.clientPhone) ? props.clientPhone : null}
      clientAddress={hasValue(props.clientAddress) ? props.clientAddress : null}
      clientLocation={null}
      acceptanceLine
      promo={props.promo ?? null}
      lineItems={items}
      subTotal={showVat ? props.repairCost : null}
      vatLabel={showVat ? props.vatLabel : null}
      vatAmount={showVat ? props.vatAmount : null}
      totalLabel="Total"
      totalAmount={props.totalAmountPayable}
      amountInWords={props.amountWords || null}
      // A quotation has no payment yet and nothing owed: it ends on its total.
      headlineLabel="Quotation total"
      headlineAmount={props.totalAmountPayable}
      paymentMade={null}
      balanceDue={props.totalAmountPayable}
      showBalance={false}
      notes={notesArr.join("\n\n") || null}
      closingNote={props.footerText?.trim() || "Looking forward to your business."}
      paymentTo={props.paymentInstructions || null}
      termsText={props.termsText || "Payment is due by the agreed date."}
    />
  );
}

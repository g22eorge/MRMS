/**
 * Adapts the existing InvoiceDocument prop shape into EagleInfoDocument.
 * Drop-in replacement for InvoiceDocument (invoice_classic default).
 */
import { EagleInfoDocument, type EagleInfoLineItem } from "./EagleInfoDocument";
import type { PdfLineItem } from "./pdf-line-items";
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
  /** Notes written on the invoice for the customer. Never the job's technician notes. */
  customerNotes?: string | null;
  invoiceNumber: string;
  dateIssued: string;
  repairId: string;
  preparedByName: string;
  preparedByRole: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  clientOrganization: string;
  clientAddress?: string | null;
  clientAccountNumber?: string | null;
  deviceType: string;
  deviceLabel: string;
  /** A business in another trade (lib/trades): no repair words on its invoice. */
  trade?: { Item: string } | null;
  serialOrImei: string;
  diagnosisSummary: string;
  workDone: string;
  partsReplaced: string;
  repairCost: string;
  vatApplicable: boolean;
  vatLabel: string;
  vatAmount: string;
  totalAmountPayable: string;
  amountWords?: string | null;
  /** Credit notes against the invoice, pre-formatted. */
  creditedAmount?: string | null;
  paymentMade?: string;
  balanceDue?: string;
  isPaid: boolean;
  status: string;
  currency: string;
  termsText: string;
  footerText: string;
  paymentTerms?: string;
  dueDate?: string;
  signatureCompanyLabel: string;
  signatureClientLabel: string;
  lineItems?: PdfLineItem[];
  documentMode?: string;
  subtotalValue?: string;
};

export function EagleInfoInvoiceAdapter(props: Props) {
  const address = [props.companyAddressLine1, props.companyAddressLine2]
    .filter(Boolean).join("\n");

  // Only show a VAT line when tax actually applies and is non-zero (the official
  // invoice omits the VAT row entirely when there's none).
  const showVat = props.vatApplicable && !!props.vatAmount && props.vatAmount !== "UGX 0";

  const organization = hasValue(props.clientOrganization) ? props.clientOrganization : "";
  // Money received is printed when there is some; an unpaid invoice ends on
  // its balance without a "Amount paid UGX 0" row above it.
  const paidLabel = props.paymentMade ?? (props.isPaid ? props.totalAmountPayable : null);
  const anythingPaid = Boolean(paidLabel && /[1-9]/.test(paidLabel));

  // Build line items — use provided lines, or synthesise from repair data
  let items: EagleInfoLineItem[];
  if (props.lineItems && props.lineItems.length > 0) {
    items = props.lineItems.map((li) => ({
      name:     li.description,
      sku:      li.sku ?? null,
      quantity: li.quantity,
      rate:     li.unitPrice,
      amount:   li.lineTotal,
    }));
  } else {
    // Repair invoice: single composite line
    const parts   = hasValue(props.partsReplaced) ? `\nParts: ${props.partsReplaced}` : "";
    const workDesc = hasValue(props.workDone)     ? props.workDone : props.diagnosisSummary;
    items = [{
      name:     props.trade ? (hasValue(props.deviceLabel) ? props.deviceLabel : props.trade.Item) : `Repair — ${props.deviceLabel}`,
      // The job number, named as such: the line printed it as "SKU:" (AI1d).
    sku:      props.repairId ? `Job number: ${props.repairId}` : null,
      quantity: 1,
      rate:     props.repairCost,
      // Line amount is the pre-VAT charge (= rate × 1); VAT is added in the totals.
      amount:   props.repairCost,
    }];
    if (hasValue(workDesc)) {
      items[0] = { ...items[0], name: `${items[0].name}\n${workDesc}${parts}` };
    }
  }

  return (
    <EagleInfoDocument
      companyName={props.companyName}
      companyAddress={address}
      companyPhone={props.companyContacts || null}
      companyEmail={props.companyEmail || null}
      companyWebsite={props.companyWebsite || null}
      companyTaxId={props.companyTaxId || null}
      companyLogoUrl={props.companyLogoUrl || null}
      docTitle="Invoice"
      docNumber={props.invoiceNumber}
      docDate={props.dateIssued}
      primaryDateLabel="Invoice date"
      terms={props.paymentTerms ?? null}
      // A due date is a date. A paid invoice says so with its own mark, and
      // keeps the date it was due when one was set.
      dueDate={props.dueDate || null}
      paidStamp={props.isPaid ? "Paid" : null}
      clientLabel="Bill to"
      // The client is named by name. An organisation heads the block only when
      // there is one, with the person on the Attn line.
      clientName={organization || props.clientName}
      clientAttn={organization ? props.clientName : null}
      clientEmail={hasValue(props.clientEmail) ? props.clientEmail : null}
      clientPhone={hasValue(props.clientPhone) ? props.clientPhone : null}
      clientLocation={null}
      clientAddress={hasValue(props.clientAddress) ? props.clientAddress : null}
      clientAccountNumber={props.clientAccountNumber ?? null}
      lineItems={items}
      subTotal={props.subtotalValue || props.repairCost || null}
      vatLabel={showVat ? props.vatLabel : null}
      vatAmount={showVat ? props.vatAmount : null}
      totalLabel="Total"
      totalAmount={props.totalAmountPayable}
      amountInWords={props.amountWords || null}
      creditedAmount={props.creditedAmount ?? null}
      paymentMade={anythingPaid ? paidLabel : null}
      paymentMadeLabel="Amount paid"
      balanceDue={props.balanceDue ?? (props.isPaid ? "UGX 0" : props.totalAmountPayable)}
      // The invoice's own notes for the customer. The Branding footer line
      // ("Powered by…", a thank-you) used to print here under "Notes", where
      // it read as something written about this invoice.
      notes={props.customerNotes?.trim() || null}
      closingNote={props.footerText || null}
      paymentTo={props.paymentInstructions || null}
      termsText={props.termsText || null}
    />
  );
}

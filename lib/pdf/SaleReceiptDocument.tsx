/**
 * POS Sale Receipt — Eagle Info house style.
 * Matches the clean white design from Quote_EISL-000014.pdf.
 */
import { formatEATDocDateTime } from "@/lib/date-eat";
import { EagleInfoDocument, type EagleInfoLineItem } from "./EagleInfoDocument";
import { formatMoney, getAppCurrency, normalizeCurrency } from "@/lib/currency";
import { amountInWords } from "@/lib/amount-in-words";
import { clientContactName, saleCustomerName } from "@/lib/client-name";

import { receiptTerms } from "@/lib/quote-terms";
import { documentOwed, type CreditedRow } from "@/lib/commercial/amount-owed";
import { methodWords } from "@/lib/pdf/pdf-text";
import { saleReceivedBy } from "@/lib/pdf/receipt-settlement";
type Branding = {
  documentTitle?: string | null;
  companyName?: string | null;
  companyTagline?: string | null;
  companyContacts?: string | null;
  companyEmail?: string | null;
  companyWebsite?: string | null;
  companyTaxId?: string | null;
  companyAddressLine1?: string | null;
  companyAddressLine2?: string | null;
  companyLogoUrl?: string | null;
  vatRatePercent?: number | null;
  termsText?: string;
  footerText?: string;
  paymentInstructions?: string | null;
  bankName?: string | null;
  bankBranch?: string | null;
  bankAccountName?: string | null;
  bankAccountNumber?: string | null;
} | null;

type Sale = {
  saleNumber: string;
  name?: string | null;
  status: string;
  createdAt: Date;
  currency?: string | null;
  branch: { name: string } | null;
  client: { fullName: string; phone: string | null; organization?: string | null; address?: string | null; accountNumber?: string | null } | null;
  subtotal: number;
  discountAmount: number;
  vatAmount: number;
  totalAmount: number;
  /** Net of refunds, in org base currency. */
  paidAmount: number;
  exchangeRateToBase?: number | null;
  /** Select these: without them a returned-and-refunded sale prints as owing. */
  creditNotes?: CreditedRow[] | null;
  items: Array<{ id: string; description: string; quantity: number; unitPrice: number; lineTotal: number; sku?: string | null }>;
  payments: Array<{ id: string; amount: number; method: string; reference: string | null; receivedAt: Date; createdBy?: { name: string | null } | null }>;
  /** Who made the sale: "Received by" when no payment names anyone. */
  createdBy?: { name: string | null } | null;
};

export function SaleReceiptDocument({ sale, branding, baseCurrency }: { sale: Sale; branding: Branding; baseCurrency?: string | null }) {
  const currency = normalizeCurrency(sale.currency, getAppCurrency());
  const owed = documentOwed(sale, normalizeCurrency(baseCurrency, currency));

  const lineItems: EagleInfoLineItem[] = sale.items.map((it) => ({
    name:     it.description,
    sku:      it.sku ?? null,
    quantity: it.quantity,
    rate:     formatMoney(it.unitPrice, currency),
    amount:   formatMoney(it.lineTotal, currency),
  }));

  const address = [branding?.companyAddressLine1, branding?.companyAddressLine2]
    .filter(Boolean).join("\n");

  // total - credited - net paid; see lib/commercial/amount-owed.
  const balance = owed.doc.owed;
  const paid = owed.netPaid;
  const dateStr = formatEATDocDateTime(sale.createdAt);

  // Payment-to bank details: prefer the single Branding "paymentInstructions"
  // block; fall back to the older split bank fields if present.
  const bankLines = (branding?.paymentInstructions?.trim())
    || [
      branding?.bankName,
      branding?.bankBranch ? `Branch: ${branding.bankBranch}` : null,
      branding?.bankAccountName ? `A/c Name: ${branding.bankAccountName}` : null,
      branding?.bankAccountNumber ? `A/c No.: ${branding.bankAccountNumber}` : null,
    ].filter(Boolean).join("\n");

  // Method summary for notes
  const methodNote = sale.payments.length > 0
    ? sale.payments.map(p => `${methodWords(p.method)}: ${formatMoney(p.amount, currency)}`).join(" · ")
    : null;
  const receivedBy = saleReceivedBy(sale);

  // Receipt meta (matches the official layout): Receipt Date / Payment Method / Reference.
  const primaryPayment = sale.payments[0] ?? null;
  const metaRows = [
    { label: "Receipt date", value: dateStr },
    // A row with nothing in it is left out by the template.
    { label: "Payment method", value: primaryPayment ? methodWords(primaryPayment.method) : "" },
    // Only a reference the payment carries; one made from the sale number
    // reads like a transaction id the customer could quote (AI2d).
    ...(primaryPayment?.reference ? [{ label: "Reference", value: primaryPayment.reference }] : []),
    { label: "Received by", value: receivedBy },
  ];

  return (
    <EagleInfoDocument
      companyName={branding?.companyName ?? ""}
      companyAddress={address}
      companyPhone={branding?.companyContacts ?? null}
      companyEmail={branding?.companyEmail ?? null}
      companyWebsite={branding?.companyWebsite ?? null}
      companyTaxId={branding?.companyTaxId ?? null}
      companyLogoUrl={branding?.companyLogoUrl ?? null}
      docTitle="Receipt"
      docNumber={sale.saleNumber}
      docDate={dateStr}
      metaRows={metaRows}
      topRuleColor="#f97316"
      // A receipt records money received, so the headline is what was paid.
      // A settled sale led with "Balance due UGX 0", which is true and useless.
      headlineLabel={balance > 0 ? "Balance due" : "Amount paid"}
      headlineAmount={balance > 0 ? formatMoney(balance, currency) : formatMoney(paid, currency)}
      clientName={saleCustomerName(sale, "Walk-in customer")}
      clientAttn={clientContactName(sale.client)}
      clientPhone={sale.client?.phone ?? null}
      clientEmail={null}
      clientAddress={sale.client?.address ?? null}
      clientAccountNumber={sale.client?.accountNumber ?? null}
      clientLocation={null}
      lineItems={lineItems}
      subTotal={sale.discountAmount > 0 || sale.vatAmount > 0 ? formatMoney(sale.subtotal, currency) : null}
      // The discount was accepted as a prop but never rendered, so a discounted
      // sale printed "Sub-total 100,000 … Total 80,000" with nothing accounting
      // for the gap. The thermal and branded templates already showed it.
      discountAmount={sale.discountAmount > 0 ? formatMoney(sale.discountAmount, currency) : null}
      vatLabel={sale.vatAmount > 0 ? `VAT (${branding?.vatRatePercent ?? 18}%)` : null}
      vatAmount={sale.vatAmount > 0 ? formatMoney(sale.vatAmount, currency) : null}
      totalLabel="Total"
      totalAmount={formatMoney(sale.totalAmount, currency)}
      creditedAmount={owed.credited > 0 ? formatMoney(owed.credited, currency) : null}
      paymentMadeLabel={owed.credited > 0 && paid > 0 ? "Paid (net of refunds)" : null}
      paymentMade={paid > 0 ? formatMoney(paid, currency) : null}
      balanceDueLabel={owed.doc.inFavour > 0 ? "Credit remaining" : null}
      balanceDue={formatMoney(owed.doc.inFavour > 0 ? owed.doc.inFavour : balance, currency)}
      // What the customer actually paid, matching the headline. On a sale still
      // carrying a balance the paid figure is the one worth protecting from
      // alteration; the total is on the page above it either way.
      amountInWords={paid > 0 ? amountInWords(paid, currency) : null}
      notes={methodNote ?? null}
      closingNote={branding?.footerText || "Thank you for your business."}
      paymentTo={bankLines || null}
      termsText={receiptTerms(branding?.termsText, "SALE", { companyName: branding?.companyName, companyTagline: branding?.companyTagline, hasBalance: balance > 0 })}
    />
  );
}

import { amount, docDate, renderProcurementHtml, type ProcurementCompany } from "@/lib/procurement/procurement-document";

/**
 * The purchase order as a printed Local Purchase Order.
 *
 * Laid out after Eagle Info's own LPO form, through the layout every
 * procurement document shares (procurement-document.ts). Where the form asks
 * for something the app does not record (the supplier's TIN, payment terms,
 * the supplier's quotation number, tax per line) it prints a line to write on,
 * as the paper form does, rather than inventing a value.
 */

export type LpoInput = {
  company: ProcurementCompany;
  number: string;
  status: string;
  currency: string;
  lpoDate: Date | null;
  deliveryDate: Date | null;
  requisitionRefs: string[];
  supplier: { name: string; contactName: string | null; email: string | null; phone: string | null; address: string | null };
  lines: Array<{ description: string; quantity: number; rate: number }>;
  notes: string | null;
};

export const NOT_FINAL: Record<string, string> = { DRAFT: "Draft: not yet issued", CANCELLED: "Cancelled" };

export function renderLpoHtml(input: LpoInput): string {
  const subTotal = input.lines.reduce((sum, line) => sum + line.quantity * line.rate, 0);
  return renderProcurementHtml({
    company: input.company,
    title: "LOCAL PURCHASE ORDER",
    number: input.number,
    banner: NOT_FINAL[input.status] ?? null,
    headline: { label: "ORDER VALUE", value: `${input.currency} ${amount(subTotal)}` },
    panels: [
      {
        heading: "SUPPLIER",
        fields: [
          ["Supplier / Company", input.supplier.name],
          ["Supplier TIN", null],
          ["Contact Person", input.supplier.contactName],
          ["Email / Telephone", [input.supplier.email, input.supplier.phone].filter(Boolean).join(" / ")],
          ["Address", input.supplier.address],
        ],
      },
      {
        heading: "ORDER DETAILS",
        fields: [
          ["LPO Date", docDate(input.lpoDate)],
          ["Required Delivery Date", docDate(input.deliveryDate)],
          ["Payment Terms", null],
          ["Quotation Ref", null],
          ["Requisition Ref", input.requisitionRefs.join(", ")],
        ],
      },
    ],
    intro: "Please supply the goods/services listed below in accordance with the specifications and agreed terms of this purchase order.",
    currency: input.currency,
    lines: input.lines.map((line) => ({ description: line.description, quantity: line.quantity, rate: line.rate, amount: line.quantity * line.rate })),
    taxColumn: true,
    // Five rows at least, as on the paper form, so a short order still has
    // room for a handwritten addition before it is signed.
    minRows: 5,
    totals: [
      { label: "Sub Total", value: amount(subTotal) },
      { label: "VAT / Taxes", value: "-" },
      { label: "Other Charges", value: "-" },
      { label: "TOTAL ORDER VALUE", value: `${input.currency} ${amount(subTotal)}`, grand: true },
    ],
    wordsAmount: subTotal,
    notes: input.notes,
    noteFields: input.notes?.trim() ? [["Delivery location / contact", null]] : [["Special instructions", null], ["Delivery location / contact", null]],
    terms: [
      "Supplier must quote this LPO number on invoices and delivery notes.",
      "Supply is subject to inspection and acceptance.",
      "Changes to price, quantity or delivery date require written approval.",
    ],
    signaturesHeading: "AUTHORISATION & SUPPLIER ACKNOWLEDGEMENT",
    signatures: ["PREPARED BY", "CHECKED / AUTHORISED BY", "SUPPLIER ACCEPTANCE"],
    footerLabel: "Local Purchase Order",
  });
}

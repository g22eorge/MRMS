import { documentOwed, type CreditedRow } from "@/lib/commercial/amount-owed";
import { formatMoney, normalizeCurrency } from "@/lib/currency";

/**
 * The rows under TOTAL on a sale receipt: credited, paid, and what is left.
 *
 * Shared by the thermal, branded and executive templates, which printed the
 * total and the gross paid figure and no balance at all. paidAmount is net of
 * refunds and a return is a separate credit note, so a sale paid, half
 * returned and the half refunded must read "Settled", not show half owing.
 * Same arithmetic as everywhere else: lib/commercial/amount-owed.
 */
export const NO_RECEIPT_MESSAGE = "This sale has no payment to print a receipt for.";

/**
 * Whether a sale has a receipt to print: it has items and money was received
 * for it. The pages that link to the receipt ask the same question, so the
 * link is not offered where the route would refuse.
 */
export function saleHasReceipt(sale: { paidAmount: number; items: unknown[]; payments: unknown[] }): boolean {
  // A payment since refunded in full still has its receipt: paidAmount is net
  // of refunds, so the recorded payments are counted as well.
  return sale.items.length > 0 && (sale.paidAmount > 0 || sale.payments.length > 0);
}

/** Who took the money: the payments' recorders, else whoever made the sale. */
export function saleReceivedBy(sale: {
  payments?: Array<{ createdBy?: { name: string | null } | null }> | null;
  createdBy?: { name: string | null } | null;
}): string {
  const names = (sale.payments ?? []).map((p) => p.createdBy?.name?.trim()).filter((n): n is string => Boolean(n));
  const unique = [...new Set(names)];
  return unique.length > 0 ? unique.join(", ") : sale.createdBy?.name?.trim() ?? "";
}

export type ReceiptSettlementSale = {
  totalAmount: number;
  paidAmount: number;
  currency?: string | null;
  exchangeRateToBase?: number | null;
  creditNotes?: CreditedRow[] | null;
};

export type ReceiptSettlement = {
  /** Net of refunds, in the sale's currency: the figure the receipt vouches for. */
  paid: number;
  rows: Array<{ label: string; value: string }>;
  /** The closing line: "Balance due", "Credit remaining", or "Settled in full". */
  closing: { label: string; value: string | null; owing: boolean };
};

export function receiptSettlement(
  sale: ReceiptSettlementSale,
  currency: string,
  baseCurrency?: string | null,
): ReceiptSettlement {
  const owed = documentOwed(sale, normalizeCurrency(baseCurrency, currency));
  const paid = owed.netPaid;
  const rows: ReceiptSettlement["rows"] = [];
  if (owed.credited > 0) rows.push({ label: "Credited", value: `-${formatMoney(owed.credited, currency)}` });
  rows.push({ label: owed.credited > 0 && paid > 0 ? "Paid (net of refunds)" : "Paid", value: formatMoney(paid, currency) });

  const closing = owed.doc.owed > 0
    ? { label: "Balance due", value: formatMoney(owed.doc.owed, currency), owing: true }
    : owed.doc.inFavour > 0
      ? { label: "Credit remaining", value: formatMoney(owed.doc.inFavour, currency), owing: false }
      : { label: "Settled in full", value: null, owing: false };

  return { paid, rows, closing };
}

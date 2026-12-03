import { formatMoney } from "@/lib/currency";

/**
 * What to tell someone whose payment is more than the invoice still owes.
 * Takes the OVER_BALANCE result of `recordInvoicePayment` as it is.
 */
export function overBalanceMessage(refusal: { owed: number; currency: string }): string {
  if (!(refusal.owed > 0)) return "Nothing is outstanding on this invoice.";
  return `That is more than the outstanding balance of ${formatMoney(refusal.owed, refusal.currency)}.`;
}

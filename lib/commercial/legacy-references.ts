/**
 * Receipt and refund numbers, and the references they replaced.
 *
 * Until 2026-12-07 a refund printed "REF-" and the first eight characters of
 * its id, and a payment with no Receipt row printed "RCPT-" and the first
 * eight of the payment's id. Both now carry the business's running number
 * (TAG/RFD/YYYY/MM/NNNN, TAG/RCT/YYYY/MM/NNNN). Customers hold paper with the
 * old references on it, so search still finds a record by one.
 *
 * Pure: no database, safe to import anywhere.
 */

/** The document code in a refund number: TAG/RFD/YYYY/MM/NNNN. */
export const REFUND_NUMBER_TYPE = "RFD";

/** What a refund printed before it had a number. */
export function legacyRefundReference(refundId: string): string {
  return `REF-${refundId.slice(0, 8).toUpperCase()}`;
}

/** What a payment with no receipt row printed. */
export function legacyReceiptReference(paymentId: string): string {
  return `RCPT-${paymentId.slice(0, 8).toUpperCase()}`;
}

/**
 * What a refund is called on paper and on screen: its running number. One
 * without a number (none is left after the backfill) keeps its old reference.
 */
export function refundDisplayNumber(refund: { id: string; refundNumber?: string | null }): string {
  return refund.refundNumber?.trim() || legacyRefundReference(refund.id);
}

/**
 * The start of the record id that an old reference in a search names:
 * "REF-CMX6NQ1K" or "ref-cmx6" -> "cmx6nq1k" / "cmx6". Null when the search is
 * not an old reference of that kind. Ids are lower case; the reference printed
 * them in capitals.
 */
function idStartFromLegacy(prefix: "REF" | "RCPT", search: string): string | null {
  const match = new RegExp(`^${prefix}-([a-z0-9]{1,8})$`, "i").exec(search.trim());
  return match ? match[1].toLowerCase() : null;
}

/** The refund-id start an old "REF-XXXXXXXX" search names, or null. */
export function refundIdStartFromSearch(search: string): string | null {
  return idStartFromLegacy("REF", search);
}

/** The payment-id start an old "RCPT-XXXXXXXX" search names, or null. */
export function paymentIdStartFromSearch(search: string): string | null {
  return idStartFromLegacy("RCPT", search);
}

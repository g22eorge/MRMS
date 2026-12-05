/**
 * The customer name printed on a document.
 *
 * An admin can set a name for an invoice or quotation (`customerName`) without
 * touching the linked client, the lines or the totals: the rename only changes
 * what is printed. Empty or blank means the document prints the client's name.
 */
export function printedCustomerName(override: string | null | undefined, fallback: string): string {
  const name = override?.trim();
  return name ? name : fallback;
}

/** True when an admin has set a name of their own on the document. */
export function hasCustomerNameOverride(override: string | null | undefined): boolean {
  return Boolean(override?.trim());
}

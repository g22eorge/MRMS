/**
 * The line under "Revenue today". The total counts every payment received;
 * repairs and product sales are two of its parts. Whatever is left (an invoice
 * raised for neither) is named, so the parts always add up to the total.
 */
export function revenueBreakdown(input: { total: number; repairs: number; products: number; showRepairs: boolean; repairsLabel?: string }) {
  const parts: Array<{ label: string; amount: number }> = [];
  // A business with a trade calls its job money "Jobs" (lib/trades).
  if (input.showRepairs) parts.push({ label: input.repairsLabel ?? "Repairs", amount: input.repairs });
  parts.push({ label: "Products", amount: input.products });
  const listed = parts.reduce((sum, part) => sum + part.amount, 0);
  const other = Math.round((input.total - listed) * 100) / 100;
  if (other > 0) parts.push({ label: "Other", amount: other });
  return parts;
}

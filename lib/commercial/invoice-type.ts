import type { InvoiceType } from "@prisma/client";

/**
 * What kind of sale an invoice is, read from its lines (owner, 2026-12-14):
 * nobody picks it. One that sells an item from stock is merchandise, any
 * other is a service. Repair, contract and other are set elsewhere and kept.
 */
export function invoiceTypeFor({ current, sellsStock }: { current?: InvoiceType | null; sellsStock: boolean }): InvoiceType {
  if (current && current !== "SERVICE" && current !== "MERCHANDISE") return current;
  return sellsStock ? "MERCHANDISE" : "SERVICE";
}

type TypedLine = { partId?: string | null; description?: string; isService?: boolean };

/** The first line that is neither picked from stock nor marked as a service. */
export function findLineWithoutSource<T extends TypedLine>(lines: T[]): T | undefined {
  return lines.find((line) => line.description?.trim() && !line.partId && line.isService !== true);
}

export const lineWithoutSourceMessage = (description: string) =>
  `Pick "${description.trim()}" from stock, or tick Service.`;

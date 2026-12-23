import { unitPriceFor, unitsOfItem } from "@/lib/inventory/item-price";

/**
 * A product's price is its minimum: a line may be negotiated up, never below.
 * It is the wholesale price where that applies (lib/inventory/item-price.ts). The minimum is kept in the home currency, so a line in another
 * currency is compared after converting it with the document's rate.
 *
 * This is the server's rule. A form may show it too, but what the form sent
 * is never trusted.
 */
export type FloorLine = { partId?: string | null; unitPrice: number; quantity?: number };
export type FloorPart = { id: string; name: string; sellingPrice: number | null; wholesalePrice?: number | null; wholesaleMinQty?: number | null };

// Half a cent of slack for the rounding of a converted price.
const SLACK = 0.005;

export function findLineBelowMinimum<L extends FloorLine>(
  lines: L[],
  parts: Iterable<FloorPart>,
  options: {
    /** Home currency units for 1 of the document's currency; 1 for a home-currency document. */
    rateToHome: number;
    /** The client is marked wholesale. */
    wholesaleClient?: boolean;
    /**
     * Lines already saved on the document being edited. A line whose price is
     * not lower than the one saved for the same product is let through: the
     * minimum may have been raised since, and saving again must not be refused
     * for a price that was accepted at the time.
     */
    alreadySaved?: FloorLine[];
  },
): { line: L; part: FloorPart & { sellingPrice: number } } | null {
  const byId = new Map<string, FloorPart>();
  for (const part of parts) byId.set(part.id, part);

  const savedLowest = new Map<string, number>();
  for (const saved of options.alreadySaved ?? []) {
    if (!saved.partId) continue;
    const lowest = savedLowest.get(saved.partId);
    if (lowest === undefined || saved.unitPrice < lowest) savedLowest.set(saved.partId, saved.unitPrice);
  }

  for (const line of lines) {
    if (!line.partId) continue;
    const part = byId.get(line.partId);
    if (!part) continue;
    const lowest = unitPriceFor(part, { wholesaleClient: options.wholesaleClient ?? false, units: unitsOfItem(lines, part.id) });
    if (lowest == null) continue;
    if (line.unitPrice * options.rateToHome >= lowest - SLACK) continue;
    const saved = savedLowest.get(line.partId);
    if (saved !== undefined && line.unitPrice >= saved - SLACK) continue;
    return { line, part: { ...part, sellingPrice: lowest } };
  }
  return null;
}

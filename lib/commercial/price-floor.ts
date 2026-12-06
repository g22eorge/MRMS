/**
 * A product's selling price is its minimum: a line may be negotiated up,
 * never below. The minimum is kept in the home currency, so a line in another
 * currency is compared after converting it with the document's rate.
 *
 * This is the server's rule. A form may show it too, but what the form sent
 * is never trusted.
 */
export type FloorLine = { partId?: string | null; unitPrice: number };
export type FloorPart = { id: string; name: string; sellingPrice: number | null };

// Half a cent of slack for the rounding of a converted price.
const SLACK = 0.005;

export function findLineBelowMinimum<L extends FloorLine>(
  lines: L[],
  parts: Iterable<FloorPart>,
  options: {
    /** Home currency units for 1 of the document's currency; 1 for a home-currency document. */
    rateToHome: number;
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
    if (!part || part.sellingPrice == null) continue;
    if (line.unitPrice * options.rateToHome >= part.sellingPrice - SLACK) continue;
    const saved = savedLowest.get(line.partId);
    if (saved !== undefined && line.unitPrice >= saved - SLACK) continue;
    return { line, part: part as FloorPart & { sellingPrice: number } };
  }
  return null;
}

/**
 * What an item sells for (ADR-015). A wholesale client always gets the
 * wholesale price; anyone else gets it from the item's wholesale quantity.
 * The price that applies is also the lowest one the line may be sold at.
 *
 * Client safe: the till shows the same price the server enforces.
 */
export type PricedItem = {
  sellingPrice: number | null;
  wholesalePrice?: number | null;
  wholesaleMinQty?: number | null;
};

export type Buying = {
  /** The client is marked wholesale. */
  wholesaleClient: boolean;
  /** How many units of the item are on the document, packs counted out. */
  units: number;
};

export function wholesaleApplies(item: PricedItem, buying: Buying): boolean {
  if (item.wholesalePrice == null) return false;
  if (buying.wholesaleClient) return true;
  return item.wholesaleMinQty != null && item.wholesaleMinQty > 0 && buying.units >= item.wholesaleMinQty;
}

/** The price of one unit, or null when the item has no price. */
export function unitPriceFor(item: PricedItem, buying: Buying): number | null {
  if (!wholesaleApplies(item, buying)) return item.sellingPrice;
  const wholesale = item.wholesalePrice as number;
  return item.sellingPrice == null ? wholesale : Math.min(wholesale, item.sellingPrice);
}

/**
 * A line's price after the client or the quantity changed. A line still at one
 * of the item's own prices follows the rule; one negotiated up keeps its price
 * unless that is now below the lowest allowed.
 */
export function repriceLine(item: PricedItem, line: { unitPrice: number; packSize: number }, buying: Buying): number {
  const unit = unitPriceFor(item, buying);
  if (unit == null) return line.unitPrice;
  const now = unit * line.packSize;
  const own = [item.sellingPrice, item.wholesalePrice].filter((p): p is number => p != null).map((p) => p * line.packSize);
  if (own.some((p) => Math.abs(p - line.unitPrice) < 0.005)) return now;
  return Math.max(line.unitPrice, now);
}

/** Units of one item across a document's lines, which is what the wholesale quantity counts. */
export function unitsOfItem(lines: Iterable<{ partId?: string | null; quantity?: number }>, partId: string): number {
  let units = 0;
  for (const line of lines) if (line.partId === partId) units += Number(line.quantity) > 0 ? Number(line.quantity) : 0;
  return units;
}

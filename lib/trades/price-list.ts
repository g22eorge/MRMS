/**
 * The price list's rules (trade workspaces): reading a typed price, cleaning a
 * kit's stock items, and turning price list rows into quotation lines.
 *
 * Pure: the Settings page, the quotation form and tests share it.
 */

export const MAX_KIT_PARTS = 8;

/** A typed price: null when empty, "invalid" when not a number of zero or more. */
export function priceFromInput(raw: string): number | null | "invalid" {
  const text = raw.replace(/[,\s]/g, "");
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) return "invalid";
  return Math.round(value * 100) / 100;
}

export type KitPart = { partId: string; qty: number };

/** A kit's stock items: only the business's own, whole quantities of one or more, each once. */
export function cleanKitParts(rows: readonly { partId: string; qty: number | string }[], ownParts: ReadonlySet<string>): KitPart[] {
  const out: KitPart[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row.partId || !ownParts.has(row.partId) || seen.has(row.partId)) continue;
    const qty = Math.floor(Number(row.qty));
    if (!Number.isFinite(qty) || qty < 1) continue;
    seen.add(row.partId);
    out.push({ partId: row.partId, qty: Math.min(qty, 9999) });
    if (out.length >= MAX_KIT_PARTS) break;
  }
  return out;
}

export type PriceListEntry =
  | { id: string; kind: "SERVICE"; name: string; unit: string | null; price: number | null }
  | { id: string; kind: "KIT"; name: string; parts: KitPart[] };

export type QuoteLineDraft = { partId: string | null; description: string; quantity: number; unitPrice: number };

/**
 * The quotation lines a price list entry adds: one line for a service, at its
 * price (blank to type); one line per stock item for a kit, at the item's
 * selling price, keeping its stock link.
 */
export function quoteLinesFor(
  entry: PriceListEntry,
  parts: ReadonlyMap<string, { name: string; sellingPrice: number | null }>,
): QuoteLineDraft[] {
  if (entry.kind === "SERVICE") {
    const description = entry.unit ? `${entry.name}, per ${entry.unit}` : entry.name;
    return [{ partId: null, description, quantity: 1, unitPrice: entry.price ?? 0 }];
  }
  const lines: QuoteLineDraft[] = [];
  for (const p of entry.parts) {
    const part = parts.get(p.partId);
    if (part) lines.push({ partId: p.partId, description: part.name, quantity: p.qty, unitPrice: part.sellingPrice ?? 0 });
  }
  return lines;
}

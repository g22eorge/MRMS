import { parseAmount } from "@/lib/import/csv";
import { cleanCode } from "@/lib/inventory/item-code";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";

export type ProductColumns = {
  name: number;
  sku: number;
  unitCost: number;
  sellingPrice: number;
  qtyOnHand: number;
  category: number;
  barcode?: number;
  wholesalePrice?: number;
};

export type PlannedProduct = {
  line: number;
  sku: string;
  name: string;
  unitCost: number | null;
  sellingPrice: number | null;
  category: string | null;
  openingQty: number;
  barcode: string | null;
  wholesalePrice: number | null;
};

export type ProductImportPlan =
  | { status: "INVALID"; problems: Array<{ line: number; reason: string }> }
  | { status: "READY"; products: PlannedProduct[]; skipped: Array<{ line: number; reason: string }> };

/**
 * Decide, before anything is written, what a product file would do.
 *
 * A line that names something already in stock is skipped, as is a line with
 * no name: neither is a mistake in the file. A negative cost, price or
 * quantity is a mistake, and one of them makes the whole file INVALID, so a
 * file is either imported or not, never half of it.
 *
 * Codes for lines without one continue the organisation's SKU-0001 series and
 * are assigned here, so the write that follows needs no further reads.
 */
export function planProductImport(input: {
  lines: string[][];
  col: ProductColumns;
  existing: Array<{ sku: string; name: string; barcode?: string | null; packBarcode?: string | null }>;
}): ProductImportPlan {
  const takenSkus = new Set(input.existing.map((p) => p.sku.toLowerCase()));
  const takenNames = new Set(input.existing.map((p) => p.name.trim().toLowerCase()));
  const takenBarcodes = new Set(input.existing.flatMap((p) => [p.barcode, p.packBarcode]).filter(Boolean));
  let lastNumber = 0;
  for (const { sku } of input.existing) {
    const match = /^SKU-(\d+)$/i.exec(sku);
    if (match) lastNumber = Math.max(lastNumber, Number(match[1]));
  }
  const nextSku = () => {
    for (;;) {
      lastNumber += 1;
      const candidate = `SKU-${String(lastNumber).padStart(4, "0")}`;
      if (!takenSkus.has(candidate.toLowerCase())) return candidate;
    }
  };

  const problems: Array<{ line: number; reason: string }> = [];
  const skipped: Array<{ line: number; reason: string }> = [];
  const products: PlannedProduct[] = [];

  input.lines.forEach((cells, index) => {
    const line = index + 2;
    const at = (i: number | undefined) => (i !== undefined && i >= 0 ? (cells[i] ?? "").trim() : "");

    const name = sanitizeText(at(input.col.name));
    if (!name) { skipped.push({ line, reason: "No name" }); return; }
    const givenSku = sanitizeText(at(input.col.sku));
    if (givenSku && takenSkus.has(givenSku.toLowerCase())) { skipped.push({ line, reason: `Code ${givenSku} already exists` }); return; }
    if (!givenSku && takenNames.has(name.toLowerCase())) { skipped.push({ line, reason: `${name} already exists` }); return; }

    const barcode = cleanCode(at(input.col.barcode)) || null;
    // A spreadsheet that shows 6001234567890 as 6E+12 has lost the digits.
    if (barcode && /^\d(\.\d+)?E\+\d+$/i.test(barcode)) { problems.push({ line, reason: `Barcode ${barcode} was shortened by the spreadsheet` }); return; }
    if (barcode && takenBarcodes.has(barcode)) { skipped.push({ line, reason: `Barcode ${barcode} already exists` }); return; }

    const unitCost = parseAmount(at(input.col.unitCost));
    const sellingPrice = parseAmount(at(input.col.sellingPrice));
    const wholesalePrice = parseAmount(at(input.col.wholesalePrice));
    const qty = parseAmount(at(input.col.qtyOnHand));
    const negative = [
      unitCost !== null && unitCost < 0 ? "cost" : null,
      sellingPrice !== null && sellingPrice < 0 ? "price" : null,
      wholesalePrice !== null && wholesalePrice < 0 ? "wholesale price" : null,
      qty !== null && qty < 0 ? "quantity" : null,
    ].filter((field): field is string => field !== null);
    if (negative.length > 0) {
      problems.push({ line, reason: `Negative ${negative.join(" and ")}` });
      return;
    }

    const sku = givenSku || nextSku();
    takenSkus.add(sku.toLowerCase());
    takenNames.add(name.toLowerCase());
    if (barcode) takenBarcodes.add(barcode);
    products.push({
      line,
      sku,
      name,
      unitCost,
      sellingPrice,
      category: sanitizeOptionalText(at(input.col.category)),
      openingQty: qty !== null && qty > 0 ? Math.floor(qty) : 0,
      barcode,
      wholesalePrice,
    });
  });

  if (problems.length > 0) return { status: "INVALID", problems };
  return { status: "READY", products, skipped };
}

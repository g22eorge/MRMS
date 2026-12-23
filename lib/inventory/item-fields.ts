import { cleanCode, codeTaken } from "@/lib/inventory/item-code";
import type { Db, TxClient } from "@/lib/prisma";

/** The barcode, serial, pack and wholesale boxes of the item forms (ADR-015). */
export type ItemSellingFields = {
  barcode: string | null;
  trackSerials: boolean;
  packName: string | null;
  packSize: number | null;
  packBarcode: string | null;
  wholesalePrice: number | null;
  wholesaleMinQty: number | null;
};

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();

/** Read and check them. The message is fit to show on the form. */
export function readSellingFields(formData: FormData): { ok: true; fields: ItemSellingFields } | { ok: false; error: string } {
  const whole = (name: string) => (text(formData, name) ? Number(text(formData, name)) : null);
  const packSize = whole("packSize");
  const wholesaleMinQty = whole("wholesaleMinQty");
  const wholesalePrice = whole("wholesalePrice");
  const packBarcode = cleanCode(text(formData, "packBarcode")) || null;
  if (packSize != null && (!Number.isInteger(packSize) || packSize < 2)) return { ok: false, error: "A pack holds 2 or more, as a whole number." };
  if (packSize == null && packBarcode) return { ok: false, error: "Enter how many are in the pack." };
  if (wholesalePrice != null && !(wholesalePrice >= 0)) return { ok: false, error: "Enter a wholesale price of zero or more." };
  if (wholesaleMinQty != null && (!Number.isInteger(wholesaleMinQty) || wholesaleMinQty < 1)) {
    return { ok: false, error: "The wholesale quantity is a whole number, 1 or more." };
  }
  if (wholesaleMinQty != null && wholesalePrice == null) return { ok: false, error: "Enter the wholesale price for that quantity." };
  return {
    ok: true,
    fields: {
      barcode: cleanCode(text(formData, "barcode")) || null,
      trackSerials: text(formData, "trackSerials") === "true",
      packName: packSize != null ? text(formData, "packName").slice(0, 40) || null : null,
      packSize,
      packBarcode,
      wholesalePrice,
      wholesaleMinQty,
    },
  };
}

/** Why these fields cannot be saved on this item, or null. */
export async function sellingFieldsRefusal(
  db: Db | TxClient,
  orgId: string,
  fields: ItemSellingFields,
  partId?: string,
): Promise<string | null> {
  const taken = await codeTaken(db, orgId, fields, partId);
  if (taken) return taken;
  if (partId && !fields.trackSerials) {
    // Left behind, they would claim units are in stock that had long been sold.
    const named = await db.itemSerial.count({ where: { orgId, partId, status: { in: ["IN_STOCK", "IN_TRANSIT"] } } });
    if (named) return `${named} in stock still ${named === 1 ? "has a serial number" : "have serial numbers"}. Remove them before switching serial numbers off.`;
  }
  return null;
}

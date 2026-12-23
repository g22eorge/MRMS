import { findItemByCode } from "@/lib/inventory/item-code";
import { unitPriceFor } from "@/lib/inventory/item-price";
import type { Db } from "@/lib/prisma";

export type FoundItem = {
  id: string;
  name: string;
  sku: string;
  /** What one more of it sells for on this sale. */
  price: number | null;
  /** In stock where this till sells from. */
  here: number;
  trackSerials: boolean;
};

/** Items whose name, code, barcode or maker holds every word typed. Those in stock first. */
export async function findItems(
  db: Db,
  input: { orgId: string; query: string; locationId: string | null; take?: number; wholesaleClient?: boolean; onSale?: ReadonlyMap<string, number> },
): Promise<FoundItem[]> {
  const { orgId, locationId } = input;
  const words = input.query.trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return [];
  const contains = (word: string) => ({ contains: word, mode: "insensitive" as const });
  const exact = await findItemByCode(db, orgId, input.query, { locationId });
  const rows = await db.part.findMany({
    where: {
      orgId,
      isActive: true,
      OR: [
        ...(exact ? [{ id: exact.partId }] : []),
        { AND: words.map((word) => ({ OR: [{ name: contains(word) }, { sku: contains(word) }, { barcode: contains(word) }, { manufacturer: contains(word) }] })) },
      ],
    },
    orderBy: { name: "asc" },
    take: 60,
    select: {
      id: true, name: true, sku: true, sellingPrice: true, wholesalePrice: true, wholesaleMinQty: true, trackSerials: true,
      locationStocks: { where: { locationId: locationId ?? "" }, select: { qtyOnHand: true } },
    },
  });
  return rows
    .map((p) => ({ id: p.id, name: p.name, sku: p.sku, price: unitPriceFor(p, { wholesaleClient: Boolean(input.wholesaleClient), units: (input.onSale?.get(p.id) ?? 0) + 1 }), trackSerials: p.trackSerials, here: p.locationStocks[0]?.qtyOnHand ?? 0 }))
    .sort((a, b) => Number(b.id === exact?.partId) - Number(a.id === exact?.partId) || Number(b.here > 0) - Number(a.here > 0))
    .slice(0, input.take ?? 12);
}

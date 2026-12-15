import type { TxClient } from "@/lib/prisma";
import { itemNameKey } from "@/lib/inventory/item-name";
import { generatePartSku } from "@/lib/inventory/part-sku";

/**
 * The stock item a purchase line typed by hand is for: the active one already
 * called that, or a new one. Without it the delivery raised a bill but put
 * nothing in stock, so the goods could not be sold from it (2026-12-14).
 * The caller checks the plan's item limit first (`newItemNames`).
 */
export async function itemForPurchase(tx: TxClient, orgId: string, description: string): Promise<{ id: string; purchaseFactor: number }> {
  const name = description.trim().replace(/\s+/g, " ");
  const existing = await tx.part.findFirst({
    where: { orgId, isActive: true, name: { equals: name, mode: "insensitive" } },
    orderBy: { createdAt: "asc" },
    select: { id: true, purchaseUomFactor: true },
  });
  if (existing) return { id: existing.id, purchaseFactor: existing.purchaseUomFactor && existing.purchaseUomFactor > 0 ? existing.purchaseUomFactor : 1 };
  const created = await tx.part.create({
    data: { orgId, sku: await generatePartSku(orgId, tx), name, isActive: true },
    select: { id: true },
  });
  return { id: created.id, purchaseFactor: 1 };
}

/** Which of these typed names would each add a stock item. */
export async function newItemNames(db: Pick<TxClient, "part">, orgId: string, descriptions: string[]): Promise<string[]> {
  const wanted = new Map(descriptions.map((d) => [itemNameKey(d), d.trim().replace(/\s+/g, " ")]));
  if (!wanted.size) return [];
  const existing = await db.part.findMany({
    where: { orgId, isActive: true, OR: [...wanted.values()].map((name) => ({ name: { equals: name, mode: "insensitive" as const } })) },
    select: { name: true },
  });
  for (const part of existing) wanted.delete(itemNameKey(part.name));
  return [...wanted.values()];
}

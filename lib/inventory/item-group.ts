import { generatePartSku } from "@/lib/inventory/part-sku";
import { MAX_NEW_VARIANTS, variantLabelOf, variantName } from "@/lib/inventory/variant-text";
import type { TxClient } from "@/lib/prisma";

/** Why the sizes or colours cannot be added; the message is fit to show. */
export class VariantRefused extends Error {}

/**
 * Add sizes or colours to an item (ADR-015). Each is an ordinary stock item
 * with its own count, price and barcode, starting at the prices and settings
 * of the item it was added from, with nothing in stock.
 *
 * The first time, the item itself becomes one of them (`self`) and its name
 * gains its size and colour. The caller checks the plan's item limit.
 */
export async function addVariants(
  tx: TxClient,
  params: { orgId: string; partId: string; optionNames: string[]; self: string[] | null; add: string[][] },
): Promise<{ groupId: string; created: string[] }> {
  const { orgId, partId } = params;
  // Two people adding to one item wait here, so a size is not made twice.
  await tx.$queryRaw`SELECT id FROM "Part" WHERE id = ${partId} AND "orgId" = ${orgId} FOR UPDATE`;
  const part = await tx.part.findFirst({
    where: { id: partId, orgId },
    select: {
      id: true, name: true, manufacturer: true, unitCost: true, sellingPrice: true, category: true, description: true, shortDescription: true,
      taxable: true, taxRate: true, baseUom: true, saleUom: true, purchaseUom: true, saleUomFactor: true, purchaseUomFactor: true,
      reorderLevel: true, trackSerials: true, packName: true, packSize: true, wholesalePrice: true, wholesaleMinQty: true,
      groupId: true, group: { select: { id: true, name: true, optionNames: true } },
    },
  });
  if (!part) throw new VariantRefused("Item not found.");

  let group = part.group;
  if (!group) {
    const optionNames = params.optionNames.map((name) => name.trim().slice(0, 40)).filter(Boolean);
    if (!optionNames.length || optionNames.length > 2) throw new VariantRefused("Say what changes, for example Size.");
    if (new Set(optionNames.map((name) => name.toLowerCase())).size !== optionNames.length) throw new VariantRefused("The two things that change need different names.");
    if (!params.self || params.self.length !== optionNames.length || params.self.some((value) => !value)) throw new VariantRefused("Choose which one this item is.");
    group = await tx.itemGroup.create({ data: { orgId, name: part.name, optionNames }, select: { id: true, name: true, optionNames: true } });
    await tx.part.updateMany({
      where: { id: partId, orgId },
      data: { groupId: group.id, variantLabel: variantLabelOf(params.self), name: variantName(group.name, params.self) },
    });
  } else {
    await tx.$queryRaw`SELECT id FROM "ItemGroup" WHERE id = ${group.id} AND "orgId" = ${orgId} FOR UPDATE`;
  }

  const options = group.optionNames.length;
  const have = await tx.part.findMany({ where: { orgId, groupId: group.id }, select: { variantLabel: true } });
  const taken = new Set(have.map((row) => (row.variantLabel ?? "").toLowerCase()));
  const wanted = params.add.filter((values) => {
    if (values.length !== options || values.some((value) => !value)) return false;
    const key = variantLabelOf(values).toLowerCase();
    if (taken.has(key)) return false;
    taken.add(key);
    return true;
  });
  if (!wanted.length) throw new VariantRefused("Tick at least one to add.");
  if (wanted.length > MAX_NEW_VARIANTS) throw new VariantRefused(`Add up to ${MAX_NEW_VARIANTS} at a time.`);

  const { id: _id, name: _name, group: _group, groupId: _groupId, ...shared } = part;
  const created: string[] = [];
  for (const values of wanted) {
    const row = await tx.part.create({
      data: { ...shared, orgId, sku: await generatePartSku(orgId, tx), name: variantName(group.name, values), groupId: group.id, variantLabel: variantLabelOf(values) },
      select: { id: true },
    });
    created.push(row.id);
  }
  return { groupId: group.id, created };
}

/** The items of a group, in the order they were added. */
export function loadVariants(tx: Pick<TxClient, "part">, orgId: string, groupId: string) {
  return tx.part.findMany({
    where: { orgId, groupId },
    orderBy: [{ createdAt: "asc" }, { sku: "asc" }],
    select: { id: true, sku: true, name: true, variantLabel: true, qtyOnHand: true, sellingPrice: true, isActive: true },
  });
}

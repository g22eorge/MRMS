import type { Prisma } from "@prisma/client";

import { linesHoldingDelivery } from "@/lib/commercial/invoice-stock";
import { recostMovements } from "@/lib/inventory/stock";
import type { TxClient } from "@/lib/prisma";

/**
 * Purchases whose goods are in (or already sold) while the supplier or the
 * cost is still to be found. They come from "Add to inventory" on an invoice
 * (lib/commercial/invoice-purchase.ts).
 */

/** Stands in for a supplier nobody has named yet. It is not a supplier: lists leave it out (`realSuppliers`) and it cannot be edited. */
export const UNKNOWN_SUPPLIER = "Supplier not known";

const unknownSupplier = { name: { equals: UNKNOWN_SUPPLIER, mode: "insensitive" }, isActive: false } satisfies Prisma.SupplierWhereInput;
/** Adds to any supplier list: everyone but the stand-in. */
export const realSuppliers = { NOT: unknownSupplier } satisfies Prisma.SupplierWhereInput;

export async function unknownSupplierId(tx: TxClient, orgId: string): Promise<string> {
  const found = await tx.supplier.findFirst({ where: { orgId, ...unknownSupplier }, orderBy: { createdAt: "asc" }, select: { id: true } });
  return (found ?? (await tx.supplier.create({ data: { orgId, name: UNKNOWN_SUPPLIER, isActive: false }, select: { id: true } }))).id;
}

export const isUnknownSupplier = (supplier: { name: string; isActive: boolean }) => !supplier.isActive && supplier.name.toLowerCase() === UNKNOWN_SUPPLIER.toLowerCase();

/** Orders with goods received, no bill, and a supplier or a cost missing. */
export const needsDetailsWhere = {
  status: { in: ["RECEIVED", "PARTIAL"] },
  supplierBills: { none: { status: { not: "CANCELLED" } } },
  OR: [
    { supplier: unknownSupplier },
    { items: { some: { qtyReceived: { gt: 0 }, unitCost: { lte: 0 } } } },
  ],
} satisfies Prisma.PurchaseOrderWhereInput;

/** Why the details were not saved. `message` is fit to show to staff. */
export class PurchaseRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PurchaseRefused";
  }
}

/**
 * Add the supplier, the date or what each item cost. A cost goes on the order,
 * its deliveries and the stock ledger, on the sales the goods were bought for,
 * and into the average cost of any still in stock. What is left out stays as
 * it was. `complete` says both are now known, so the bill can be made.
 */
export async function addPurchaseDetails(
  tx: TxClient,
  input: { orgId: string; poId: string; supplierId: string | null; boughtOn: Date | null; costs: Map<string, number> },
): Promise<{ complete: boolean; reference: string; supplierName: string; total: number }> {
  const { orgId, poId } = input;
  await tx.$queryRaw`SELECT id FROM "PurchaseOrder" WHERE id = ${poId} AND "orgId" = ${orgId} FOR UPDATE`;
  const po = await tx.purchaseOrder.findFirst({
    where: { id: poId, orgId, ...needsDetailsWhere },
    select: {
      id: true, reference: true, supplierId: true, currency: true, exchangeRateToBase: true,
      items: { select: { id: true, partId: true, qtyReceived: true, unitCost: true, part: { select: { purchaseUomFactor: true } } } },
      goodsReceivedNotes: { where: { status: "POSTED" }, select: { id: true, grnNumber: true } },
    },
  });
  if (!po) throw new PurchaseRefused("This purchase already has its supplier and cost.");

  if (input.supplierId) {
    const supplier = await tx.supplier.findFirst({ where: { id: input.supplierId, orgId, isActive: true }, select: { id: true } });
    if (!supplier) throw new PurchaseRefused("Supplier not found.");
    await tx.goodsReceived.updateMany({ where: { poId, orgId }, data: { supplierId: supplier.id } });
  }
  await tx.purchaseOrder.update({
    where: { id: poId },
    data: {
      ...(input.supplierId ? { supplierId: input.supplierId } : {}),
      ...(input.boughtOn ? { orderedAt: input.boughtOn } : {}),
    },
  });

  const changed = new Set<string>();
  for (const item of po.items) {
    const cost = input.costs.get(item.id);
    if (cost === undefined || cost === item.unitCost) continue;
    await tx.purchaseOrderItem.update({ where: { id: item.id }, data: { unitCost: cost } });
    await tx.goodsReceivedItem.updateMany({ where: { poItemId: item.id, grn: { orgId, poId } }, data: { unitCost: cost } });
    if (item.partId) changed.add(item.partId);
  }
  for (const partId of changed) {
    const of = po.items.filter((i) => i.partId === partId && i.qtyReceived > 0);
    const units = of.reduce((sum, i) => sum + i.qtyReceived * (i.part?.purchaseUomFactor || 1), 0);
    if (!(units > 0)) continue;
    const each = (costOf: (i: (typeof of)[number]) => number) => of.reduce((sum, i) => sum + i.qtyReceived * costOf(i), 0) / units;
    const now = each((i) => input.costs.get(i.id) ?? i.unitCost);
    await costPart(tx, { orgId, partId, grns: po.goodsReceivedNotes, was: each((i) => i.unitCost), now });
  }

  const after = await tx.purchaseOrder.findUniqueOrThrow({
    where: { id: poId },
    select: { supplier: { select: { name: true, isActive: true } }, items: { select: { qtyReceived: true, unitCost: true } } },
  });
  const received = after.items.filter((i) => i.qtyReceived > 0);
  return {
    complete: !isUnknownSupplier(after.supplier) && received.every((i) => i.unitCost > 0),
    reference: po.reference ?? "Purchase",
    supplierName: after.supplier.name,
    total: received.reduce((sum, i) => sum + i.qtyReceived * i.unitCost, 0),
  };
}

/** Put a part's cost per base unit, learned late, everywhere its delivery went. */
async function costPart(
  tx: TxClient,
  { orgId, partId, grns, was, now }: { orgId: string; partId: string; grns: Array<{ id: string; grnNumber: string }>; was: number; now: number },
): Promise<void> {
  const grnIds = grns.map((g) => g.id);
  const incoming = { orgId, partId, sourceType: "GRN" as const, sourceId: { in: grnIds }, type: "IN" as const };
  const cameIn = (await tx.partStockTransaction.aggregate({ where: incoming, _sum: { quantity: true } }))._sum.quantity ?? 0;
  await recostMovements(tx, { orgId, partId, grnIds, unitCost: now });

  // The invoice lines these goods were bought for, unless the match was undone
  // since or the line matched again to other stock.
  let sold = 0;
  for (const grn of grns) {
    for (const held of await linesHoldingDelivery(tx, orgId, grn.grnNumber)) {
      if (held.partId !== partId) continue;
      const costed = await tx.invoiceLine.updateMany({ where: { id: held.lineId, orgId, sourceId: partId, stockTakenQty: { gt: 0 } }, data: { costAtSale: now } });
      if (!costed.count) continue;
      await recostMovements(tx, { orgId, partId, moveId: held.moveId, unitCost: now });
      sold += held.taken;
    }
  }

  await tx.$queryRaw`SELECT id FROM "Part" WHERE id = ${partId} AND "orgId" = ${orgId} FOR UPDATE`;
  const part = await tx.part.findFirst({ where: { id: partId, orgId }, select: { qtyOnHand: true, unitCost: true } });
  if (!part) return;
  const average = part.unitCost ?? 0;
  const still = Math.min(Math.max(0, cameIn - sold), part.qtyOnHand);
  let next: number | null = null;
  if (!(average > 0)) next = now;
  // Still in stock: take them out of the average at the old cost, back in at the new.
  else if (still > 0) next = average + (still * (now - (was > 0 ? was : average))) / part.qtyOnHand;
  // None left, and the cost shown is this purchase's own.
  else if (was > 0 && part.qtyOnHand <= 0 && Math.abs(average - was) < 0.01) next = now;
  if (next !== null && next > 0) await tx.part.updateMany({ where: { id: partId, orgId }, data: { unitCost: next } });
}

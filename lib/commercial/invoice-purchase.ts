import { lockForMatch, linesHoldingDelivery, matchInvoiceLineToStock, MatchRefused, type MatchTarget } from "@/lib/commercial/invoice-stock";
import { branchForNewRecord, type BranchActor } from "@/lib/branches/scope";
import { ensureDefaultStockLocation } from "@/lib/inventory/locations";
import { itemForPurchase } from "@/lib/inventory/new-item";
import { unknownSupplierId } from "@/lib/inventory/purchase-details";
import { moveStock, recostMovements } from "@/lib/inventory/stock";
import type { TxClient } from "@/lib/prisma";

/**
 * "Add to inventory" on an invoice already raised: goods sold that were never
 * recorded as bought. Writes the purchase they should have had (the stock item,
 * an order, its delivery), puts them in stock and takes them out again for this
 * line. The prices, total, payments and receipts stay as they are.
 *
 * Supplier and cost may be unknown: the purchase then waits under "Needs cost"
 * and no bill is made, because a bill for nothing reads as nothing owed.
 */
export async function addInvoiceLineToInventory(
  tx: TxClient,
  input: MatchTarget & {
    actor: BranchActor;
    lineId: string | null;
    /** The stock item, when the line names one; otherwise found or made by `name`. */
    partId: string | null;
    name: string;
    supplierId: string | null;
    /** Cost of one, as the invoice counts them, in the home currency. */
    unitCost: number | null;
    boughtOn: Date | null;
    currency: string;
    poReference: string;
    grnNumber: string;
  },
): Promise<{ invoiceNumber: string; partName: string; taken: number; poId: string; complete: boolean }> {
  const { orgId, invoiceId, userId } = input;
  const invoice = await lockForMatch(tx, input);
  const line = input.lineId
    ? await tx.invoiceLine.findFirst({ where: { id: input.lineId, orgId, invoiceId }, select: { id: true, quantity: true, stockTakenQty: true, sourceType: true, sourceId: true, saleUomFactor: true } })
    : null;
  if (input.lineId && !line) throw new MatchRefused("That line is no longer on the invoice.");
  if (!input.lineId && invoice._count.lines > 0) throw new MatchRefused("Choose the line to add.");
  if (line && line.stockTakenQty > 0) throw new MatchRefused("This line is already matched to stock.");

  const partId = input.partId ?? (await itemForPurchase(tx, orgId, input.name)).id;
  // Locked: its average cost is read here and put back below.
  await tx.$queryRaw`SELECT id FROM "Part" WHERE id = ${partId} AND "orgId" = ${orgId} FOR UPDATE`;
  const part = await tx.part.findFirst({ where: { id: partId, orgId, isActive: true }, select: { id: true, name: true, saleUomFactor: true, purchaseUomFactor: true, qtyOnHand: true, unitCost: true } });
  if (!part) throw new MatchRefused("That item is not in your inventory.");

  // The invoice counts in sale units, stock in base units, an order in purchase units.
  const named = line?.sourceType === "Part" && line.sourceId === part.id;
  const saleUnit = (named ? line?.saleUomFactor : null) ?? part.saleUomFactor ?? 1;
  const purchaseUnit = part.purchaseUomFactor && part.purchaseUomFactor > 0 ? part.purchaseUomFactor : 1;
  const units = (line?.quantity ?? 1) * saleUnit;
  const ordered = Math.round((units / purchaseUnit) * 1e6) / 1e6;
  if (!(units > 0)) throw new MatchRefused("This line has no quantity to add.");
  if (!Number.isInteger(ordered)) throw new MatchRefused("This is not a whole number of what you buy it in. Record the purchase, then match the line to stock.");
  const baseCost = input.unitCost && input.unitCost > 0 ? input.unitCost / saleUnit : null;
  const orderCost = baseCost === null ? 0 : baseCost * purchaseUnit;

  if (input.supplierId && !(await tx.supplier.findFirst({ where: { id: input.supplierId, orgId, isActive: true }, select: { id: true } }))) {
    throw new MatchRefused("Supplier not found.");
  }
  const supplierId = input.supplierId ?? (await unknownSupplierId(tx, orgId));
  const branchId = await branchForNewRecord(tx, orgId, input.actor, invoice.branchId);
  const here = await tx.stockLocation.findFirst({
    where: { orgId, isActive: true, branchId: invoice.branchId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    select: { id: true },
  });
  const locationId = here?.id ?? (await ensureDefaultStockLocation(tx, orgId));
  // With no date given: the goods were here by the day they were sold.
  const receivedAt = input.boughtOn ?? invoice.issuedAt ?? invoice.createdAt;

  const po = await tx.purchaseOrder.create({
    data: {
      orgId, branchId, supplierId, status: "RECEIVED", currency: input.currency, reference: input.poReference,
      orderedAt: input.boughtOn, receivedAt, notes: `Added from invoice ${invoice.invoiceNumber}`,
      items: { create: [{ description: part.name, qtyOrdered: ordered, qtyReceived: ordered, unitCost: orderCost, partId: part.id }] },
    },
    select: { id: true, items: { select: { id: true } } },
  });
  const grn = await tx.goodsReceived.create({
    data: {
      orgId, branchId, grnNumber: input.grnNumber, supplierId, poId: po.id, locationId, receivedAt, createdById: userId,
      items: { create: [{ poItemId: po.items[0].id, partId: part.id, description: part.name, quantity: ordered, unitCost: orderCost }] },
    },
    select: { id: true },
  });
  await moveStock(tx, {
    orgId, partId: part.id, change: units, locationId, userId,
    source: { type: "GRN", id: grn.id }, reason: `Received via ${input.grnNumber}`, receiptCost: baseCost,
  });
  const matched = await matchInvoiceLineToStock(tx, {
    orgId, invoiceId, userId, lineId: line?.id ?? null, partId: part.id, bought: { grnNumber: input.grnNumber, locationId, baseCost },
  });
  if (baseCost !== null) {
    // They came and went at their own cost: other stock of the item keeps its
    // average, and the ledger says what these were worth.
    if (part.qtyOnHand > 0) await tx.part.updateMany({ where: { id: part.id, orgId }, data: { unitCost: part.unitCost } });
    for (const held of await linesHoldingDelivery(tx, orgId, input.grnNumber)) {
      await recostMovements(tx, { orgId, partId: part.id, moveId: held.moveId, unitCost: baseCost });
    }
  }
  return { ...matched, poId: po.id, complete: Boolean(input.supplierId) && baseCost !== null };
}

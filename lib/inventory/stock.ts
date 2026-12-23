import type { ItemSerialStatus, StockSourceType, StockTransactionType } from "@prisma/client";

import type { TxClient } from "@/lib/prisma";
import { ensureDefaultStockLocation } from "@/lib/inventory/locations";
import { cleanSerial, SerialRefused, serialsIn, serialsOut, type SerialLink, type SerialRefusal } from "@/lib/inventory/serials";

/**
 * Stock on hand (issue #18, ADR-008). The only writer of a part's total
 * (`Part.qtyOnHand`), its location stock (`PartLocationStock.qtyOnHand`) and
 * the stock ledger (`PartStockTransaction`). Every change to stock on hand is
 * one call to `moveStock`, so each one:
 *
 * - is scoped to the organisation;
 * - happens at a location (the organisation's default when none is named),
 *   keeping a part's location rows adding up to its total;
 * - never takes stock below zero, at the location or in total;
 * - writes one ledger row: IN and OUT carry the quantity, ADJUST the signed change;
 * - moves the serial numbers with the units, for an item that keeps them (ADR-015).
 *
 * Quantities are in the part's base units.
 */

export type StockRefusal = "PART_NOT_FOUND" | "LOCATION_NOT_FOUND" | "INVALID_QUANTITY" | "INSUFFICIENT_STOCK" | SerialRefusal;

/**
 * Thrown by `moveStock`. `message` is fit to show to staff. Let it leave the
 * caller's transaction so the whole operation rolls back; do not catch it
 * inside the transaction and carry on.
 */
export class StockRefused extends Error {
  constructor(
    message: string,
    public readonly code: StockRefusal,
  ) {
    super(message);
    this.name = "StockRefused";
  }
}

export type StockMove = {
  orgId: string;
  partId: string;
  /** Base units: positive brings stock in, negative takes it out. */
  change: number;
  /** Ledger type. Defaults to IN or OUT by the sign; pass ADJUST for a correction. */
  kind?: StockTransactionType;
  /** Where it happens. The organisation's default location when omitted. */
  locationId?: string | null;
  userId?: string | null;
  reason?: string | null;
  /** What caused it: a document of a listed type, or an invoice line (no type). */
  source?: { type?: StockSourceType; id: string };
  jobId?: string | null;
  saleId?: string | null;
  /**
   * Cost per base unit of stock coming in. When positive it is recorded on the
   * ledger row and folded into the part's weighted-average cost.
   */
  receiptCost?: number | null;
  /**
   * Taking a receipt back out (a reversed goods received note): the cost per
   * base unit it came in at, so the average cost it blended in is taken out
   * again (finding 50).
   */
  reversedReceiptCost?: number | null;
  /** The units that move, for an item that keeps serial numbers. */
  serials?: string[];
  /** The line or transfer that took the units out, kept on each serial. */
  serialLink?: Pick<SerialLink, "saleItemId" | "invoiceLineId" | "transferId">;
};

/** Where a unit has gone, from what took it. */
function serialStatusFor(move: StockMove): ItemSerialStatus {
  if (move.serialLink?.transferId || move.source?.type === "TRANSFER") return "IN_TRANSIT";
  if (move.saleId || move.serialLink?.saleItemId || move.serialLink?.invoiceLineId) return "SOLD";
  if (move.jobId) return "USED";
  if (move.source?.type === "SUPPLIER_RETURN" || move.source?.type === "GRN") return "SUPPLIER_RETURN";
  return "WRITTEN_OFF";
}

export type StockMoved = { partName: string; locationId: string; before: number; after: number };

export async function moveStock(tx: TxClient, move: StockMove): Promise<StockMoved> {
  const { orgId, partId, change } = move;
  if (!Number.isFinite(change) || change === 0) {
    throw new StockRefused("Enter a quantity other than zero.", "INVALID_QUANTITY");
  }
  const part = await tx.part.findFirst({
    where: { id: partId, orgId },
    select: { id: true, name: true, qtyOnHand: true, unitCost: true, trackSerials: true },
  });
  if (!part) throw new StockRefused("That item is not in your inventory.", "PART_NOT_FOUND");

  let locationId: string;
  if (move.locationId) {
    const location = await tx.stockLocation.findFirst({ where: { id: move.locationId, orgId }, select: { id: true } });
    if (!location) throw new StockRefused("That stock location is not in your inventory.", "LOCATION_NOT_FOUND");
    locationId = location.id;
  } else {
    locationId = await ensureDefaultStockLocation(tx, orgId);
  }

  if (change < 0) {
    const need = -change;
    // Conditional decrements: of two concurrent moves, the one that would
    // take stock below zero finds nothing to update.
    const total = await tx.part.updateMany({
      where: { id: partId, orgId, qtyOnHand: { gte: need } },
      data: { qtyOnHand: { decrement: need } },
    });
    if (!total.count) {
      throw new StockRefused(`Not enough stock — only ${part.qtyOnHand} of ${part.name} on hand.`, "INSUFFICIENT_STOCK");
    }
    const here = await tx.partLocationStock.updateMany({
      where: { orgId, partId, locationId, qtyOnHand: { gte: need } },
      data: { qtyOnHand: { decrement: need } },
    });
    if (!here.count) {
      const [row, location] = await Promise.all([
        tx.partLocationStock.findUnique({ where: { partId_locationId: { partId, locationId } }, select: { qtyOnHand: true } }),
        tx.stockLocation.findFirst({ where: { id: locationId }, select: { name: true } }),
      ]);
      throw new StockRefused(
        `Not enough stock at ${location?.name ?? "this location"} — only ${row?.qtyOnHand ?? 0} of ${part.name} there (${part.qtyOnHand} in all locations). Transfer it first.`,
        "INSUFFICIENT_STOCK",
      );
    }
    const back = move.reversedReceiptCost;
    const remaining = part.qtyOnHand - need;
    if (back != null && back > 0 && remaining > 1e-9) {
      const unblended = (part.qtyOnHand * (part.unitCost ?? 0) - need * back) / remaining;
      if (Number.isFinite(unblended) && unblended > 0) {
        await tx.part.updateMany({ where: { id: partId, orgId }, data: { unitCost: unblended } });
      }
    }
  } else {
    const cost = move.receiptCost != null && move.receiptCost > 0 ? move.receiptCost : null;
    // Weighted average: (old quantity x old cost + received x its cost) / new quantity.
    const averaged = cost === null ? null : (part.qtyOnHand * (part.unitCost ?? 0) + change * cost) / (part.qtyOnHand + change);
    await tx.part.updateMany({
      where: { id: partId, orgId },
      data: { qtyOnHand: { increment: change }, ...(averaged !== null ? { unitCost: averaged } : {}) },
    });
    await tx.partLocationStock.upsert({
      where: { partId_locationId: { partId, locationId } },
      create: { orgId, partId, locationId, qtyOnHand: change, qtyReserved: 0 },
      update: { qtyOnHand: { increment: change } },
    });
  }

  const serials = part.trackSerials ? [...new Set((move.serials ?? []).map(cleanSerial).filter(Boolean))] : [];
  if (part.trackSerials) {
    const at = { orgId, partId, partName: part.name, locationId };
    try {
      if (change > 0) {
        await serialsIn(tx, at, { units: change, serials, grnId: move.source?.type === "GRN" ? move.source.id : null, userId: move.userId });
      } else {
        const here = await tx.partLocationStock.findFirst({ where: { orgId, partId, locationId }, select: { qtyOnHand: true } });
        await serialsOut(tx, at, {
          units: -change,
          left: here?.qtyOnHand ?? 0,
          serials,
          status: serialStatusFor(move),
          link: { ...move.serialLink, jobId: move.jobId ?? null },
        });
      }
    } catch (error) {
      if (error instanceof SerialRefused) throw new StockRefused(error.message, error.code);
      throw error;
    }
  }

  const kind: StockTransactionType = move.kind ?? (change > 0 ? "IN" : "OUT");
  await tx.partStockTransaction.create({
    data: {
      orgId,
      partId,
      locationId,
      type: kind,
      quantity: kind === "ADJUST" ? change : Math.abs(change),
      reason: move.reason ? move.reason.slice(0, 500) : null,
      // In: what it was bought at. Out: the average cost it left at, so a part
      // fitted on a repair is costed on the day it was fitted (finding 52).
      unitCost:
        change > 0
          ? move.receiptCost != null && move.receiptCost > 0 ? move.receiptCost : null
          : part.unitCost != null && part.unitCost > 0 ? part.unitCost : null,
      sourceType: move.source?.type ?? null,
      sourceId: move.source?.id ?? null,
      jobId: move.jobId ?? null,
      saleId: move.saleId ?? null,
      createdById: move.userId ?? null,
      serials,
    },
  });
  return { partName: part.name, locationId, before: part.qtyOnHand, after: part.qtyOnHand + change };
}

/**
 * Put a cost learned later on movements already written: a delivery's (`GRN`
 * ids), or one movement by its id. Quantities are never changed after the fact.
 */
export async function recostMovements(
  tx: TxClient,
  input: { orgId: string; partId: string; unitCost: number } & ({ grnIds: string[] } | { moveId: string }),
): Promise<void> {
  const { orgId, partId, unitCost } = input;
  await tx.partStockTransaction.updateMany({
    where: {
      orgId,
      partId,
      ...("moveId" in input ? { id: input.moveId } : { sourceType: "GRN" as const, sourceId: { in: input.grnIds }, type: "IN" as const }),
    },
    data: { unitCost },
  });
}

import { Prisma } from "@prisma/client";

import type { Db, TxClient } from "@/lib/prisma";

/**
 * Stock items the business no longer stocks: finding them, switching them
 * off, and deleting the few that were never used at all.
 *
 * Switching off keeps an item and its history; it only leaves the pickers.
 * Deleting is for an item made by mistake, and is refused for anything that
 * appears on any record, so no sale, job or count loses the line it points at.
 */

/** Quiet for this long, with nothing on hand, and an item counts as not stocked lately. */
export const STALE_DAYS = 90;

export function staleCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - STALE_DAYS * 86_400_000);
}

/**
 * SQL for "not stocked lately", on the "Part" table: switched on, none on
 * hand or kept for a job, older than the cutoff, and no stock movement since
 * (a sale, purchase, job use, count or adjustment all write one).
 */
export function staleSql(cutoff: Date): Prisma.Sql {
  return Prisma.sql`("isActive" = TRUE AND "qtyOnHand" = 0 AND "qtyReserved" = 0 AND "createdAt" < ${cutoff}
    AND NOT EXISTS (SELECT 1 FROM "PartStockTransaction" t WHERE t."partId" = "Part"."id" AND t."createdAt" >= ${cutoff}))`;
}

/** Every kind of record that can name a stock item, in words for the person. */
const USES = [
  ["stock movements", (db: Db | TxClient, partId: string) => db.partStockTransaction.count({ where: { partId } })],
  ["sales", (db: Db | TxClient, partId: string) => db.saleItem.count({ where: { partId } })],
  ["jobs", (db: Db | TxClient, partId: string) => db.partReservation.count({ where: { partId } })],
  ["quotations", (db: Db | TxClient, partId: string) => db.quotationItem.count({ where: { partId } })],
  ["purchase orders", (db: Db | TxClient, partId: string) => db.purchaseOrderItem.count({ where: { partId } })],
  ["purchase requests", (db: Db | TxClient, partId: string) => db.purchaseRequestItem.count({ where: { partId } })],
  ["goods received", (db: Db | TxClient, partId: string) => db.goodsReceivedItem.count({ where: { partId } })],
  ["credit notes", (db: Db | TxClient, partId: string) => db.creditNoteItem.count({ where: { partId } })],
  ["delivery notes", (db: Db | TxClient, partId: string) => db.deliveryNoteItem.count({ where: { partId } })],
  ["transfers", (db: Db | TxClient, partId: string) => db.stockTransferItem.count({ where: { partId } })],
  ["stock counts", (db: Db | TxClient, partId: string) => db.stockCountItem.count({ where: { partId } })],
] as const;

/** The kinds of record an item appears on; empty means it was never used. */
export async function partUses(db: Db | TxClient, partId: string): Promise<string[]> {
  const counts = await Promise.all(USES.map(([, count]) => count(db, partId)));
  return USES.filter((_, i) => counts[i] > 0).map(([name]) => name);
}

/** Why an item cannot be deleted, or null when it can. */
export async function whyNotDeletable(
  db: Db | TxClient,
  part: { id: string; qtyOnHand: number; qtyReserved: number },
): Promise<string | null> {
  if (part.qtyOnHand !== 0 || part.qtyReserved !== 0) return "it still has stock";
  // Location stock goes with the item, so none may be left at any location.
  const atLocations = await db.partLocationStock.count({ where: { partId: part.id, NOT: { qtyOnHand: 0 } } });
  if (atLocations > 0) return "a location still holds some";
  const uses = await partUses(db, part.id);
  return uses.length ? `it is on ${uses.join(", ")}` : null;
}

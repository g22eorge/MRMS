import { prisma, type Db, type TxClient } from "@/lib/prisma";

/**
 * What a stock count is measured against, and what approving one does
 * (issue #17, ADR-008).
 *
 * A part's total is the sum of its location stock. Stock that is on the total
 * and on no location row is at the organisation's default location, and so is
 * a shortfall: sales and manual adjustments do not name a location yet (#18),
 * so they happened there. A count is therefore measured against the location
 * row plus, at the default location, that unlocated remainder, and approving
 * it corrects the location row and the total by the same real difference.
 */

/** Thrown inside the approval transaction; shown to the user, not as a crash. */
export class StockCountRefused extends Error {}

type Reader = Db | TxClient;

/**
 * The organisation's default location: its oldest active one, until #18 stores
 * the choice.
 */
export async function defaultStockLocationId(db: Reader, orgId: string): Promise<string | null> {
  const location = await db.stockLocation.findFirst({
    where: { orgId, isActive: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  return location?.id ?? null;
}

type PartStock = { total: number; here: number; unlocated: number };

async function stockAt(db: Reader, orgId: string, locationId: string, partIds: string[]): Promise<Map<string, PartStock>> {
  const [parts, rows, defaultId] = await Promise.all([
    db.part.findMany({ where: { orgId, id: { in: partIds } }, select: { id: true, qtyOnHand: true } }),
    db.partLocationStock.findMany({ where: { orgId, partId: { in: partIds } }, select: { partId: true, locationId: true, qtyOnHand: true } }),
    defaultStockLocationId(db, orgId),
  ]);
  const isDefault = defaultId === locationId;
  const result = new Map<string, PartStock>();
  for (const part of parts) {
    const mine = rows.filter((row) => row.partId === part.id);
    const located = mine.reduce((sum, row) => sum + row.qtyOnHand, 0);
    const here = mine.find((row) => row.locationId === locationId)?.qtyOnHand ?? 0;
    result.set(part.id, { total: part.qtyOnHand, here, unlocated: isDefault ? part.qtyOnHand - located : 0 });
  }
  return result;
}

/** The quantity the system expects on the shelf at a location, per part. */
export async function systemQuantitiesAt(db: Reader, orgId: string, locationId: string, partIds: string[]): Promise<Map<string, number>> {
  const stock = await stockAt(db, orgId, locationId, partIds);
  return new Map([...stock].map(([partId, s]) => [partId, s.here + s.unlocated]));
}

/**
 * Approve a submitted count: apply each line's variance to the location and
 * the total, and close the count. Returns null when the count is not there to
 * approve (wrong organisation, or already processed).
 */
export async function approveStockCount(input: {
  orgId: string;
  countId: string;
  userId: string;
}): Promise<{ countNumber: string; variances: number } | null> {
  const { orgId, countId, userId } = input;
  return prisma.$transaction(async (tx) => {
    const count = await tx.stockCount.findFirst({
      where: { id: countId, orgId, status: "SUBMITTED" },
      include: { items: true },
    });
    if (!count) return null;

    const stock = await stockAt(tx, orgId, count.locationId, count.items.map((item) => item.partId));
    for (const item of count.items) {
      const now = stock.get(item.partId);
      if (!now) continue;
      // The location row also takes in the unlocated remainder, so afterwards
      // the part's locations add up to its total.
      const locationChange = item.varianceQty + now.unlocated;
      if (item.varianceQty === 0 && locationChange === 0) continue;
      if (now.total + item.varianceQty < 0 || now.here + locationChange < 0) {
        throw new StockCountRefused("Approving this count would create negative stock. Recount or adjust first.");
      }
      if (!Number.isInteger(locationChange)) {
        throw new StockCountRefused("This item is stocked in part units, which a location count cannot record yet.");
      }

      if (locationChange !== 0) {
        await tx.partLocationStock.upsert({
          where: { partId_locationId: { partId: item.partId, locationId: count.locationId } },
          create: { orgId, partId: item.partId, locationId: count.locationId, qtyOnHand: locationChange, qtyReserved: 0 },
          update: { qtyOnHand: { increment: locationChange } },
        });
      }
      if (item.varianceQty !== 0) {
        await tx.partStockTransaction.create({
          data: {
            partId: item.partId,
            orgId,
            locationId: count.locationId,
            sourceType: "STOCK_COUNT",
            sourceId: count.id,
            type: "ADJUST",
            quantity: item.varianceQty,
            reason: `STOCK_COUNT ${count.countNumber}: system=${item.systemQty} counted=${item.countedQty}`,
            createdById: userId,
          },
        });
        await tx.part.updateMany({ where: { id: item.partId, orgId }, data: { qtyOnHand: { increment: item.varianceQty } } });
      }
    }

    // Guarded close: a concurrent approval that committed first flips the
    // status, so this one must not apply the same variances twice.
    const closed = await tx.stockCount.updateMany({
      where: { id: count.id, status: "SUBMITTED" },
      data: { status: "APPROVED", approvedAt: new Date(), approvedById: userId },
    });
    if (!closed.count) throw new StockCountRefused("Stock count was already processed.");
    return { countNumber: count.countNumber, variances: count.items.filter((item) => item.varianceQty !== 0).length };
  });
}

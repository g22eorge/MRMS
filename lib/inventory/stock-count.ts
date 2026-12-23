import { prisma, type Db, type TxClient } from "@/lib/prisma";
import { moveStock, StockRefused } from "@/lib/inventory/stock";

/**
 * What a stock count is measured against, and what approving one does
 * (issue #17, ADR-008). A count is taken at a location and measured against
 * that location's stock; approving it corrects the location and the part's
 * total by the same difference, through the stock module.
 */

/** Thrown inside the approval transaction; shown to the user, not as a crash. */
export class StockCountRefused extends Error {}

type Reader = Db | TxClient;

/** The quantity the system expects on the shelf at a location, per part. */
export async function systemQuantitiesAt(db: Reader, orgId: string, locationId: string, partIds: string[]): Promise<Map<string, number>> {
  const rows = await db.partLocationStock.findMany({
    where: { orgId, locationId, partId: { in: partIds } },
    select: { partId: true, qtyOnHand: true },
  });
  const here = new Map(rows.map((row) => [row.partId, row.qtyOnHand]));
  return new Map(partIds.map((partId) => [partId, here.get(partId) ?? 0]));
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
  /** The approver's branch condition (ADR-012): a count of another branch is not there. */
  branch?: { branchId?: string };
}): Promise<{ countNumber: string; variances: number } | null> {
  const { orgId, countId, userId } = input;
  return prisma.$transaction(async (tx) => {
    const count = await tx.stockCount.findFirst({
      where: { id: countId, orgId, ...(input.branch ?? {}), status: "SUBMITTED" },
      include: { items: true },
    });
    if (!count) return null;

    for (const item of count.items) {
      if (item.varianceQty === 0) continue;
      await moveStock(tx, {
        orgId,
        partId: item.partId,
        change: item.varianceQty,
        kind: "ADJUST",
        locationId: count.locationId,
        source: { type: "STOCK_COUNT", id: count.id },
        reason: `STOCK_COUNT ${count.countNumber}: system=${item.systemQty} counted=${item.countedQty}`,
        userId,
      }).catch(async (err) => {
        if (err instanceof StockRefused && err.code === "INSUFFICIENT_STOCK") {
          throw new StockCountRefused("Approving this count would create negative stock. Recount or adjust first.");
        }
        // The missing unit has a serial number, and a count does not say which it was.
        if (err instanceof StockRefused && err.code === "SERIALS_NEEDED") {
          const part = await tx.part.findFirst({ where: { id: item.partId, orgId }, select: { name: true } });
          throw new StockCountRefused(`${part?.name ?? "An item"} keeps serial numbers. Write off the missing ones on its page, then count it again.`);
        }
        throw err;
      });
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

import { prisma } from "@/lib/prisma";
import { serialsComingBack } from "@/lib/inventory/serials";
import { moveStock } from "@/lib/inventory/stock";

/**
 * Bring a dispatched stock transfer back to where it left from: the goods
 * never arrived, or were sent in error. Stock in transit is off the part's
 * total (ADR-008), so without this the only way out of DISPATCHED was to
 * receive it at the destination and transfer it back.
 *
 * The dispatched quantities return to the source location and the transfer is
 * closed as CANCELLED. Returns the transfer number, or null when the transfer
 * is not this organisation's or is not in transit (already received, returned
 * or never dispatched).
 */
export async function returnDispatchedTransfer(input: {
  orgId: string;
  transferId: string;
  userId: string;
  /** The person's branch condition (ADR-012): a transfer of another branch is not there. */
  branch?: { branchId?: string };
}): Promise<string | null> {
  const { orgId, transferId, userId } = input;
  return prisma.$transaction(async (tx) => {
    // The claim comes first: of two clicks, or a return racing a receipt, only
    // one finds the transfer still in transit and goes on to move stock.
    const claimed = await tx.stockTransfer.updateMany({
      where: { id: transferId, orgId, ...(input.branch ?? {}), status: "DISPATCHED" },
      data: { status: "CANCELLED", cancelledAt: new Date() },
    });
    if (!claimed.count) return null;
    const transfer = await tx.stockTransfer.findFirstOrThrow({
      where: { id: transferId, orgId },
      select: { id: true, transferNumber: true, fromLocationId: true, items: { select: { partId: true, quantity: true, qtyDispatched: true } } },
    });
    for (const item of transfer.items) {
      const quantity = item.qtyDispatched || item.quantity;
      if (!(quantity > 0)) continue;
      await moveStock(tx, {
        orgId,
        partId: item.partId,
        change: quantity,
        locationId: transfer.fromLocationId,
        source: { type: "TRANSFER", id: transfer.id },
        reason: `Stock transfer ${transfer.transferNumber} returned to source`,
        userId,
        serials: await serialsComingBack(tx, { orgId, partId: item.partId, units: quantity, from: { transferId: transfer.id } }),
      });
    }
    return transfer.transferNumber;
  });
}

import { prisma } from "@/lib/prisma";
import { createSupplierBillAction } from "../supplier-bills/actions";

/**
 * Bill an order for exactly what was received on it. The goods are already
 * saved, so a bill that cannot be made is reported, never thrown.
 */
export async function billWholeOrder(poId: string, orgId: string): Promise<{ error?: string }> {
  try {
    const po = await prisma.purchaseOrder.findFirstOrThrow({
      where: { id: poId, orgId },
      select: {
        supplierId: true, currency: true, orderedAt: true,
        items: { where: { qtyReceived: { gt: 0 } }, select: { description: true, qtyReceived: true, unitCost: true } },
        goodsReceivedNotes: { where: { status: "POSTED" }, orderBy: { receivedAt: "asc" }, select: { id: true, receivedAt: true } },
      },
    });
    const bill = new FormData();
    bill.set("supplierId", po.supplierId);
    bill.set("poId", poId);
    // Several deliveries on one order are billed against the order itself.
    if (po.goodsReceivedNotes.length === 1) bill.set("grnId", po.goodsReceivedNotes[0].id);
    bill.set("currency", po.currency);
    const boughtOn = po.orderedAt ?? po.goodsReceivedNotes[0]?.receivedAt;
    if (boughtOn) bill.set("issuedAt", boughtOn.toISOString());
    bill.set("items", JSON.stringify(po.items.map((item) => ({ description: item.description, quantity: item.qtyReceived, unitCost: item.unitCost }))));
    const made = await createSupplierBillAction(bill);
    if (made.error) console.error("[purchase] bill not created", { poId, error: made.error });
    return made;
  } catch (error) {
    console.error("[purchase] bill not created", { poId, error });
    return { error: "failed" };
  }
}

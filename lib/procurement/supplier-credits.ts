import { moveStock, StockRefused } from "@/lib/inventory/stock";
import { postSupplierRefund } from "@/lib/accounting/post";
import { bookSupplierCredit, loadStockBooks, onAccount } from "@/lib/accounting/stock-books";
import { rowToBase } from "@/lib/currency";
import { parsePaymentMethod } from "@/lib/constants/payment-methods";
import { settleBillByCredit } from "@/lib/commercial/supplier-payments";
import { OWED_BILL_STATUSES } from "@/lib/procurement/bill-status";
import type { TxClient } from "@/lib/prisma";

/**
 * Supplier credit notes. A credit settles what is owed on that supplier's
 * bills in the same currency, exactly as a payment does but with no money
 * moving: it adds to the bill's paidAmount (what is settled) and to its
 * creditedAmount (the part settled by credit). What is not used stays with the
 * supplier until a later bill, or comes back as a refund, which is cash and so
 * goes to the ledger. Goods sent back leave stock where they arrived.
 */

export class SupplierCreditRefused extends Error {}

export type CreditLine = {
  description: string;
  quantity: number;
  unitCost: number;
  /** The received line these goods came in on, when they are going back. */
  grnItemId?: string | null;
  /** Which units go back, for an item that keeps serial numbers. */
  serials?: string[];
};

export const creditLeft = (credit: { totalAmount: number; usedAmount: number }) =>
  Math.max(0, Math.round((credit.totalAmount - credit.usedAmount) * 100) / 100);

/**
 * How many of each received line can still go back: received, less what
 * earlier credit notes already sent back.
 */
export async function returnableByGrnItem(tx: TxClient, orgId: string, grnId: string): Promise<Map<string, number>> {
  const [received, returned] = await Promise.all([
    tx.goodsReceivedItem.findMany({ where: { grnId, grn: { orgId } }, select: { id: true, quantity: true } }),
    tx.supplierCreditItem.groupBy({
      by: ["grnItemId"],
      where: { credit: { orgId }, grnItemId: { not: null } },
      _sum: { quantity: true },
    }),
  ]);
  const back = new Map(returned.map((row) => [row.grnItemId as string, row._sum.quantity ?? 0]));
  return new Map(received.map((row) => [row.id, Math.max(0, row.quantity - (back.get(row.id) ?? 0))]));
}

/**
 * Issue a credit note, take returned goods out of stock, and use it on the
 * bill it was raised against as far as that bill is still owed.
 */
export async function issueSupplierCredit(
  tx: TxClient,
  input: {
    orgId: string;
    userId: string;
    branchId: string;
    creditNumber: string;
    supplierId: string;
    billId: string | null;
    supplierRef: string | null;
    currency: string;
    exchangeRateToBase: number | null;
    taxAmount: number;
    reason: string | null;
    issuedAt: Date;
    lines: CreditLine[];
  },
): Promise<{ id: string; usedOnBill: number }> {
  const { orgId, userId, billId } = input;
  const bill = billId
    ? await tx.supplierBill.findFirst({
        where: { id: billId, orgId, supplierId: input.supplierId },
        select: { id: true, grnId: true, status: true, currency: true, totalAmount: true, paidAmount: true, grn: { select: { locationId: true, grnNumber: true } } },
      })
    : null;
  if (billId && !bill) throw new SupplierCreditRefused("Bill not found for this supplier.");
  if (bill && (bill.status === "DRAFT" || bill.status === "CANCELLED")) {
    throw new SupplierCreditRefused("A credit note is raised on a posted bill.");
  }

  // Goods going back: only lines received on this bill's delivery, and no more than came in.
  const goingBack = input.lines.filter((line) => line.grnItemId);
  const grnItems = new Map<string, { partId: string | null; unitCost: number; factor: number }>();
  if (goingBack.length) {
    if (!bill?.grnId || !bill.grn) throw new SupplierCreditRefused("Goods can go back only on a bill for goods received.");
    const returnable = await returnableByGrnItem(tx, orgId, bill.grnId);
    const items = await tx.goodsReceivedItem.findMany({
      where: { grnId: bill.grnId, id: { in: goingBack.map((line) => line.grnItemId as string) } },
      select: { id: true, partId: true, unitCost: true, part: { select: { purchaseUomFactor: true } } },
    });
    for (const item of items) grnItems.set(item.id, { partId: item.partId, unitCost: item.unitCost, factor: item.part?.purchaseUomFactor ?? 1 });
    const asked = new Map<string, number>();
    for (const line of goingBack) asked.set(line.grnItemId as string, (asked.get(line.grnItemId as string) ?? 0) + line.quantity);
    for (const [grnItemId, quantity] of asked) {
      if (!grnItems.has(grnItemId)) throw new SupplierCreditRefused("A returned line is not on this bill's delivery.");
      if (quantity > (returnable.get(grnItemId) ?? 0)) {
        throw new SupplierCreditRefused("More is going back than was received, or than is left after earlier returns.");
      }
    }
  }

  const subtotal = input.lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);
  const totalAmount = subtotal + input.taxAmount;
  if (!(totalAmount > 0)) throw new SupplierCreditRefused("A credit note needs an amount.");

  const credit = await tx.supplierCredit.create({
    data: {
      orgId,
      branchId: input.branchId,
      creditNumber: input.creditNumber,
      supplierRef: input.supplierRef,
      supplierId: input.supplierId,
      billId,
      currency: input.currency,
      exchangeRateToBase: input.exchangeRateToBase,
      subtotal,
      taxAmount: input.taxAmount,
      totalAmount,
      reason: input.reason,
      issuedAt: input.issuedAt,
      createdById: userId,
      items: {
        create: input.lines.map((line) => {
          const source = line.grnItemId ? grnItems.get(line.grnItemId) : undefined;
          return {
            description: line.description,
            quantity: line.quantity,
            unitCost: line.unitCost,
            lineTotal: line.quantity * line.unitCost,
            grnItemId: line.grnItemId ?? null,
            partId: source?.partId ?? null,
          };
        }),
      },
    },
    select: { id: true },
  });

  for (const line of goingBack) {
    const source = grnItems.get(line.grnItemId as string);
    if (!source?.partId) continue;
    await moveStock(tx, {
      orgId,
      partId: source.partId,
      change: -(line.quantity * source.factor),
      locationId: bill!.grn!.locationId,
      source: { type: "SUPPLIER_RETURN", id: credit.id },
      reason: `Returned to supplier on ${input.creditNumber}`,
      userId,
      serials: line.serials,
      // The cost they came in at leaves the average cost with them.
      reversedReceiptCost: source.factor > 0 ? source.unitCost / source.factor : null,
    }).catch((err) => {
      if (err instanceof StockRefused && err.code === "INSUFFICIENT_STOCK") {
        throw new SupplierCreditRefused("Some of these goods are no longer in stock where they were received.");
      }
      if (err instanceof StockRefused) throw new SupplierCreditRefused(err.message);
      throw err;
    });
  }

  // Stock books (ADR-014): less owed, less stock for goods sent back, less VAT.
  await bookSupplierCredit(tx, { orgId, userId, creditId: credit.id });

  let usedOnBill = 0;
  if (bill && OWED_BILL_STATUSES.includes(bill.status) && bill.currency === input.currency) {
    const owed = bill.totalAmount - bill.paidAmount;
    const amount = Math.min(owed, totalAmount);
    if (amount > 0) {
      await applySupplierCredit(tx, { orgId, userId, creditId: credit.id, billId: bill.id, amount });
      usedOnBill = amount;
    }
  }
  return { id: credit.id, usedOnBill };
}

/** Use what is left of a credit on a bill of the same supplier and currency. */
export async function applySupplierCredit(
  tx: TxClient,
  input: { orgId: string; userId: string; creditId: string; billId: string; amount: number },
): Promise<void> {
  const { orgId, creditId, billId, amount } = input;
  if (!(amount > 0)) throw new SupplierCreditRefused("Enter an amount greater than zero.");
  // Lock both before reading what is left on either: two uses at the same
  // moment must not spend the same credit twice or settle a bill past its total.
  await tx.$queryRaw`SELECT id FROM "SupplierCredit" WHERE id = ${creditId} AND "orgId" = ${orgId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "SupplierBill" WHERE id = ${billId} AND "orgId" = ${orgId} FOR UPDATE`;
  const credit = await tx.supplierCredit.findFirst({
    where: { id: creditId, orgId },
    select: { supplierId: true, currency: true, totalAmount: true, usedAmount: true },
  });
  const bill = await tx.supplierBill.findFirst({
    where: { id: billId, orgId, status: { in: OWED_BILL_STATUSES } },
    select: { supplierId: true, currency: true, totalAmount: true, paidAmount: true },
  });
  if (!credit || !bill) throw new SupplierCreditRefused("That bill is not open, or the credit note is not there.");
  if (credit.supplierId !== bill.supplierId) throw new SupplierCreditRefused("A credit note is used on its own supplier's bills.");
  if (credit.currency !== bill.currency) throw new SupplierCreditRefused("The credit note and the bill are in different currencies.");
  if (amount > creditLeft(credit) + 0.005) throw new SupplierCreditRefused("That is more than is left on the credit note.");
  if (amount > bill.totalAmount - bill.paidAmount + 0.005) throw new SupplierCreditRefused("That is more than is owed on the bill.");

  await tx.supplierCreditUse.create({ data: { orgId, creditId, billId, amount, createdById: input.userId } });
  await tx.supplierCredit.update({ where: { id: creditId, orgId }, data: { usedAmount: { increment: amount } } });
  await settleBillByCredit(tx, { orgId, billId, amount });
}

/** Money the supplier paid back on a credit note. Cash, so it goes to the ledger. */
export async function recordSupplierRefund(
  tx: TxClient,
  input: {
    orgId: string; userId: string; creditId: string; amount: number; baseCurrency: string;
    method: string; reference: string | null; receivedAt?: Date;
  },
): Promise<{ id: string }> {
  const { orgId, creditId, amount } = input;
  if (!(amount > 0)) throw new SupplierCreditRefused("Enter an amount greater than zero.");
  await tx.$queryRaw`SELECT id FROM "SupplierCredit" WHERE id = ${creditId} AND "orgId" = ${orgId} FOR UPDATE`;
  const credit = await tx.supplierCredit.findFirst({
    where: { id: creditId, orgId },
    select: { creditNumber: true, currency: true, exchangeRateToBase: true, totalAmount: true, usedAmount: true },
  });
  if (!credit) throw new SupplierCreditRefused("The credit note is not there.");
  if (amount > creditLeft(credit) + 0.005) throw new SupplierCreditRefused("That is more than is left on the credit note.");

  const method = parsePaymentMethod(input.method, "OTHER");
  const use = await tx.supplierCreditUse.create({
    data: { orgId, creditId, amount, method, reference: input.reference, ...(input.receivedAt ? { usedAt: input.receivedAt } : {}), createdById: input.userId },
    select: { id: true, usedAt: true },
  });
  await tx.supplierCredit.update({ where: { id: creditId, orgId }, data: { usedAmount: { increment: amount } } });
  const books = await loadStockBooks(tx, orgId);
  await postSupplierRefund(tx, {
    onAccount: onAccount(books, use.usedAt),
    orgId,
    userId: input.userId,
    amount: rowToBase({ amount, currency: credit.currency, exchangeRateToBase: credit.exchangeRateToBase }, input.baseCurrency),
    method,
    date: use.usedAt,
    reference: `supplier-refund:${use.id}`,
    description: `Refund on supplier credit ${credit.creditNumber}`,
  });
  return { id: use.id };
}

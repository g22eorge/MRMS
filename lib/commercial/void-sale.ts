/**
 * Voiding a till sale (owner 2026-12-08, review finding 39).
 *
 * One step for a manager: everything not yet returned goes back into stock on
 * a credit note, the money taken is paid back on the method it came in on,
 * and the sale is marked Void. It goes through the same credit note and refund
 * records as a return, so the stock, the books and the documents agree with
 * any other return; nothing is deleted.
 *
 * Profit: the sale's cost of goods and the return's cost fall in the same
 * month when the sale had not been fully paid before (so they cancel), and a
 * paid sale keeps its cost in the month it was paid while the return comes
 * off in the month it was voided, as refunds do with revenue.
 */
import type { PaymentMethod } from "@prisma/client";

import { creditNoteRefusalMessage, issueCreditNote } from "@/lib/commercial/credit-notes";
import { settlementBase } from "@/lib/commercial/payment-sync";
import { issueRefund, refundLimitMessage } from "@/lib/commercial/refunds";
import { formatMoney, roundMoney } from "@/lib/currency";
import type { TxClient } from "@/lib/prisma";

export type VoidSaleResult =
  | {
      status: "VOIDED";
      saleNumber: string;
      creditNoteNumber: string | null;
      refunds: { method: PaymentMethod; amount: number }[];
      currency: string;
    }
  | { status: "REFUSED"; message: string };

const refuse = (message: string): VoidSaleResult => ({ status: "REFUSED", message });

export async function voidSale(
  tx: TxClient,
  input: { orgId: string; userId: string; baseCurrency: string; saleId: string; reason: string | null },
): Promise<VoidSaleResult> {
  const { orgId, userId, baseCurrency, saleId } = input;
  await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${saleId} AND "orgId" = ${orgId} FOR UPDATE`;
  const sale = await tx.sale.findFirst({
    where: { id: saleId, orgId },
    select: {
      id: true, saleNumber: true, status: true, invoicedAt: true, costOfGoodsAt: true, currency: true, exchangeRateToBase: true,
      items: { select: { id: true, partId: true, description: true, quantity: true } },
    },
  });
  if (!sale) return refuse("That sale could not be found.");
  if (sale.status === "VOID") return refuse(`${sale.saleNumber} is already void.`);
  if (sale.invoicedAt) {
    return refuse(`${sale.saleNumber} was turned into an invoice, so it is voided from the invoice, not the till.`);
  }

  // What is still out: each line less what earlier credit notes brought back,
  // matched per product as the credit note itself does.
  const keyOf = (item: { partId: string | null; description: string }) => item.partId ?? `text:${item.description}`;
  const earlier = await tx.creditNoteItem.findMany({
    where: { creditNote: { orgId, saleId } },
    select: { partId: true, description: true, quantity: true },
  });
  const returned = new Map<string, number>();
  for (const item of earlier) returned.set(keyOf(item), (returned.get(keyOf(item)) ?? 0) + item.quantity);
  const returns: { lineId: string; quantity: number }[] = [];
  for (const line of sale.items) {
    const already = returned.get(keyOf(line)) ?? 0;
    const used = Math.min(already, line.quantity);
    returned.set(keyOf(line), already - used);
    const quantity = line.quantity - used;
    if (quantity > 1e-9) returns.push({ lineId: line.id, quantity });
  }

  let creditNoteNumber: string | null = null;
  let creditNoteId: string | null = null;
  if (returns.length > 0) {
    const settled = sale.status === "PAID" || sale.status === "PARTIALLY_RETURNED";
    const credit = await issueCreditNote(tx, {
      orgId, userId, baseCurrency,
      source: { kind: "sale", id: saleId },
      reason: input.reason ? `Sale voided: ${input.reason}` : "Sale voided",
      returns,
      receivedBack: true,
      // An unpaid or part-paid sale is cancelled, not refunded in full.
      writeOff: !settled,
    });
    if (credit.status === "DUPLICATE") return refuse(`${sale.saleNumber} is being voided already.`);
    if (credit.status !== "ISSUED") return refuse(creditNoteRefusalMessage(credit, formatMoney));
    creditNoteNumber = credit.creditNoteNumber;
    creditNoteId = credit.creditNoteId;
  }

  // The money still held, per method it came in on.
  const [payments, refundRows] = await Promise.all([
    tx.payment.findMany({ where: { orgId, saleId }, select: { amount: true, currency: true, exchangeRateToBase: true, kind: true, method: true } }),
    tx.refund.findMany({ where: { orgId, saleId }, select: { amount: true, currency: true, exchangeRateToBase: true, method: true } }),
  ]);
  const held = new Map<PaymentMethod, number>();
  const add = (method: PaymentMethod, amount: number) => held.set(method, (held.get(method) ?? 0) + amount);
  // A write-off (Adjustment) brought no money in, so none goes back (finding 93).
  for (const p of payments) {
    if (p.kind === "ADJUSTMENT") continue;
    add(p.method, (p.kind === "REFUND" ? -1 : 1) * settlementBase(p, sale, baseCurrency));
  }
  for (const r of refundRows) add(r.method, -settlementBase(r, sale, baseCurrency));

  const refunds: { method: PaymentMethod; amount: number }[] = [];
  for (const [method, amount] of held) {
    const owed = roundMoney(amount, baseCurrency);
    if (owed <= 0.005) continue;
    const refund = await issueRefund(tx, {
      orgId, userId, baseCurrency,
      source: creditNoteId ? { type: "creditNote", id: creditNoteId } : { type: "sale", id: saleId },
      amount: owed,
      currency: baseCurrency,
      method,
      note: `Sale ${sale.saleNumber} voided`,
      description: `Refund on voided sale ${sale.saleNumber}`,
      capToRefundable: true,
    });
    if (refund.status === "OVER_LIMIT") return refuse(refundLimitMessage(refund));
    if (refund.status === "ISSUED") refunds.push({ method, amount: refund.amount });
    else if (refund.status !== "DUPLICATE") return refuse(`The money on ${sale.saleNumber} could not be paid back.`);
  }

  // A sale that was never fully paid had no cost counted; the credit note just
  // settled it, so its cost and the return's both count now and cancel.
  const after = await tx.sale.findFirst({ where: { id: saleId, orgId }, select: { costOfGoodsAt: true } });
  const now = new Date();
  await tx.sale.update({
    where: { id: saleId },
    data: {
      status: "VOID",
      ...(!sale.costOfGoodsAt && after?.costOfGoodsAt ? { costOfGoodsAt: now } : {}),
    },
  });

  return { status: "VOIDED", saleNumber: sale.saleNumber, creditNoteNumber, refunds, currency: baseCurrency };
}

/**
 * A void sale is closed: the void already paid back what was held, so its
 * payments and refunds are not edited or deleted after it (finding 94).
 */
export async function saleIsVoid(db: Pick<TxClient, "sale">, orgId: string, saleId: string | null | undefined): Promise<boolean> {
  if (!saleId) return false;
  const sale = await db.sale.findFirst({ where: { id: saleId, orgId }, select: { status: true } });
  return sale?.status === "VOID";
}

export const VOID_SALE_MONEY_LOCKED = "That sale was voided, so its payments and refunds stay as they are.";

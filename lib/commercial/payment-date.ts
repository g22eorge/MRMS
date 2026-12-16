import { amendPosting } from "@/lib/accounting/post";
import { syncInvoicePaymentState, syncSalePaymentState } from "@/lib/commercial/payment-sync";
import { toBaseAmount } from "@/lib/currency";
import { eatDateKey } from "@/lib/date-eat";
import type { TxClient } from "@/lib/prisma";

/**
 * The day money was taken, from a date box ("YYYY-MM-DD").
 *
 * Today keeps the time it is now. An earlier day is taken at midday East
 * Africa Time, so it sits inside that day whatever the reader's time zone.
 * Empty means now. A day after today is refused: money cannot have been taken
 * tomorrow.
 */
export function paidOnFromInput(raw: string | null | undefined, now: Date = new Date()): { ok: true; at: Date } | { ok: false; error: string } {
  const key = String(raw ?? "").trim();
  if (!key) return { ok: true, at: now };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return { ok: false, error: "Enter the date the money was paid." };
  const today = eatDateKey(now);
  if (key > today) return { ok: false, error: "The date paid cannot be after today." };
  if (key === today) return { ok: true, at: now };
  const at = new Date(`${key}T12:00:00.000+03:00`);
  if (Number.isNaN(at.getTime())) return { ok: false, error: "Enter the date the money was paid." };
  return { ok: true, at };
}

/**
 * Move a recorded payment to the day it was really taken (owner 2026-12-16:
 * the books follow the date). Its receipt, its book entry, and the paid date
 * of the invoice or sale it settles all move with it, and so does the month
 * the document's cost of goods counts in: this corrects when the sale
 * happened, unlike a later refund, which never moves it (finding 21).
 *
 * Returns false when there is no such payment, or it is already on that day.
 */
export async function redatePayment(
  tx: TxClient,
  input: { orgId: string; userId: string; paymentId: string; receivedAt: Date; baseCurrency: string },
): Promise<boolean> {
  const { orgId, paymentId, receivedAt } = input;
  const payment = await tx.payment.findFirst({
    where: { id: paymentId, orgId },
    select: { receivedAt: true, amount: true, method: true, kind: true, currency: true, exchangeRateToBase: true, invoiceId: true, saleId: true },
  });
  if (!payment) return false;
  if (eatDateKey(payment.receivedAt) === eatDateKey(receivedAt)) return false;

  await tx.payment.updateMany({ where: { id: paymentId, orgId }, data: { receivedAt } });
  await tx.receipt.updateMany({ where: { orgId, paymentId }, data: { issuedAt: receivedAt } });
  await amendPosting(tx, {
    orgId,
    userId: input.userId,
    reference: `pay:${paymentId}`,
    kind: payment.kind === "REFUND" ? "REFUND" : "RECEIPT",
    amount: toBaseAmount({ amount: payment.amount, currency: payment.currency, baseCurrency: input.baseCurrency, exchangeRateToBase: payment.exchangeRateToBase }),
    method: payment.method,
    description: `Payment date corrected (${eatDateKey(payment.receivedAt)} to ${eatDateKey(receivedAt)})`,
    newDate: receivedAt,
  });

  if (payment.invoiceId) {
    await syncInvoicePaymentState(tx, { orgId, invoiceId: payment.invoiceId, baseCurrency: input.baseCurrency, actorUserId: input.userId });
    const invoice = await tx.invoice.findFirst({ where: { id: payment.invoiceId, orgId }, select: { status: true, paidAt: true, costOfGoodsAt: true } });
    if (invoice?.status === "PAID" && invoice.paidAt && invoice.costOfGoodsAt && invoice.costOfGoodsAt.getTime() !== invoice.paidAt.getTime()) {
      await tx.invoice.updateMany({ where: { id: payment.invoiceId, orgId }, data: { costOfGoodsAt: invoice.paidAt } });
    }
  }
  if (payment.saleId) {
    await syncSalePaymentState(tx, { orgId, saleId: payment.saleId });
    const sale = await tx.sale.findFirst({ where: { id: payment.saleId, orgId }, select: { status: true, paidAt: true, costOfGoodsAt: true } });
    if (sale?.status === "PAID" && sale.paidAt && sale.costOfGoodsAt && sale.costOfGoodsAt.getTime() !== sale.paidAt.getTime()) {
      await tx.sale.updateMany({ where: { id: payment.saleId, orgId }, data: { costOfGoodsAt: sale.paidAt } });
    }
  }
  return true;
}

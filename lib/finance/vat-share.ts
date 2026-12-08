/**
 * The VAT inside money received (owner 2026-12-08, finding 99).
 *
 * Revenue and profit are net of VAT: the VAT in a payment is owed to the tax
 * office, not earned. A payment carries the same share of VAT as the document
 * it pays (a sale's VAT over its total, an invoice's line taxes over its
 * total), and a refund gives back the same share of the document it refunds.
 * The ledger posts that share to VAT owed (2100) rather than to sales.
 */
import { rowToBase } from "@/lib/currency";
import type { DateRange } from "@/lib/finance/reconciliation";
import { CASH_IN_PAYMENT, OUTGOING_PAYMENT } from "@/lib/finance/payment-kinds";
import { prisma, type TxClient } from "@/lib/prisma";

type SaleDoc = { totalAmount: number; vatAmount: number } | null;
type InvoiceDoc = { totalAmount: number; lines: { taxAmount: number }[] } | null;

/** The share of a document's total that is VAT, 0 to 1. */
export function vatFraction(doc: { sale?: SaleDoc; invoice?: InvoiceDoc }): number {
  if (doc.invoice) {
    const tax = doc.invoice.lines.reduce((s, l) => s + l.taxAmount, 0);
    return doc.invoice.totalAmount > 0 ? Math.min(Math.max(tax / doc.invoice.totalAmount, 0), 1) : 0;
  }
  if (doc.sale) {
    return doc.sale.totalAmount > 0 ? Math.min(Math.max(doc.sale.vatAmount / doc.sale.totalAmount, 0), 1) : 0;
  }
  return 0;
}

const DOCS = {
  sale: { select: { totalAmount: true, vatAmount: true } },
  invoice: { select: { totalAmount: true, lines: { select: { taxAmount: true } } } },
} as const;

/**
 * The VAT share of a ledger event, from its reference: `pay:<paymentId>`
 * (and its amendments) or `refund:<refundId>`. 0 when it pays nothing taxed.
 */
export async function vatFractionForReference(tx: TxClient, orgId: string, reference: string | undefined): Promise<number> {
  if (!reference) return 0;
  const [kind, id] = reference.split(":");
  if (!id) return 0;
  if (kind === "pay") {
    const p = await tx.payment.findFirst({ where: { id, orgId }, select: DOCS });
    return p ? vatFraction(p) : 0;
  }
  if (kind === "refund") {
    const r = await tx.refund.findFirst({ where: { id, orgId }, select: DOCS });
    return r ? vatFraction(r) : 0;
  }
  return 0;
}

function dateWhere(range: DateRange) {
  return range.end ? { gte: range.start, lte: range.end } : { gte: range.start };
}

/**
 * VAT in the period's money received, in base currency: VAT in payments
 * received less VAT given back in refunds.
 */
export async function loadVatInMoneyReceived(
  orgId: string,
  baseCurrency: string,
  range: DateRange,
  branchId?: string | null,
): Promise<number> {
  const branch = branchId ? { branchId } : {};
  const when = dateWhere(range);
  const money = { amount: true, currency: true, exchangeRateToBase: true } as const;
  const [payments, refundPayments, refunds] = await Promise.all([
    prisma.payment.findMany({ where: { orgId, ...branch, ...CASH_IN_PAYMENT, receivedAt: when }, select: { ...money, ...DOCS } }),
    prisma.payment.findMany({ where: { orgId, ...branch, ...OUTGOING_PAYMENT, receivedAt: when }, select: { ...money, ...DOCS } }),
    prisma.refund.findMany({ where: { orgId, ...branch, refundedAt: when }, select: { ...money, ...DOCS } }),
  ]);
  const vatOf = (row: (typeof payments)[number]) => rowToBase(row, baseCurrency) * vatFraction(row);
  const vatIn = payments.reduce((s, r) => s + vatOf(r), 0);
  const vatOut = [...refundPayments, ...refunds].reduce((s, r) => s + vatOf(r), 0);
  return vatIn - vatOut;
}

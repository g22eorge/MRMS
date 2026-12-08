

import { sumCreditedBase } from "@/lib/commercial/amount-owed";
import { roundMoney, toBaseAmount } from "@/lib/currency";
import type { TxClient } from "@/lib/prisma";

type Tx = TxClient;

export type InvoicePaymentSyncResult = {
  paidAmount: number;
  isPaid: boolean;
  totalAmount: number;
  jobId: string | null;
};

export type SalePaymentSyncResult = {
  paidAmount: number;
  isPaid: boolean;
  totalAmount: number;
};

/**
 * Credit notes on one document, in base currency. A document is settled when
 * net paid plus credited covers the total: a sale paid in full, half returned
 * and the half refunded has paidAmount at half its total and owes nothing.
 * Without the credit side it read as half unpaid -- see lib/commercial/amount-owed.
 */
async function creditedOnDocument(
  tx: Tx,
  params: { orgId: string; where: { invoiceId: string } | { saleId: string }; baseCurrency: string; fallbackRate: number },
): Promise<number> {
  const rows = await tx.creditNote.findMany({
    where: { orgId: params.orgId, ...params.where },
    select: { totalAmount: true, currency: true, exchangeRateToBase: true },
  });
  return sumCreditedBase(rows, params.baseCurrency, params.fallbackRate);
}

/**
 * Convert a document total (held in its own currency) to org base currency, so
 * it can be compared like-for-like against the base-currency paid total. Uses
 * the FX rate from a payment on the document (foreign payments are required to
 * carry one). No-op when the document is already in base currency, or when no
 * rate is available yet (in which case paid is 0 anyway).
 */
async function toDocumentBase(
  tx: Tx,
  params: {
    orgId: string;
    amount: number;
    docCurrency: string | null | undefined;
    baseCurrency: string;
    rateFrom: { invoiceId?: string; saleId?: string };
    /** The document's own stored rate, which outranks anything inferred. */
    docRate?: number | null;
  },
): Promise<number> {
  const cur = params.docCurrency ?? params.baseCurrency;
  // Round every return: the paid/total comparison must meet on rounded values,
  // never on raw float products (ADR-001 — same expression can differ by an ulp
  // across engines, stranding a fully-paid document one dust below its total).
  if (cur === params.baseCurrency) return roundMoney(params.amount, params.baseCurrency);

  // The document's own rate first. Deriving it from a payment is circular — it
  // makes what the invoice is worth depend on how it happened to be settled —
  // and it cannot work at all before the first payment exists, which is exactly
  // when the paid/total comparison is most likely to be wrong. The payment
  // lookup below stays only for rows written before documents carried a rate.
  if (params.docRate && params.docRate > 0)
    return roundMoney(params.amount * params.docRate, params.baseCurrency);

  const fx = await tx.payment.findFirst({
    where: {
      orgId: params.orgId,
      currency: cur,
      exchangeRateToBase: { not: null },
      ...(params.rateFrom.invoiceId ? { invoiceId: params.rateFrom.invoiceId } : {}),
      ...(params.rateFrom.saleId ? { saleId: params.rateFrom.saleId } : {}),
    },
    select: { exchangeRateToBase: true },
    orderBy: { receivedAt: "desc" },
  });
  const rate = fx?.exchangeRateToBase;
  // Last resort: a foreign document with no rate anywhere. Returning the amount
  // unconverted overstates nothing in base terms but understates the total, so
  // the document can flip to PAID early. It is preserved as the historical
  // behaviour for legacy rows; new documents always carry a rate.
  return rate && rate > 0
    ? roundMoney(params.amount * rate, params.baseCurrency)
    : roundMoney(params.amount, params.baseCurrency);
}

type DocumentMoney = { currency: string | null; exchangeRateToBase: number | null };

/**
 * What a payment (or refund) settles on its document, in base currency.
 *
 * Money in the document's own currency settles it unit for unit, so it is
 * valued at the DOCUMENT's rate: 100 dollars pays a 100 dollar invoice whatever
 * the rate was on the day the money arrived. Valued at its own rate, the same
 * 100 dollars was refused as more than owed when the rate had risen, and left
 * the invoice owing a few shillings for ever when it had fallen. The
 * difference between the two rates is the exchange gain or loss, which is
 * shown beside the document (lib/currency/settings) and is not part of what
 * was settled.
 *
 * Money in any other currency, and any money on a document that carries no
 * rate, is valued at its own rate as before.
 */
export function settlementBase(
  row: { amount: number; currency: string | null; exchangeRateToBase: number | null },
  document: DocumentMoney | null | undefined,
  baseCurrency: string,
): number {
  const rowCurrency = (row.currency || baseCurrency).toUpperCase();
  const docCurrency = (document?.currency || baseCurrency).toUpperCase();
  const docRate = Number(document?.exchangeRateToBase);
  const sameForeign = rowCurrency === docCurrency && rowCurrency !== baseCurrency.toUpperCase() && docRate > 0;
  return toBaseAmount({
    amount: row.amount,
    currency: row.currency,
    baseCurrency,
    exchangeRateToBase: sameForeign ? docRate : row.exchangeRateToBase,
  });
}

/** Sum invoice-linked payments in org base currency; REFUND rows net off when enabled. */
export async function sumInvoicePaidAmount(
  tx: Tx,
  params: {
    orgId: string;
    invoiceId: string;
    baseCurrency: string;
    netRefunds?: boolean;
  },
): Promise<number> {
  const netRefunds = params.netRefunds !== false;
  const document = await tx.invoice.findFirst({
    where: { id: params.invoiceId, orgId: params.orgId },
    select: { currency: true, exchangeRateToBase: true },
  });
  const [payments, refunds] = await Promise.all([
    tx.payment.findMany({
      where: { orgId: params.orgId, invoiceId: params.invoiceId },
      select: { amount: true, currency: true, exchangeRateToBase: true, kind: true },
    }),
    // Standalone Refund rows (Documents → Refunds path) net off the invoice too.
    // The job-detail path instead records REFUND-kind Payment rows, and no single
    // refund produces both, so there is no double-counting.
    netRefunds
      ? tx.refund.findMany({
          where: { orgId: params.orgId, invoiceId: params.invoiceId },
          select: { amount: true, currency: true, exchangeRateToBase: true },
        })
      : Promise.resolve([]),
  ]);

  const paymentsTotal = payments.reduce((sum, payment) => {
    const base = settlementBase(payment, document, params.baseCurrency);
    if (netRefunds && payment.kind === "REFUND") return sum - base;
    return sum + base;
  }, 0);

  const refundsTotal = refunds.reduce((sum, refund) => sum + settlementBase(refund, document, params.baseCurrency), 0);

  return roundMoney(paymentsTotal - refundsTotal, params.baseCurrency);
}

/**
 * When a document was settled: the date of the last money received on it.
 *
 * The sync runs whenever anything about a document's payments is looked at
 * again (a PDF download, a send, a receipt edit), so "now" is the wrong answer:
 * it moved an old invoice's paid date to today and its cost and VAT into the
 * wrong month (issue #23). A document settled without a payment (a zero
 * invoice, one fully credited) keeps the date it already has, and takes today
 * only the first time.
 */
async function settledAt(
  tx: Tx,
  params: { orgId: string; where: { invoiceId: string } | { saleId: string }; current: Date | null },
): Promise<Date> {
  const last = await tx.payment.findFirst({
    where: { orgId: params.orgId, ...params.where, kind: { not: "REFUND" } },
    orderBy: { receivedAt: "desc" },
    select: { receivedAt: true },
  });
  return last?.receivedAt ?? params.current ?? new Date();
}

/**
 * Recompute invoice paidAmount/status from linked payments and mirror paid state on the job.
 * Call after every payment create/update/delete on an invoice.
 */
export async function syncInvoicePaymentState(
  tx: Tx,
  params: {
    orgId: string;
    invoiceId: string;
    baseCurrency: string;
    actorUserId?: string | null;
    clientPaymentRef?: string | null;
    netRefunds?: boolean;
  },
): Promise<InvoicePaymentSyncResult> {
  const invoice = await tx.invoice.findFirst({
    where: { id: params.invoiceId, orgId: params.orgId },
    select: { id: true, totalAmount: true, currency: true, exchangeRateToBase: true, jobId: true, status: true, paidAt: true, costOfGoodsAt: true },
  });

  if (!invoice) {
    throw new Error(`Invoice ${params.invoiceId} not found for org ${params.orgId}`);
  }

  if (invoice.status === "VOID") {
    return { paidAmount: 0, isPaid: false, totalAmount: invoice.totalAmount, jobId: invoice.jobId };
  }

  const paidAmount = await sumInvoicePaidAmount(tx, params);
  // paidAmount is in base currency, but totalAmount is in the invoice's currency —
  // convert the total to base so the paid/total comparison is like-for-like (a
  // foreign invoice must not flip to PAID after a tiny base-value payment).
  const totalBase = await toDocumentBase(tx, {
    orgId: params.orgId,
    amount: invoice.totalAmount,
    docCurrency: invoice.currency,
    baseCurrency: params.baseCurrency,
    docRate: invoice.exchangeRateToBase,
    rateFrom: { invoiceId: params.invoiceId },
  });
  const creditedBase = await creditedOnDocument(tx, {
    orgId: params.orgId,
    where: { invoiceId: params.invoiceId },
    baseCurrency: params.baseCurrency,
    fallbackRate: invoice.totalAmount > 0 ? totalBase / invoice.totalAmount : 1,
  });
  // Settled once nothing is left to collect. A fully credited invoice therefore
  // reads PAID: InvoiceStatus has no CREDITED state, and every receivables,
  // overdue and reminder query keys off ISSUED, which is the state that has to
  // stop applying.
  // Nothing owed counts as paid: a zero invoice (a no-charge job) is settled,
  // and its job is client-paid (ADR-006). It used to read unpaid, so a
  // no-charge job lost its paid flag the moment its zero invoice was issued.
  const isPaid = totalBase <= 0 || roundMoney(paidAmount + creditedBase, params.baseCurrency) >= totalBase;
  const paidAt = isPaid ? await settledAt(tx, { orgId: params.orgId, where: { invoiceId: invoice.id }, current: invoice.paidAt }) : null;
  const status = invoice.totalAmount <= 0 ? "PAID" : isPaid ? "PAID" : "ISSUED";

  await tx.invoice.updateMany({
    where: { id: invoice.id, orgId: params.orgId },
    // costOfGoodsAt: the first time it is settled, never cleared, so a later
    // refund does not take its cost of goods out of a closed month (finding 21).
    data: { paidAmount, paidAt, status, ...(paidAt && !invoice.costOfGoodsAt ? { costOfGoodsAt: paidAt } : {}) },
  });

  if (invoice.jobId) {
    const jobData: {
      clientPaid: boolean;
      clientPaidAt: Date | null;
      clientPaidById: string | null;
      clientPaymentRef?: string | null;
    } = {
      clientPaid: isPaid,
      clientPaidAt: paidAt,
      clientPaidById: null,
    };
    if (isPaid) {
      // Whoever took the payment stays on record: a later look at the invoice
      // by someone else must not put their name on it.
      const job = await tx.job.findFirst({
        where: { id: invoice.jobId, orgId: params.orgId },
        select: { clientPaid: true, clientPaidById: true },
      });
      jobData.clientPaidById = job?.clientPaid && job.clientPaidById ? job.clientPaidById : (params.actorUserId ?? null);
    }
    if (params.clientPaymentRef !== undefined) {
      jobData.clientPaymentRef = params.clientPaymentRef || null;
    }

    await tx.job.updateMany({
      where: { id: invoice.jobId, orgId: params.orgId },
      data: jobData,
    });
  }

  return { paidAmount, isPaid, totalAmount: invoice.totalAmount, jobId: invoice.jobId };
}

/** Sum sale-linked payments in org base currency; REFUND payments and standalone Refund rows net off. */
export async function sumSalePaidAmount(
  tx: Tx,
  params: { orgId: string; saleId: string; baseCurrency: string },
): Promise<number> {
  const document = await tx.sale.findFirst({
    where: { id: params.saleId, orgId: params.orgId },
    select: { currency: true, exchangeRateToBase: true },
  });
  const [payments, refunds] = await Promise.all([
    tx.payment.findMany({
      where: { orgId: params.orgId, saleId: params.saleId },
      select: { amount: true, currency: true, exchangeRateToBase: true, kind: true },
    }),
    // Standalone Refund rows (Documents → Refunds path) net off the sale too.
    tx.refund.findMany({
      where: { orgId: params.orgId, saleId: params.saleId },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    }),
  ]);

  const paymentsTotal = payments.reduce((sum, payment) => {
    const base = settlementBase(payment, document, params.baseCurrency);
    return payment.kind === "REFUND" ? sum - base : sum + base;
  }, 0);

  const refundsTotal = refunds.reduce((sum, refund) => sum + settlementBase(refund, document, params.baseCurrency), 0);

  return roundMoney(paymentsTotal - refundsTotal, params.baseCurrency);
}

/** Recompute sale paidAmount/status from linked payments (FX-converted, refunds netted). */
export async function syncSalePaymentState(
  tx: Tx,
  params: { orgId: string; saleId: string },
): Promise<SalePaymentSyncResult> {
  const sale = await tx.sale.findFirst({
    where: { id: params.saleId, orgId: params.orgId },
    select: { totalAmount: true, currency: true, exchangeRateToBase: true, status: true, paidAt: true, costOfGoodsAt: true },
  });

  if (!sale) {
    throw new Error(`Sale ${params.saleId} not found for org ${params.orgId}`);
  }

  // A voided sale's status must not be recomputed back to OPEN/PAID.
  if (sale.status === "VOID") {
    return { paidAmount: 0, isPaid: false, totalAmount: sale.totalAmount };
  }

  const org = await tx.organization.findUnique({ where: { id: params.orgId }, select: { baseCurrency: true } });
  const baseCurrency = org?.baseCurrency ?? "UGX";
  const paidAmount = await sumSalePaidAmount(tx, { orgId: params.orgId, saleId: params.saleId, baseCurrency });
  // Compare paid (base) against the total converted to base — see toDocumentBase.
  const totalBase = await toDocumentBase(tx, {
    orgId: params.orgId,
    amount: sale.totalAmount,
    docCurrency: sale.currency,
    baseCurrency,
    docRate: sale.exchangeRateToBase,
    rateFrom: { saleId: params.saleId },
  });
  const creditedBase = await creditedOnDocument(tx, {
    orgId: params.orgId,
    where: { saleId: params.saleId },
    baseCurrency,
    fallbackRate: sale.totalAmount > 0 ? totalBase / sale.totalAmount : 1,
  });
  const isPaid = totalBase > 0 && roundMoney(paidAmount + creditedBase, baseCurrency) >= totalBase;

  // M10: reflect returns on the sale. Fully-returned → RETURNED; partially
  // returned → PARTIALLY_RETURNED; otherwise the normal paid/open state.
  const [soldAgg, creditNotes] = await Promise.all([
    tx.saleItem.aggregate({ where: { saleId: params.saleId }, _sum: { quantity: true } }),
    tx.creditNote.findMany({ where: { orgId: params.orgId, saleId: params.saleId }, select: { items: { select: { quantity: true } } } }),
  ]);
  const soldQty = soldAgg._sum.quantity ?? 0;
  const returnedQty = creditNotes.reduce((s, cn) => s + cn.items.reduce((a, i) => a + i.quantity, 0), 0);

  let status: "OPEN" | "PAID" | "PARTIALLY_RETURNED" | "RETURNED";
  if (returnedQty > 0 && soldQty > 0 && returnedQty >= soldQty) status = "RETURNED";
  else if (returnedQty > 0) status = "PARTIALLY_RETURNED";
  else status = isPaid ? "PAID" : "OPEN";

  const salePaidAt = isPaid ? await settledAt(tx, { orgId: params.orgId, where: { saleId: params.saleId }, current: sale.paidAt }) : null;
  await tx.sale.updateMany({
    where: { id: params.saleId, orgId: params.orgId },
    data: {
      paidAmount,
      paidAt: salePaidAt,
      status,
      ...(salePaidAt && !sale.costOfGoodsAt ? { costOfGoodsAt: salePaidAt } : {}),
    },
  });

  return { paidAmount, isPaid, totalAmount: sale.totalAmount };
}

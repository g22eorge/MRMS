import { roundMoney, toBaseAmount } from "@/lib/currency";

/**
 * What a customer still owes on a sale or an invoice.
 *
 *     owed = total - credited - net paid
 *
 * `Sale/Invoice.totalAmount` never changes when goods come back: a return is
 * recorded as a separate CreditNote, and the cash handed back is netted out of
 * `paidAmount`. So `totalAmount - paidAmount` -- the formula every screen used
 * -- reads a paid-then-returned-and-refunded sale as owing the whole refund.
 * Sell two chargers for 160,000, take 160,000, credit one (80,000) and refund
 * 80,000: paid is now 80,000 and the old formula says 80,000 is owing, when the
 * customer owes nothing. Subtracting what was credited fixes that, and it is
 * the only formula any screen, document, reminder or report should use.
 *
 * A negative balance is credit in the customer's favour (credited but not yet
 * refunded); `owed` floors it at zero and `inFavour` reports it.
 *
 * Units: `paidAmount` is stored in org BASE currency while `totalAmount` and a
 * credit note's `totalAmount` are in their document's currency. Everything is
 * compared in base and then converted back for display.
 */

export type CreditedRow = {
  totalAmount: number;
  currency: string | null;
  exchangeRateToBase: number | null;
};

export type Owed = {
  /** Signed: positive is owed by the customer, negative is in their favour. */
  balance: number;
  /** Amount still owed, never below zero. */
  owed: number;
  /** Credit in the customer's favour (credited and not yet refunded). */
  inFavour: number;
  /** Nothing left to collect. A zero-total document is settled from the start. */
  settled: boolean;
};

/** total - credited - netPaid, all in the same currency. */
export function amountOwed(params: { total: number; credited: number; netPaid: number; currency: string }): Owed {
  const balance = roundMoney(params.total - params.credited - params.netPaid, params.currency);
  return {
    balance,
    owed: Math.max(0, balance),
    inFavour: Math.max(0, -balance),
    settled: balance <= 0,
  };
}

/**
 * Sum credit notes in base currency. A foreign credit note with no rate of its
 * own falls back to `fallbackRate` (the parent document's), because scoring it
 * as zero -- what toBaseAmount does without a rate -- is exactly the bug this
 * module exists to fix: the customer would be shown owing what was credited.
 */
export function sumCreditedBase(
  rows: readonly CreditedRow[] | null | undefined,
  baseCurrency: string,
  fallbackRate = 1,
): number {
  if (!rows?.length) return 0;
  const total = rows.reduce((sum, row) => {
    const rate = row.exchangeRateToBase && row.exchangeRateToBase > 0 ? row.exchangeRateToBase : fallbackRate;
    return sum + toBaseAmount({ amount: row.totalAmount, currency: row.currency, baseCurrency, exchangeRateToBase: rate });
  }, 0);
  return roundMoney(total, baseCurrency);
}

export type OwedDocument = {
  totalAmount: number;
  /** Net of refunds, in org base currency (as payment-sync stores it). */
  paidAmount: number;
  currency?: string | null;
  exchangeRateToBase?: number | null;
  creditNotes?: readonly CreditedRow[] | null;
};

export type DocumentOwed = {
  /** In org base currency. */
  base: Owed;
  /** In the document's own currency, for display next to its total. */
  doc: Owed;
  /** Base units per document unit used for the conversion. */
  rate: number;
  /** Total credited, in the document's currency. */
  credited: number;
  /** Document total and total credited, in base currency. */
  totalBase: number;
  creditedBase: number;
  /** Net paid, in the document's currency. */
  netPaid: number;
};

/**
 * Amount owed on a sale or invoice row. Select `creditNotes` with
 * `CREDIT_NOTE_AMOUNT_SELECT` alongside the row.
 *
 * `rateHint` is for legacy foreign documents that carry no rate of their own
 * (payment-sync infers one from the document's payments). Without any rate a
 * foreign document is compared 1:1, which is the historical behaviour.
 */
export function documentOwed(document: OwedDocument, baseCurrency: string, rateHint?: number | null): DocumentOwed {
  const docCurrency = (document.currency || baseCurrency).toUpperCase();
  const foreign = docCurrency !== baseCurrency.toUpperCase();
  const rate = !foreign
    ? 1
    : document.exchangeRateToBase && document.exchangeRateToBase > 0
      ? document.exchangeRateToBase
      : rateHint && rateHint > 0
        ? rateHint
        : 1;

  const totalBase = roundMoney(document.totalAmount * rate, baseCurrency);
  const creditedBase = sumCreditedBase(document.creditNotes, baseCurrency, rate);
  const paidBase = roundMoney(document.paidAmount, baseCurrency);
  const base = amountOwed({ total: totalBase, credited: creditedBase, netPaid: paidBase, currency: baseCurrency });

  const credited = foreign ? roundMoney(creditedBase / rate, docCurrency) : creditedBase;
  const netPaid = foreign ? roundMoney(paidBase / rate, docCurrency) : paidBase;
  const doc = foreign
    ? amountOwed({ total: document.totalAmount, credited, netPaid, currency: docCurrency })
    : base;

  return { base, doc, rate, credited, netPaid, totalBase, creditedBase };
}

/** Prisma select for the credit-note fields documentOwed needs. */
export const CREDIT_NOTE_AMOUNT_SELECT = {
  totalAmount: true,
  currency: true,
  exchangeRateToBase: true,
} as const;

/**
 * What a customer owes on a repair job (owner 2026-12-08, one rule): its
 * invoice once issued, after credits and payments; before that (no invoice,
 * or only a draft) the bill on the job unless the job is marked paid. A voided
 * invoice is ignored.
 */
export function jobAmountOwed(
  job: { clientBill: number | null; clientPaid: boolean },
  invoice: (OwedDocument & { status: string }) | null | undefined,
  baseCurrency: string,
): number {
  if (invoice && invoice.status !== "VOID" && invoice.status !== "DRAFT") return documentOwed(invoice, baseCurrency).base.owed;
  return !job.clientPaid && (job.clientBill ?? 0) > 0 ? job.clientBill ?? 0 : 0;
}

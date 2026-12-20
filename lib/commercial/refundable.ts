import { documentOwed } from "@/lib/commercial/amount-owed";
import { normalizeCurrency, roundMoney, toBaseAmount } from "@/lib/currency";
import { CASH_IN_PAYMENT } from "@/lib/finance/payment-kinds";
import { prisma as globalPrisma, type Db, type TxClient } from "@/lib/prisma";

/**
 * How much may still be refunded in cash, in org base currency.
 *
 * Two ceilings apply and the lower one wins:
 *
 *   1. the credit note — you cannot refund more than you credited;
 *   2. the money actually received — you cannot pay back what was never paid.
 *
 * Only the first was ever enforced. That was safe only because credit notes
 * could be raised against fully-paid documents alone, so "credited" could never
 * exceed "received" and the payment gate stood in for this check without
 * anyone stating it. The moment credit notes are allowed on unpaid credit
 * sales — which they must be, since a customer returning goods bought on
 * 30-day terms needs their balance reduced — that coincidence ends, and
 * refunding against an invoice nobody has paid becomes possible.
 *
 * So the two changes belong together: whoever opens credit notes to unpaid
 * documents has to bring this ceiling with them.
 *
 * A return on an unpaid invoice is still handled correctly. The credit note
 * reduces the balance owed, which is the whole remedy; there is simply no cash
 * to hand back, so the refundable amount is zero and the UI says so.
 *
 * A third ceiling covers the part-paid case: only credit in the customer's
 * favour may go back as cash. Sell 160,000, take 100,000, credit 80,000: the
 * customer owed 60,000 and the credit clears it with 20,000 to spare, so 20,000
 * is refundable -- not 80,000, which would hand cash to someone still owing
 * 60,000. When the document was paid in full this ceiling equals the others.
 */

export type RefundableCeiling = {
  /** Base-currency amount that may still be refunded. */
  refundableBase: number;
  /** Ceiling from the credit note alone, for messaging. */
  creditRemainingBase: number;
  /** Ceiling from cash actually received, for messaging. */
  cashRemainingBase: number;
  /** True when the cash (or balance) ceiling is the binding one. */
  limitedByCash: boolean;
  /**
   * True when cash was received but part of the credit is still covering an
   * unpaid balance, so less than the cash held may go back.
   */
  limitedByBalance: boolean;
};

export async function refundableCeiling(params: {
  orgId: string;
  baseCurrency: string;
  /** The transaction to read in, when the caller holds the parent's lock. */
  db?: Db | TxClient;
  creditNote: {
    id: string;
    totalAmount: number;
    currency: string | null;
    exchangeRateToBase: number | null;
    invoiceId: string | null;
    saleId: string | null;
  };
}): Promise<RefundableCeiling> {
  const { orgId, baseCurrency, creditNote } = params;
  const prisma = params.db ?? globalPrisma;
  const base = (amount: number, currency: string | null, rate: number | null) =>
    toBaseAmount({ amount, currency, baseCurrency, exchangeRateToBase: rate });

  // ── ceiling 1: the credit note ──────────────────────────────────────────
  const creditedBase = base(creditNote.totalAmount, creditNote.currency, creditNote.exchangeRateToBase);
  const againstNote = await prisma.refund.findMany({
    where: { orgId, creditNoteId: creditNote.id },
    select: { amount: true, currency: true, exchangeRateToBase: true },
  });
  const refundedOnNoteBase = againstNote.reduce((sum, r) => sum + base(r.amount, r.currency, r.exchangeRateToBase), 0);
  const creditRemainingBase = Math.max(0, creditedBase - refundedOnNoteBase);

  // ── ceiling 2: cash actually received on the parent ─────────────────────
  const parentWhere = creditNote.invoiceId
    ? { invoiceId: creditNote.invoiceId }
    : creditNote.saleId
      ? { saleId: creditNote.saleId }
      : null;

  if (!parentWhere) {
    // No parent to measure against; the credit note is the only ceiling.
    return {
      refundableBase: creditRemainingBase,
      creditRemainingBase,
      cashRemainingBase: creditRemainingBase,
      limitedByCash: false,
      limitedByBalance: false,
    };
  }

  const parentDocSelect = {
    totalAmount: true,
    paidAmount: true,
    currency: true,
    exchangeRateToBase: true,
    creditNotes: { select: { totalAmount: true, currency: true, exchangeRateToBase: true } },
  } as const;
  const [payments, refundsOnParent, refundPayments, parentDoc] = await Promise.all([
    prisma.payment.findMany({
      // kind matters: a refund taken from the job Billing tab is written as a
      // Payment row with kind "REFUND" and a POSITIVE amount, negated only when
      // read. Summing every row therefore counted money paid out as money
      // received, and doubled the ceiling — pay 100,000, refund it from the job,
      // and a credit note would let you refund another 100,000. The guard that
      // exists to stop paying back money never received was inverted by the very
      // rows that record paying it back.
      // Money that came in: a write-off (Adjustment) brought none (finding 93).
      where: { orgId, ...parentWhere, ...CASH_IN_PAYMENT },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    }),
    prisma.refund.findMany({
      where: { orgId, ...parentWhere },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    }),
    // Refunds are recorded two ways depending on where they were taken: a
    // Refund row from the documents side, and a REFUND-kind Payment row from
    // the job Billing tab. Both are money out, and both have to be subtracted
    // or the same cash can be handed back through the other door.
    prisma.payment.findMany({
      where: { orgId, ...parentWhere, kind: "REFUND" },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    }),
    creditNote.invoiceId
      ? prisma.invoice.findFirst({ where: { id: creditNote.invoiceId, orgId }, select: parentDocSelect })
      : prisma.sale.findFirst({ where: { id: creditNote.saleId!, orgId }, select: parentDocSelect }),
  ]);
  const receivedBase = payments.reduce((sum, p) => sum + base(p.amount, p.currency, p.exchangeRateToBase), 0);
  const paidOutBase =
    refundsOnParent.reduce((sum, r) => sum + base(r.amount, r.currency, r.exchangeRateToBase), 0) +
    refundPayments.reduce((sum, p) => sum + base(p.amount, p.currency, p.exchangeRateToBase), 0);
  const cashHeldBase = Math.max(0, receivedBase - paidOutBase);
  // Credit in the customer's favour on the parent, after every credit note and
  // every refund so far (paidAmount is already net of refunds).
  const inFavourBase = parentDoc ? documentOwed(parentDoc, baseCurrency).base.inFavour : cashHeldBase;
  const cashRemainingBase = Math.min(cashHeldBase, inFavourBase);

  return {
    refundableBase: Math.min(creditRemainingBase, cashRemainingBase),
    creditRemainingBase,
    cashRemainingBase,
    limitedByCash: cashRemainingBase < creditRemainingBase,
    limitedByBalance: cashRemainingBase < creditRemainingBase && inFavourBase < cashHeldBase,
  };
}

type CreditNoteForRefund = {
  id: string;
  totalAmount: number;
  currency: string | null;
  exchangeRateToBase: number | { toString(): string } | null;
  invoiceId: string | null;
  saleId: string | null;
  refunds: { amount: number }[];
};

/**
 * What each credit note may still hand back in cash, in the note's own
 * currency, for the screens that show "Outstanding" and offer a refund.
 *
 * Those screens used to show the credit total less refunds, so a credit note
 * that wrote off an unpaid invoice (no money ever came in) read as owing the
 * customer its whole amount and offered Record refund, which the refund itself
 * then refused. The amount shown now comes from the same ceiling the refund
 * enforces. Notes with nothing left on the credit itself skip the lookup.
 */
export async function refundableOnCreditNotes(params: {
  orgId: string;
  baseCurrency: string;
  db?: Db | TxClient;
  creditNotes: CreditNoteForRefund[];
}): Promise<Map<string, number>> {
  const { orgId, baseCurrency } = params;
  const entries = await Promise.all(
    params.creditNotes.map(async (cn) => {
      const currency = normalizeCurrency(cn.currency, baseCurrency);
      const onNote = Math.max(0, cn.totalAmount - cn.refunds.reduce((sum, r) => sum + r.amount, 0));
      if (onNote <= 0) return [cn.id, 0] as const;
      const rate = currency === baseCurrency || cn.exchangeRateToBase == null ? null : Number(cn.exchangeRateToBase);
      const ceiling = await refundableCeiling({
        orgId,
        baseCurrency,
        db: params.db,
        creditNote: { id: cn.id, totalAmount: cn.totalAmount, currency, exchangeRateToBase: rate, invoiceId: cn.invoiceId, saleId: cn.saleId },
      });
      const inNoteCurrency = rate ? ceiling.refundableBase / rate : ceiling.refundableBase;
      return [cn.id, Math.max(0, Math.min(onNote, roundMoney(inNoteCurrency, currency)))] as const;
    }),
  );
  return new Map(entries);
}

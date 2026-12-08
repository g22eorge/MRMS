import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { AGE_BUCKETS, AGE_BUCKET_LABEL, ageBucket, type AgeBucket } from "@/lib/finance/aged-receivables";
import { CASH_IN_PAYMENT } from "@/lib/finance/payment-kinds";
import { prisma } from "@/lib/prisma";

/**
 * Statement-of-account builders (M20).
 *
 * A party statement lists every billed document (invoice/sale for a client,
 * bill for a supplier) with the amount billed, paid, and the outstanding
 * balance, plus a running balance and headline totals. Uses each document's
 * own paidAmount (kept accurate by the payment-sync + refund-netting fixes),
 * so it reconciles with the ledger without re-deriving payments.
 *
 * Credit notes are a column of their own. paidAmount is net of refunds and
 * totalAmount never shrinks on a return, so billed - paid alone read a sale
 * paid, half returned and the half refunded as owing the refund. A line's
 * balance is billed - credited - paid; a negative balance is credit in the
 * customer's favour.
 */

export type StatementLine = {
  type: string;
  number: string;
  date: Date;
  /** The invoice's due date; null for a sale, or an invoice without one. */
  dueDate: Date | null;
  status: string;
  billed: number;
  /** Credit notes against this document (returns, allowances). */
  credited: number;
  paid: number;
  balance: number; // billed - credited - paid for this document
  running: number; // cumulative outstanding up to and including this line
};

/**
 * What is still owed on the statement, by how long it has been overdue, in
 * home currency. The bands and the rule are the aged receivables ones
 * (lib/finance/aged-receivables `ageBucket`): an invoice ages by its due date,
 * or from its issue date without one; a sale from the day it was made.
 * Only documents with a positive balance count; a credit in the customer's
 * favour is in no band. `total` is the sum of the bands; `credit` is what the
 * documents in credit hold, so `total - credit` is the statement's outstanding.
 */
export type StatementAgeing = {
  asAt: Date;
  bands: Array<{ key: AgeBucket; label: string; amount: number }>;
  total: number;
  /** Credit held on documents with a negative balance, as a positive amount. Zero when none. */
  credit: number;
};

export type Statement = {
  lines: StatementLine[];
  totals: { billed: number; credited: number; paid: number; outstanding: number };
  ageing: StatementAgeing;
  currency: string;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Rate to convert one document's currency into org base.
 *
 * Invoice/Sale.totalAmount is stored in the DOCUMENT's currency while
 * paidAmount is stored in org BASE currency, so subtracting one from the other
 * mixes units: a USD 100 invoice paid in full at 3,800 produced a statement
 * reading "billed 100, paid 380,000, balance -379,900". Documents carry no rate
 * of their own, so the rate is taken from their own payments — the same source
 * paidAmount was built from, which keeps the two sides consistent.
 */
async function documentRates(
  orgId: string,
  baseCurrency: string,
  docs: Array<{ key: "invoiceId" | "saleId"; id: string; currency: string }>,
): Promise<Map<string, number>> {
  const foreign = docs.filter((d) => d.currency && d.currency !== baseCurrency);
  const rates = new Map<string, number>();
  if (!foreign.length) return rates;

  const payments = await prisma.payment.findMany({
    where: {
      orgId,
      exchangeRateToBase: { not: null },
      OR: [
        { invoiceId: { in: foreign.filter((d) => d.key === "invoiceId").map((d) => d.id) } },
        { saleId: { in: foreign.filter((d) => d.key === "saleId").map((d) => d.id) } },
      ],
    },
    select: { invoiceId: true, saleId: true, exchangeRateToBase: true, receivedAt: true },
    orderBy: { receivedAt: "asc" },
  });
  // Ascending order means the last write wins, i.e. the most recent rate.
  for (const p of payments) {
    const id = p.invoiceId ?? p.saleId;
    if (id && p.exchangeRateToBase && p.exchangeRateToBase > 0) rates.set(id, p.exchangeRateToBase);
  }
  return rates;
}

/** Client receivables statement: their issued invoices and paid-on POS sales (never voided ones). */
/**
 * `branchId` limits the statement to one branch's invoices and sales (ADR-012):
 * set it for staff limited to a branch. The customer's own statement (portal,
 * messages) is always the whole account.
 */
export async function getClientStatement(
  orgId: string,
  clientId: string,
  currency: string,
  branchId?: string | null,
  /** Ageing as at (default now) and in which time zone (default the business's own). */
  ageingOptions: { asAt?: Date; zone?: string } = {},
): Promise<Statement> {
  const branch = branchId ? { branchId } : {};
  const [invoices, sales, org] = await Promise.all([
    prisma.invoice.findMany({
      // Owed to you, one rule (lib/finance/reconciliation.ts): a draft has not
      // been sent and owes nothing yet.
      where: { orgId, clientId, ...branch, status: { notIn: ["VOID", "DRAFT"] } },
      select: {
        id: true, invoiceNumber: true, issuedAt: true, dueDate: true, status: true, totalAmount: true, paidAmount: true,
        currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      },
    }),
    prisma.sale.findMany({
      // A cart nobody has paid anything on is not debt.
      where: { orgId, clientId, ...branch, status: { not: "VOID" }, payments: { some: CASH_IN_PAYMENT } },
      select: {
        id: true, saleNumber: true, createdAt: true, status: true, totalAmount: true, paidAmount: true,
        currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      },
    }),
    ageingOptions.zone
      ? Promise.resolve(null)
      : prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true } }),
  ]);

  // The statement is presented in one currency (org base), so the billed side is
  // converted into base too rather than being left in the document's currency.
  const rates = await documentRates(orgId, currency, [
    ...invoices.map((i) => ({ key: "invoiceId" as const, id: i.id, currency: i.currency })),
    ...sales.map((s) => ({ key: "saleId" as const, id: s.id, currency: s.currency })),
  ]);
  // Billed, credited and paid all in base (the statement's currency). The
  // document's own rate wins; the payment-derived one is for legacy rows.
  const line = (
    doc: { id: string; status: string; totalAmount: number; paidAmount: number; currency: string; exchangeRateToBase: number | null; creditNotes: Array<{ totalAmount: number; currency: string; exchangeRateToBase: number | null }> },
    type: string,
    number: string,
    date: Date,
    dueDate: Date | null,
  ): Omit<StatementLine, "running"> => {
    const owed = documentOwed(doc, currency, rates.get(doc.id));
    const billed = round2(owed.totalBase);
    const credited = round2(owed.creditedBase);
    const paid = round2(doc.paidAmount);
    return { type, number, date, dueDate, status: doc.status, billed, credited, paid, balance: round2(billed - credited - paid) };
  };

  const raw: Omit<StatementLine, "running">[] = [
    ...invoices.map((i) => line(i, "Invoice", i.invoiceNumber, i.issuedAt, i.dueDate)),
    ...sales.map((s) => line(s, "Sale", s.saleNumber, s.createdAt, null)),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());

  const zone = ageingOptions.zone ?? org?.timezone ?? undefined;
  return finalize(raw, currency, ageStatement(raw, ageingOptions.asAt ?? new Date(), zone));
}

/** Split what is owed on each line into the aged receivables bands. */
function ageStatement(raw: Omit<StatementLine, "running">[], asAt: Date, zone?: string): StatementAgeing {
  const amounts = Object.fromEntries(AGE_BUCKETS.map((b) => [b, 0])) as Record<AgeBucket, number>;
  let credit = 0;
  for (const l of raw) {
    if (l.balance < 0) credit -= l.balance;
    if (!(l.balance > 0)) continue;
    amounts[ageBucket({ dueDate: l.dueDate, issuedAt: l.date }, asAt, zone)] += l.balance;
  }
  const bands = AGE_BUCKETS.map((key) => ({ key, label: AGE_BUCKET_LABEL[key], amount: round2(amounts[key]) }));
  return { asAt, bands, total: round2(bands.reduce((sum, b) => sum + b.amount, 0)), credit: round2(credit) };
}

function finalize(raw: Omit<StatementLine, "running">[], currency: string, ageing: StatementAgeing): Statement {
  let running = 0;
  const lines: StatementLine[] = raw.map((l) => {
    running = round2(running + l.balance);
    return { ...l, running };
  });
  const billed = round2(lines.reduce((s, l) => s + l.billed, 0));
  const credited = round2(lines.reduce((s, l) => s + l.credited, 0));
  const paid = round2(lines.reduce((s, l) => s + l.paid, 0));
  return { lines, totals: { billed, credited, paid, outstanding: round2(billed - credited - paid) }, ageing, currency };
}

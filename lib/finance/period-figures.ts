import { resolveTechCost } from "@/lib/billing";
import { rowToBase } from "@/lib/currency";
import { OUTGOING_PAYMENT } from "@/lib/finance/payment-kinds";
import { loadCashCollectionsByChannel, type DateRange } from "@/lib/finance/reconciliation";
import { prisma } from "@/lib/prisma";

/**
 * A period's profit, in base currency (issue #26, ADR-009). Reports, the
 * finance home and the Profit & Loss headline all read this, so a month has
 * one profit figure:
 *
 *   money in (payments received, and old jobs marked paid with no invoice)
 *   - cost of external repairs (technician payouts recorded in the period; a
 *     job marked "technician paid" with no payout rows counts its full cost
 *     on the date it was marked)
 *   - cost of goods sold (cost of the items sold, at the cost when sold, less
 *     returns)
 *   = gross profit
 *   - operating expenses (when paid)
 *   - refunds
 *   = net profit
 *
 * The period is whatever range the caller passes; callers use the
 * organisation's calendar (lib/date-ranges.ts), never the server's.
 */

export type PeriodFigures = {
  /** Payments received, by channel, before refunds. */
  collections: Awaited<ReturnType<typeof loadCashCollectionsByChannel>>;
  moneyIn: number;
  refunds: number;
  technicianCost: number;
  costOfGoods: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
};

/** The arithmetic, apart from the queries, so the rule has one statement. */
export function profitFigures(parts: {
  moneyIn: number;
  refunds: number;
  technicianCost: number;
  costOfGoods: number;
  expenses: number;
}): { grossProfit: number; netProfit: number } {
  const grossProfit = parts.moneyIn - parts.technicianCost - parts.costOfGoods;
  return { grossProfit, netProfit: grossProfit - parts.expenses - parts.refunds };
}

function dateWhere(range: DateRange) {
  return range.end ? { gte: range.start, lte: range.end } : { gte: range.start };
}

export async function loadPeriodFigures(params: { orgId: string; baseCurrency: string; range: DateRange }): Promise<PeriodFigures> {
  const { orgId, baseCurrency, range } = params;
  const [collections, refunds, technicianCost, costOfGoods, expenses] = await Promise.all([
    loadCashCollectionsByChannel({ orgId, baseCurrency, range }),
    loadRefundsPaid(orgId, baseCurrency, range),
    loadTechnicianCost(orgId, range),
    loadCostOfGoodsSold(orgId, range),
    loadExpensesPaid(orgId, baseCurrency, range),
  ]);
  const moneyIn = collections.total;
  return {
    collections,
    moneyIn,
    refunds,
    technicianCost,
    costOfGoods,
    expenses,
    ...profitFigures({ moneyIn, refunds, technicianCost, costOfGoods, expenses }),
  };
}

const MONEY = { amount: true, currency: true, exchangeRateToBase: true } as const;

/** Refund documents, and payments recorded with the refund kind. */
async function loadRefundsPaid(orgId: string, baseCurrency: string, range: DateRange): Promise<number> {
  const [refunds, refundPayments] = await Promise.all([
    prisma.refund.findMany({ where: { orgId, refundedAt: dateWhere(range) }, select: MONEY }),
    prisma.payment.findMany({ where: { orgId, ...OUTGOING_PAYMENT, receivedAt: dateWhere(range) }, select: MONEY }),
  ]);
  return [...refunds, ...refundPayments].reduce((sum, row) => sum + rowToBase(row, baseCurrency), 0);
}

async function loadExpensesPaid(orgId: string, baseCurrency: string, range: DateRange): Promise<number> {
  const expenses = await prisma.expense.findMany({ where: { orgId, paidAt: dateWhere(range) }, select: MONEY });
  return expenses.reduce((sum, row) => sum + rowToBase(row, baseCurrency), 0);
}

/**
 * What external repairs cost in the period. Payouts count when they were
 * paid. Jobs marked paid before payouts were recorded as rows of their own
 * have none, and count their full cost on the date they were marked. Job
 * costs and payouts are kept in base currency.
 */
export async function loadTechnicianCost(orgId: string, range: DateRange): Promise<number> {
  const [payouts, markedWithoutPayouts] = await Promise.all([
    prisma.technicianPayout.aggregate({ where: { orgId, paidAt: dateWhere(range) }, _sum: { amount: true } }),
    prisma.job.findMany({
      where: { orgId, externalPaid: true, externalPaidAt: dateWhere(range), technicianPayouts: { none: {} } },
      select: { externalTechFee: true, externalTechBill: true },
    }),
  ]);
  const marked = markedWithoutPayouts.reduce((sum, job) => sum + resolveTechCost(job.externalTechFee, job.externalTechBill), 0);
  return (payouts._sum.amount ?? 0) + marked;
}

/**
 * Cost of goods sold for product sales PAID in [start, end] — POS sale items
 * plus product invoice lines. Matches the report's cash basis (revenue is
 * counted when paid). Cost per base unit is the line's `costAtSale` snapshot,
 * falling back to the product's live `unitCost` for lines created before the
 * snapshot existed. Sale-unit quantities are converted to base units with the
 * line's `saleUomFactor` (falling back to the product's).
 *
 * Computed from documents; it never posts to the ledger, which recognises
 * stock cost when a supplier is paid.
 */
export async function loadCostOfGoodsSold(orgId: string, range: DateRange): Promise<number> {
  const paidWindow = dateWhere(range);
  const [saleItems, invoiceLines] = await Promise.all([
    prisma.saleItem
      .findMany({
        // Returned sales still count. syncSalePaymentState flips a sale to
        // RETURNED / PARTIALLY_RETURNED once a credit note lands, which used to
        // drop it out of this PAID-only filter — so its cost vanished while the
        // revenue (summed from Payment rows) stayed, and the month's margin ran
        // to 100%. The goods that actually came back are netted off below.
        where: {
          partId: { not: null },
          sale: { orgId, status: { in: ["PAID", "PARTIALLY_RETURNED", "RETURNED"] }, paidAt: paidWindow },
        },
        select: { quantity: true, saleUomFactor: true, costAtSale: true, part: { select: { unitCost: true, saleUomFactor: true } } },
      }),
    prisma.invoiceLine
      .findMany({
        where: { orgId, sourceType: "Part", sourceId: { not: null }, invoice: { status: "PAID", paidAt: paidWindow } },
        select: { quantity: true, saleUomFactor: true, costAtSale: true, sourceId: true },
      }),
  ]);

  let cogs = 0;
  for (const it of saleItems) {
    const factor = it.saleUomFactor ?? it.part?.saleUomFactor ?? 1;
    const cost = it.costAtSale ?? it.part?.unitCost ?? 0;
    cogs += it.quantity * factor * cost;
  }

  // Invoice lines link to a Part by sourceId (no relation), so fetch live cost
  // only for the older lines that lack a costAtSale snapshot.
  const missingCostPartIds = [...new Set(invoiceLines.filter((l) => l.costAtSale == null && l.sourceId).map((l) => l.sourceId as string))];
  const liveCostById = new Map<string, { unitCost: number | null; saleUomFactor: number | null }>();
  if (missingCostPartIds.length) {
    const parts = await prisma.part
      .findMany({ where: { id: { in: missingCostPartIds }, orgId }, select: { id: true, unitCost: true, saleUomFactor: true } });
    for (const p of parts) liveCostById.set(p.id, { unitCost: p.unitCost, saleUomFactor: p.saleUomFactor });
  }
  for (const l of invoiceLines) {
    const live = l.sourceId ? liveCostById.get(l.sourceId) : undefined;
    const factor = l.saleUomFactor ?? live?.saleUomFactor ?? 1;
    const cost = l.costAtSale ?? live?.unitCost ?? 0;
    cogs += l.quantity * factor * cost;
  }

  // Returned goods went back into stock, so their cost is no longer a cost of
  // goods SOLD. Net them off rather than leaving the full sale's cost standing.
  const returnedItems = await prisma.creditNoteItem
    .findMany({
      where: { partId: { not: null }, creditNote: { orgId, issuedAt: paidWindow } },
      select: { quantity: true, saleUomFactor: true, part: { select: { unitCost: true, saleUomFactor: true } } },
    });
  for (const r of returnedItems) {
    const factor = r.saleUomFactor ?? r.part?.saleUomFactor ?? 1;
    cogs -= r.quantity * factor * (r.part?.unitCost ?? 0);
  }

  return Math.max(0, cogs);
}

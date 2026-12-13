import { resolveTechCost } from "@/lib/billing";
import { rowToBase } from "@/lib/currency";
import { OUTGOING_PAYMENT } from "@/lib/finance/payment-kinds";
import { loadCashCollectionsByChannel, type DateRange } from "@/lib/finance/reconciliation";
import { prisma } from "@/lib/prisma";
import { loadVatInMoneyReceived } from "@/lib/finance/vat-share";

/**
 * A period's profit, in base currency (issue #26, ADR-009). Reports, the
 * finance home and the Profit & Loss headline all read this, so a month has
 * one profit figure:
 *
 *   money in (payments received, and old jobs marked paid with no invoice)
 *   - refunds
 *   = money received, the figure every "Money in" screen shows
 *   - the VAT in it, which is owed to the tax office (finding 99)
 *   = revenue
 *   - cost of external repairs (technician payouts recorded in the period; a
 *     job marked "technician paid" with no payout rows counts its full cost
 *     on the date it was marked)
 *   - cost of goods sold (cost of the items sold, at the cost when sold, less
 *     returns)
 *   = gross profit
 *   - operating expenses (each payment when paid)
 *   - bank and transfer charges on supplier payments (when paid)
 *   = net profit
 *
 * The period is whatever range the caller passes; callers use the
 * organisation's calendar (lib/date-ranges.ts), never the server's.
 */

export type PeriodFigures = {
  /** Payments received, by channel, before refunds. */
  collections: Awaited<ReturnType<typeof loadCashCollectionsByChannel>>;
  /** Payments received, before refunds. */
  moneyIn: number;
  refunds: number;
  /** Money in less refunds. */
  moneyReceived: number;
  /** The VAT inside money received; owed, not earned (finding 99). */
  vatCollected: number;
  /** Money received less its VAT: the period's revenue. */
  revenue: number;
  technicianCost: number;
  costOfGoods: number;
  grossProfit: number;
  expenses: number;
  /** Bank and transfer charges paid on supplier payments (finding 20). */
  bankCharges: number;
  netProfit: number;
};

/** The arithmetic, apart from the queries, so the rule has one statement. */
export function profitFigures(parts: {
  moneyIn: number;
  refunds: number;
  /** VAT inside money received; left out of profit (finding 99). */
  vatCollected?: number;
  technicianCost: number;
  costOfGoods: number;
  expenses: number;
  bankCharges?: number;
}): { grossProfit: number; netProfit: number } {
  const grossProfit = parts.moneyIn - parts.refunds - (parts.vatCollected ?? 0) - parts.technicianCost - parts.costOfGoods;
  return { grossProfit, netProfit: grossProfit - parts.expenses - (parts.bankCharges ?? 0) };
}

function dateWhere(range: DateRange) {
  return range.end ? { gte: range.start, lte: range.end } : { gte: range.start };
}

/** `branchId` limits every figure to one branch (ADR-012); leave it out for the whole business. */
export async function loadPeriodFigures(params: { orgId: string; baseCurrency: string; range: DateRange; branchId?: string | null }): Promise<PeriodFigures> {
  const { orgId, baseCurrency, range, branchId } = params;
  const [collections, refunds, technicianCost, costOfGoods, expenses, bankCharges, vatCollected] = await Promise.all([
    loadCashCollectionsByChannel({ orgId, baseCurrency, range, branchId }),
    loadRefundsPaid(orgId, baseCurrency, range, branchId),
    loadTechnicianCost(orgId, range, branchId),
    loadCostOfGoodsSold(orgId, range, branchId),
    loadExpensesPaid(orgId, baseCurrency, range, branchId),
    loadBankCharges(orgId, range, branchId),
    loadVatInMoneyReceived(orgId, baseCurrency, range, branchId),
  ]);
  const moneyIn = collections.total;
  return {
    collections,
    moneyIn,
    refunds,
    moneyReceived: moneyIn - refunds,
    vatCollected,
    revenue: moneyIn - refunds - vatCollected,
    technicianCost,
    costOfGoods,
    expenses,
    bankCharges,
    ...profitFigures({ moneyIn, refunds, vatCollected, technicianCost, costOfGoods, expenses, bankCharges }),
  };
}

const MONEY = { amount: true, currency: true, exchangeRateToBase: true } as const;

/** Refund documents, and payments recorded with the refund kind. */
async function loadRefundsPaid(orgId: string, baseCurrency: string, range: DateRange, branchId?: string | null): Promise<number> {
  const branch = branchId ? { branchId } : {};
  const [refunds, refundPayments] = await Promise.all([
    prisma.refund.findMany({ where: { orgId, ...branch, refundedAt: dateWhere(range) }, select: MONEY }),
    prisma.payment.findMany({ where: { orgId, ...branch, ...OUTGOING_PAYMENT, receivedAt: dateWhere(range) }, select: MONEY }),
  ]);
  return [...refunds, ...refundPayments].reduce((sum, row) => sum + rowToBase(row, baseCurrency), 0);
}

/**
 * Expenses as they are paid (owner 2026-12-08, finding 29): each part payment
 * in the period it was paid, at its expense's rate; an expense recorded as
 * paid with no payments of its own counts whole on the day it was paid.
 */
/**
 * Each payment on an expense, in base currency, dated when it was paid
 * (finding 29). An expense settled without payment rows of its own counts
 * once, on its paid date.
 */
export async function loadExpensePaymentEvents(
  orgId: string,
  baseCurrency: string,
  range: DateRange,
  branchId?: string | null,
): Promise<{ at: Date; amount: number; category: string }[]> {
  const branch = branchId ? { branchId } : {};
  const when = dateWhere(range);
  const [payments, paidOnRecord] = await Promise.all([
    prisma.expensePayment.findMany({
      where: { orgId, ...branch, paidAt: when },
      select: { amount: true, paidAt: true, expense: { select: { currency: true, exchangeRateToBase: true, category: true } } },
    }),
    prisma.expense.findMany({
      where: { orgId, ...branch, paidAt: when, payments: { none: {} } },
      select: { ...MONEY, paidAt: true, category: true },
    }),
  ]);
  return [
    ...payments.map((p) => ({
      at: p.paidAt,
      category: p.expense.category,
      amount: rowToBase({ amount: p.amount, currency: p.expense.currency, exchangeRateToBase: p.expense.exchangeRateToBase }, baseCurrency),
    })),
    ...paidOnRecord.map((row) => ({ at: row.paidAt as Date, category: row.category, amount: rowToBase(row, baseCurrency) })),
  ];
}

export async function loadExpensesPaid(orgId: string, baseCurrency: string, range: DateRange, branchId?: string | null): Promise<number> {
  const events = await loadExpensePaymentEvents(orgId, baseCurrency, range, branchId);
  return events.reduce((sum, e) => sum + e.amount, 0);
}

/** Transfer charges on supplier payments, already in base currency, when paid (finding 20). */
async function loadBankCharges(orgId: string, range: DateRange, branchId?: string | null): Promise<number> {
  const agg = await prisma.supplierPayment.aggregate({
    where: { orgId, ...(branchId ? { branchId } : {}), paidAt: dateWhere(range), feeAmount: { gt: 0 } },
    _sum: { feeAmount: true },
  });
  return agg._sum.feeAmount ?? 0;
}

/**
 * What external repairs cost in the period. Payouts count when they were
 * paid. Jobs marked paid before payouts were recorded as rows of their own
 * have none, and count their full cost on the date they were marked. Job
 * costs and payouts are kept in base currency.
 */
export async function loadTechnicianCost(orgId: string, range: DateRange, branchId?: string | null): Promise<number> {
  const branch = branchId ? { branchId } : {};
  const [payouts, markedWithoutPayouts] = await Promise.all([
    // A payout has no branch of its own: it is its job's.
    prisma.technicianPayout.aggregate({ where: { orgId, ...(branchId ? { job: { branchId } } : {}), paidAt: dateWhere(range) }, _sum: { amount: true } }),
    prisma.job.findMany({
      where: { orgId, ...branch, externalPaid: true, externalPaidAt: dateWhere(range), technicianPayouts: { none: {} } },
      select: { externalTechFee: true, externalTechBill: true },
    }),
  ]);
  const marked = markedWithoutPayouts.reduce((sum, job) => sum + resolveTechCost(job.externalTechFee, job.externalTechBill), 0);
  return (payouts._sum.amount ?? 0) + marked;
}

/**
 * Cost of goods sold for product sales PAID in the range: POS sale items plus
 * product invoice lines, less what came back on credit notes. Matches the
 * cash basis of the profit figure (revenue is counted when paid).
 *
 * Computed from documents; it never posts to the ledger, which recognises
 * stock cost when a supplier is paid.
 */
export async function loadCostOfGoodsSold(orgId: string, range: DateRange, branchId?: string | null): Promise<number> {
  const events = await loadCostOfGoodsEvents(orgId, range, { branchId });
  return Math.max(0, events.reduce((sum, event) => sum + event.cost, 0));
}

/**
 * Every part fitted on a repair, at the cost it left stock at, counted when
 * the repair's invoice is paid (owner 2026-12-08, finding 52). Parts taken back
 * off the job (stock in, tagged with the job) come off at the same cost.
 * Movements from before the cost was recorded fall back to today's cost.
 */
async function repairPartEvents(
  orgId: string,
  window: ReturnType<typeof dateWhere>,
  branch: { branchId?: string },
): Promise<CostOfGoodsEvent[]> {
  const invoices = await prisma.invoice.findMany({
    where: { orgId, invoiceType: "REPAIR", status: { not: "VOID" }, costOfGoodsAt: window, jobId: { not: null }, ...branch },
    select: { jobId: true, costOfGoodsAt: true },
  });
  if (!invoices.length) return [];
  const countedAt = new Map<string, Date>();
  for (const i of invoices) if (i.jobId && i.costOfGoodsAt && !countedAt.has(i.jobId)) countedAt.set(i.jobId, i.costOfGoodsAt);
  const moves = await prisma.partStockTransaction.findMany({
    where: { orgId, jobId: { in: [...countedAt.keys()] }, type: { in: ["OUT", "IN"] } },
    select: { jobId: true, type: true, quantity: true, unitCost: true, part: { select: { unitCost: true } } },
  });
  const events: CostOfGoodsEvent[] = [];
  for (const m of moves) {
    const at = m.jobId ? countedAt.get(m.jobId) : undefined;
    if (!at) continue;
    const cost = Math.abs(m.quantity) * (m.unitCost ?? m.part?.unitCost ?? 0);
    events.push({ at, cost: m.type === "OUT" ? cost : -cost });
  }
  return events;
}

/** One sale, invoice or return, with the cost it adds to (or takes off) cost of goods sold. */
export type CostOfGoodsEvent = { at: Date; cost: number };

/**
 * The events behind cost of goods sold, dated, so a caller can bucket them by
 * month. Cost per base unit is the line's `costAtSale` snapshot, falling back
 * to the product's live `unitCost` for lines created before the snapshot
 * existed; sale-unit quantities are converted to base units with the line's
 * `saleUomFactor` (falling back to the product's). Returns are negative.
 *
 * `salesOnly` leaves out repair invoices and the credit notes on them: the
 * sales channel of the dashboard.
 */
export async function loadCostOfGoodsEvents(orgId: string, range: DateRange, options: { salesOnly?: boolean; branchId?: string | null } = {}): Promise<CostOfGoodsEvent[]> {
  const window = dateWhere(range);
  // Only this branch's sales, invoices and returns (ADR-012).
  const branch = options.branchId ? { branchId: options.branchId } : {};
  const notRepair = options.salesOnly ? { invoiceType: { not: "REPAIR" as const } } : {};
  const [saleItems, invoiceLines, returnedItems] = await Promise.all([
    // Returned sales still count: a credit note flips the sale to RETURNED or
    // PARTIALLY_RETURNED, and dropping it would lose its cost while its
    // revenue (summed from payments) stayed. What came back is taken off below.
    // Counted in the month it was first fully paid (`costOfGoodsAt`, never
    // cleared), so a later refund does not rewrite a closed month (finding 21).
    // A voided sale counts too: voiding returns its goods on a credit note,
    // which takes the cost off below (lib/commercial/void-sale.ts).
    prisma.saleItem.findMany({
      where: { partId: { not: null }, sale: { orgId, ...branch, costOfGoodsAt: window } },
      select: { quantity: true, saleUomFactor: true, costAtSale: true, part: { select: { unitCost: true, saleUomFactor: true } }, sale: { select: { costOfGoodsAt: true } } },
    }),
    // Repair invoices are costed from the parts fitted on the job (below), not
    // from their lines, which list a part only when the bill decomposes.
    prisma.invoiceLine.findMany({
      where: { orgId, sourceType: "Part", sourceId: { not: null }, invoice: { status: { not: "VOID" }, costOfGoodsAt: window, invoiceType: { not: "REPAIR" }, ...branch } },
      select: { quantity: true, saleUomFactor: true, costAtSale: true, sourceId: true, invoice: { select: { costOfGoodsAt: true } } },
    }),
    // Returned goods went back into stock, so their cost is no longer a cost
    // of goods sold: counted when they came back, never for a credit note
    // whose goods did not (owner 2026-12-08, finding 95).
    prisma.creditNoteItem.findMany({
      where: {
        partId: { not: null },
        creditNote: { orgId, ...branch, itemsReceivedBackAt: window, ...(options.salesOnly ? { OR: [{ saleId: { not: null } }, { invoice: notRepair }] } : {}) },
      },
      select: {
        partId: true, quantity: true, saleUomFactor: true,
        part: { select: { unitCost: true, saleUomFactor: true } },
        creditNote: { select: { itemsReceivedBackAt: true, saleId: true, invoiceId: true } },
      },
    }),
  ]);

  // What each returned product cost when it was sold, per base unit, from the
  // lines of the sale or invoice it came back from (finding 22). Today's cost
  // is used only where the original line has no snapshot.
  const soldCost = await loadSoldUnitCosts(orgId, returnedItems.map((r) => ({ partId: r.partId, saleId: r.creditNote.saleId, invoiceId: r.creditNote.invoiceId })));

  // Invoice lines link to a product by sourceId (no relation), so the live
  // cost is fetched only for the older lines with no snapshot.
  const missingCostPartIds = [...new Set(invoiceLines.filter((l) => l.costAtSale == null && l.sourceId).map((l) => l.sourceId as string))];
  const liveCostById = new Map<string, { unitCost: number | null; saleUomFactor: number | null }>();
  if (missingCostPartIds.length) {
    const parts = await prisma.part.findMany({ where: { id: { in: missingCostPartIds }, orgId }, select: { id: true, unitCost: true, saleUomFactor: true } });
    for (const p of parts) liveCostById.set(p.id, { unitCost: p.unitCost, saleUomFactor: p.saleUomFactor });
  }

  const events: CostOfGoodsEvent[] = [];
  if (!options.salesOnly) events.push(...(await repairPartEvents(orgId, window, branch)));
  for (const it of saleItems) {
    if (!it.sale?.costOfGoodsAt) continue;
    const factor = it.saleUomFactor ?? it.part?.saleUomFactor ?? 1;
    events.push({ at: it.sale.costOfGoodsAt, cost: it.quantity * factor * (it.costAtSale ?? it.part?.unitCost ?? 0) });
  }
  for (const l of invoiceLines) {
    if (!l.invoice?.costOfGoodsAt) continue;
    const live = l.sourceId ? liveCostById.get(l.sourceId) : undefined;
    const factor = l.saleUomFactor ?? live?.saleUomFactor ?? 1;
    events.push({ at: l.invoice.costOfGoodsAt, cost: l.quantity * factor * (l.costAtSale ?? live?.unitCost ?? 0) });
  }
  for (const r of returnedItems) {
    const factor = r.saleUomFactor ?? r.part?.saleUomFactor ?? 1;
    const parent = r.creditNote.saleId ? `sale:${r.creditNote.saleId}` : r.creditNote.invoiceId ? `invoice:${r.creditNote.invoiceId}` : "";
    const unitCost = (r.partId ? soldCost.get(`${parent}|${r.partId}`) : undefined) ?? r.part?.unitCost ?? 0;
    if (!r.creditNote.itemsReceivedBackAt) continue;
    events.push({ at: r.creditNote.itemsReceivedBackAt, cost: -(r.quantity * factor * unitCost) });
  }
  return events;
}

/**
 * The cost per base unit each product had when it was sold on these sales and
 * invoices: the quantity-weighted `costAtSale` of its lines. Keyed
 * "sale:<id>|<partId>" or "invoice:<id>|<partId>"; a product whose lines have
 * no snapshot is left out, and its caller falls back to today's cost.
 */
async function loadSoldUnitCosts(
  orgId: string,
  returns: { partId: string | null; saleId: string | null; invoiceId: string | null }[],
): Promise<Map<string, number>> {
  const saleIds = [...new Set(returns.flatMap((r) => (r.saleId && r.partId ? [r.saleId] : [])))];
  const invoiceIds = [...new Set(returns.flatMap((r) => (!r.saleId && r.invoiceId && r.partId ? [r.invoiceId] : [])))];
  const [saleLines, invoiceLines] = await Promise.all([
    saleIds.length
      ? prisma.saleItem.findMany({
          where: { saleId: { in: saleIds }, sale: { orgId }, partId: { not: null }, costAtSale: { not: null } },
          select: { saleId: true, partId: true, quantity: true, saleUomFactor: true, costAtSale: true },
        })
      : Promise.resolve([]),
    invoiceIds.length
      ? prisma.invoiceLine.findMany({
          where: { orgId, invoiceId: { in: invoiceIds }, sourceType: "Part", sourceId: { not: null }, costAtSale: { not: null } },
          select: { invoiceId: true, sourceId: true, quantity: true, saleUomFactor: true, costAtSale: true },
        })
      : Promise.resolve([]),
  ]);
  const totals = new Map<string, { units: number; cost: number }>();
  const add = (key: string, units: number, unitCost: number) => {
    const t = totals.get(key) ?? { units: 0, cost: 0 };
    t.units += units;
    t.cost += units * unitCost;
    totals.set(key, t);
  };
  for (const l of saleLines) add(`sale:${l.saleId}|${l.partId}`, l.quantity * (l.saleUomFactor ?? 1), l.costAtSale ?? 0);
  for (const l of invoiceLines) add(`invoice:${l.invoiceId}|${l.sourceId}`, l.quantity * (l.saleUomFactor ?? 1), l.costAtSale ?? 0);
  const out = new Map<string, number>();
  for (const [key, t] of totals) if (t.units > 0) out.set(key, t.cost / t.units);
  return out;
}

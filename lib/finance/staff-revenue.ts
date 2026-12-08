import { InvoiceType } from "@prisma/client";

import { roundMoney, toBaseAmount } from "@/lib/currency";
import { CASH_IN_PAYMENT, OUTGOING_PAYMENT } from "@/lib/finance/payment-kinds";
import type { DateRange } from "@/lib/finance/reconciliation";
import { prisma, type Db } from "@/lib/prisma";

/**
 * Sales revenue is money received (owner decision, 2026-12-03, made the rule
 * for every screen on 2026-12-07): the money taken in a period, less what was
 * paid back, in base currency. Targets, Reports, the Sales dashboard and the
 * staff download all read this one function.
 *
 * - A repair counts when the client pays, once, whether or not the job has an
 *   invoice; a job's bill and its paid invoice are never both counted. It is
 *   credited to whoever booked the job.
 * - A till sale counts when it is paid, for whoever rang it up.
 * - Any other invoice counts for its salesperson (its creator on invoices
 *   raised before there was one).
 * - A refund comes off the same person's figure in the month it is paid out.
 * - An ADJUSTMENT payment is not money and is not counted.
 *
 * Money with no person to credit is in the totals and in no one's row.
 */

export type StaffRevenueRow = {
  userId: string;
  name: string;
  /** Money for repairs: payments on repair invoices, and paid jobs with no invoice. */
  repairs: number;
  /** Money for till sales. */
  pos: number;
  /** Money for any other invoice. */
  otherInvoices: number;
  total: number;
  /** Jobs and sales that money was received on. */
  jobs: number;
  sales: number;
};

export type MoneyReceived = {
  repairs: number;
  pos: number;
  otherInvoices: number;
  total: number;
  /** How many sales and invoices money was received on. */
  salesPaidOn: number;
  invoicesPaidOn: number;
  staff: StaffRevenueRow[];
};

type Person = { id: string; name: string } | null | undefined;
type Channel = "repairs" | "pos" | "otherInvoices";

const person = { select: { id: true, name: true } } as const;
/** What a payment or refund was for, and so whose figure it belongs to. */
const target = {
  saleId: true,
  invoiceId: true,
  sale: { select: { createdBy: person, currency: true, exchangeRateToBase: true } },
  invoice: { select: { invoiceType: true, jobId: true, job: { select: { createdBy: person } }, salesPerson: person, createdBy: person, currency: true, exchangeRateToBase: true } },
} as const;

type DocRate = { currency: string | null; exchangeRateToBase: number | null };
type Target = {
  saleId: string | null;
  invoiceId: string | null;
  sale: ({ createdBy: Person } & DocRate) | null;
  invoice: ({ invoiceType: InvoiceType; jobId: string | null; job: { createdBy: Person } | null; salesPerson: Person; createdBy: Person } & DocRate) | null;
};

/**
 * A payment or refund in base currency: at its own rate; an old foreign row
 * saved without one takes its document's rate when the document is in the
 * same currency (it counted as 0 before, finding 100). With neither it stays
 * unconvertible and counts 0, as toBaseAmount treats any rate-less row.
 */
export function moneyRowBase(
  row: { amount: number; currency: string | null; exchangeRateToBase: number | null },
  document: DocRate | null | undefined,
  baseCurrency: string,
): number {
  const own = Number(row.exchangeRateToBase);
  const rowCurrency = (row.currency || baseCurrency).toUpperCase();
  const sameDocCurrency = (document?.currency || baseCurrency).toUpperCase() === rowCurrency;
  const docRate = Number(document?.exchangeRateToBase);
  const rate = own > 0 ? own : sameDocCurrency && docRate > 0 ? docRate : null;
  return toBaseAmount({ amount: row.amount, currency: row.currency, baseCurrency, exchangeRateToBase: rate });
}

function creditFor(t: Target): { who: Person; channel: Channel } {
  if (t.saleId) return { who: t.sale?.createdBy, channel: "pos" };
  const inv = t.invoice;
  // A job's invoice counts for whoever booked the job; any other invoice for
  // its salesperson. The channel follows the invoice type, as cash collections do.
  const who = inv?.jobId ? inv.job?.createdBy : inv?.salesPerson ?? inv?.createdBy;
  return { who, channel: inv?.jobId || inv?.invoiceType === InvoiceType.REPAIR ? "repairs" : "otherInvoices" };
}

/** One piece of money in (or back out, negative) in base currency, with whom and what it is for. */
export type MoneyEvent = {
  at: Date;
  channel: Channel;
  amount: number;
  who: Person;
  jobId: string | null;
  saleId: string | null;
  invoiceId: string | null;
};

type MoneyParams = {
  orgId: string;
  baseCurrency: string;
  range: DateRange;
  /** Only this branch (ADR-012); leave out for the whole business. */
  branchId?: string | null;
  db?: Db;
};

/**
 * Every payment, refund and old paid job in the range, as money events: the
 * one reading of "money received" that the totals, the per-person rows and
 * the day or month series below are all added up from.
 */
export async function loadMoneyEvents(params: MoneyParams): Promise<MoneyEvent[]> {
  const { orgId, baseCurrency, range } = params;
  const db = params.db ?? prisma;
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const within = range.end ? { gte: range.start, lte: range.end } : { gte: range.start };

  const [payments, oldRefundPayments, refunds, paidJobsWithoutInvoice] = await Promise.all([
    db.payment.findMany({
      where: { orgId, ...branch, ...CASH_IN_PAYMENT, receivedAt: within },
      select: { amount: true, currency: true, exchangeRateToBase: true, receivedAt: true, ...target },
    }),
    // Refunds recorded as a payment of kind REFUND, before refunds had records of their own.
    db.payment.findMany({
      where: { orgId, ...branch, ...OUTGOING_PAYMENT, receivedAt: within },
      select: { amount: true, currency: true, exchangeRateToBase: true, receivedAt: true, ...target },
    }),
    db.refund.findMany({
      where: { orgId, ...branch, refundedAt: within },
      select: { amount: true, currency: true, exchangeRateToBase: true, refundedAt: true, ...target },
    }),
    // Jobs marked paid before invoices were issued for every repair.
    db.job.findMany({
      where: { orgId, ...branch, clientPaid: true, clientPaidAt: within, invoice: null },
      select: { id: true, clientBill: true, clientPaidAt: true, createdBy: person },
    }),
  ]);

  const base = (r: { amount: number; currency: string; exchangeRateToBase: number | null } & Target) =>
    moneyRowBase(r, r.saleId ? r.sale : r.invoice, baseCurrency);
  const event = (t: Target, at: Date, amount: number): MoneyEvent => {
    const { who, channel } = creditFor(t);
    return { at, channel, amount, who, jobId: t.invoice?.jobId ?? null, saleId: t.saleId, invoiceId: t.saleId ? null : t.invoiceId };
  };

  return [
    ...payments.map((p) => event(p, p.receivedAt, base(p))),
    ...oldRefundPayments.map((r) => event(r, r.receivedAt, -base(r))),
    ...refunds.map((r) => event(r, r.refundedAt, -base(r))),
    ...paidJobsWithoutInvoice.map((job) => ({
      at: job.clientPaidAt ?? range.start,
      channel: "repairs" as const,
      amount: job.clientBill ?? 0,
      who: job.createdBy,
      jobId: job.id,
      saleId: null,
      invoiceId: null,
    })),
  ];
}

export type MoneyTotals = { repairs: number; pos: number; otherInvoices: number; total: number };

/** Add money events up by channel, rounded to the currency. */
export function sumMoney(events: MoneyEvent[], baseCurrency: string): MoneyTotals {
  const t = { repairs: 0, pos: 0, otherInvoices: 0 };
  for (const e of events) t[e.channel] += e.amount;
  const money = (n: number) => roundMoney(n, baseCurrency);
  return { repairs: money(t.repairs), pos: money(t.pos), otherInvoices: money(t.otherInvoices), total: money(t.repairs + t.pos + t.otherInvoices) };
}

/**
 * Money received in a range, split into buckets: by day, by month, or any
 * other key. `bucketOf` returns null for an event that belongs to no bucket.
 */
export async function loadMoneyReceivedSeries(
  params: MoneyParams & { bucketOf: (at: Date) => string | null },
): Promise<Map<string, MoneyTotals>> {
  const events = await loadMoneyEvents(params);
  const grouped = new Map<string, MoneyEvent[]>();
  for (const e of events) {
    const key = params.bucketOf(e.at);
    if (key === null) continue;
    grouped.set(key, [...(grouped.get(key) ?? []), e]);
  }
  return new Map([...grouped].map(([key, list]) => [key, sumMoney(list, params.baseCurrency)]));
}

/**
 * The business's money received in a range: the figure behind every
 * "Revenue" and "Money in" on the dashboards, Reports, Finance and the
 * assistant (owner 2026-12-08: one rule everywhere).
 */
export async function loadMoneyReceived(params: MoneyParams): Promise<MoneyTotals> {
  return sumMoney(await loadMoneyEvents(params), params.baseCurrency);
}

/** `branchId` limits the money to one branch (ADR-012); leave it out for the whole business. */
export async function loadMoneyReceivedByStaff(params: MoneyParams): Promise<MoneyReceived> {
  const { baseCurrency } = params;
  const events = await loadMoneyEvents(params);

  const result: MoneyReceived = { repairs: 0, pos: 0, otherInvoices: 0, total: 0, salesPaidOn: 0, invoicesPaidOn: 0, staff: [] };
  const rows = new Map<string, StaffRevenueRow & { jobIds: Set<string>; saleIds: Set<string> }>();
  const sales = new Set<string>();
  const invoices = new Set<string>();

  for (const e of events) {
    if (e.amount > 0 && e.saleId) sales.add(e.saleId);
    else if (e.amount > 0 && e.invoiceId) invoices.add(e.invoiceId);
    result[e.channel] += e.amount;
    if (!e.who) continue;
    const row = rows.get(e.who.id) ?? { userId: e.who.id, name: e.who.name, repairs: 0, pos: 0, otherInvoices: 0, total: 0, jobs: 0, sales: 0, jobIds: new Set<string>(), saleIds: new Set<string>() };
    row[e.channel] += e.amount;
    if (e.amount > 0 && e.jobId) row.jobIds.add(e.jobId);
    if (e.amount > 0 && e.saleId) row.saleIds.add(e.saleId);
    rows.set(e.who.id, row);
  }

  const money = (n: number) => roundMoney(n, baseCurrency);
  result.repairs = money(result.repairs);
  result.pos = money(result.pos);
  result.otherInvoices = money(result.otherInvoices);
  result.total = money(result.repairs + result.pos + result.otherInvoices);
  result.salesPaidOn = sales.size;
  result.invoicesPaidOn = invoices.size;
  result.staff = [...rows.values()]
    .map(({ jobIds, saleIds, ...row }) => ({
      ...row,
      repairs: money(row.repairs),
      pos: money(row.pos),
      otherInvoices: money(row.otherInvoices),
      total: money(row.repairs + row.pos + row.otherInvoices),
      jobs: jobIds.size,
      sales: saleIds.size,
    }))
    .sort((a, b) => b.total - a.total);
  return result;
}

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
  sale: { select: { createdBy: person } },
  invoice: { select: { invoiceType: true, jobId: true, job: { select: { createdBy: person } }, salesPerson: person, createdBy: person } },
} as const;

type Target = {
  saleId: string | null;
  invoiceId: string | null;
  sale: { createdBy: Person } | null;
  invoice: { invoiceType: InvoiceType; jobId: string | null; job: { createdBy: Person } | null; salesPerson: Person; createdBy: Person } | null;
};

function creditFor(t: Target): { who: Person; channel: Channel } {
  if (t.saleId) return { who: t.sale?.createdBy, channel: "pos" };
  const inv = t.invoice;
  // A job's invoice counts for whoever booked the job; any other invoice for
  // its salesperson. The channel follows the invoice type, as cash collections do.
  const who = inv?.jobId ? inv.job?.createdBy : inv?.salesPerson ?? inv?.createdBy;
  return { who, channel: inv?.jobId || inv?.invoiceType === InvoiceType.REPAIR ? "repairs" : "otherInvoices" };
}

/** `branchId` limits the money to one branch (ADR-012); leave it out for the whole business. */
export async function loadMoneyReceivedByStaff(params: {
  orgId: string;
  baseCurrency: string;
  range: DateRange;
  branchId?: string | null;
  db?: Db;
}): Promise<MoneyReceived> {
  const { orgId, baseCurrency, range } = params;
  const db = params.db ?? prisma;
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const within = range.end ? { gte: range.start, lte: range.end } : { gte: range.start };

  const [payments, oldRefundPayments, refunds, paidJobsWithoutInvoice] = await Promise.all([
    db.payment.findMany({
      where: { orgId, ...branch, ...CASH_IN_PAYMENT, receivedAt: within },
      select: { amount: true, currency: true, exchangeRateToBase: true, ...target },
    }),
    // Refunds recorded as a payment of kind REFUND, before refunds had records of their own.
    db.payment.findMany({
      where: { orgId, ...branch, ...OUTGOING_PAYMENT, receivedAt: within },
      select: { amount: true, currency: true, exchangeRateToBase: true, ...target },
    }),
    db.refund.findMany({
      where: { orgId, ...branch, refundedAt: within },
      select: { amount: true, currency: true, exchangeRateToBase: true, ...target },
    }),
    // Jobs marked paid before invoices were issued for every repair.
    db.job.findMany({
      where: { orgId, ...branch, clientPaid: true, clientPaidAt: within, invoice: null },
      select: { id: true, clientBill: true, createdBy: person },
    }),
  ]);

  const result: MoneyReceived = { repairs: 0, pos: 0, otherInvoices: 0, total: 0, salesPaidOn: 0, invoicesPaidOn: 0, staff: [] };
  const rows = new Map<string, StaffRevenueRow & { jobIds: Set<string>; saleIds: Set<string> }>();
  const sales = new Set<string>();
  const invoices = new Set<string>();

  const credit = (who: Person, channel: Channel, amount: number, on: { jobId?: string | null; saleId?: string | null }) => {
    result[channel] += amount;
    if (!who) return;
    const row = rows.get(who.id) ?? { userId: who.id, name: who.name, repairs: 0, pos: 0, otherInvoices: 0, total: 0, jobs: 0, sales: 0, jobIds: new Set<string>(), saleIds: new Set<string>() };
    row[channel] += amount;
    if (amount > 0 && on.jobId) row.jobIds.add(on.jobId);
    if (amount > 0 && on.saleId) row.saleIds.add(on.saleId);
    rows.set(who.id, row);
  };
  const base = (r: { amount: number; currency: string; exchangeRateToBase: number | null }) =>
    toBaseAmount({ amount: r.amount, currency: r.currency, baseCurrency, exchangeRateToBase: r.exchangeRateToBase });

  for (const p of payments) {
    if (p.saleId) sales.add(p.saleId);
    else if (p.invoiceId) invoices.add(p.invoiceId);
    const { who, channel } = creditFor(p);
    credit(who, channel, base(p), { jobId: p.invoice?.jobId, saleId: p.saleId });
  }
  for (const r of [...oldRefundPayments, ...refunds]) {
    const { who, channel } = creditFor(r);
    credit(who, channel, -base(r), {});
  }
  for (const job of paidJobsWithoutInvoice) {
    credit(job.createdBy, "repairs", job.clientBill ?? 0, { jobId: job.id });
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

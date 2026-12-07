import { InvoiceType } from "@prisma/client";

import { toBaseAmount } from "@/lib/currency";
import { INCOMING_PAYMENT } from "@/lib/finance/payment-kinds";
import type { DateRange } from "@/lib/finance/reconciliation";
import { prisma } from "@/lib/prisma";

/**
 * Sales revenue is money received (owner decision, 2026-12-03): the payments
 * taken in a period, in base currency. A repair is counted when the client
 * pays, once, whether or not the job has an invoice; a job's bill and its
 * paid invoice are never both counted.
 *
 * The total agrees with `loadCashCollectionsByChannel` for the same range.
 * Money is credited to the member of staff who opened the sale or the job;
 * money with no such person is in the totals and in no one's row.
 */

export type StaffRevenueRow = {
  userId: string;
  name: string;
  /** Payments on repair invoices, and paid repair jobs that have no invoice. */
  repairs: number;
  /** Payments on point-of-sale sales. */
  pos: number;
  /** Payments on any other invoice. */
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

/** `branchId` limits the money to one branch (ADR-012); leave it out for the whole business. */
export async function loadMoneyReceivedByStaff(params: { orgId: string; baseCurrency: string; range: DateRange; branchId?: string | null }): Promise<MoneyReceived> {
  const { orgId, baseCurrency, range } = params;
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const within = range.end ? { gte: range.start, lte: range.end } : { gte: range.start };
  const person = { select: { id: true, name: true } } as const;

  const [payments, paidJobsWithoutInvoice] = await Promise.all([
    prisma.payment.findMany({
      where: { orgId, ...branch, ...INCOMING_PAYMENT, receivedAt: within },
      select: {
        amount: true,
        currency: true,
        exchangeRateToBase: true,
        saleId: true,
        invoiceId: true,
        sale: { select: { createdBy: person } },
        invoice: { select: { invoiceType: true, jobId: true, job: { select: { createdBy: person } } } },
      },
    }),
    // Jobs marked paid before invoices were issued for every repair.
    prisma.job.findMany({
      where: { orgId, ...branch, clientPaid: true, clientPaidAt: within, invoice: null },
      select: { id: true, clientBill: true, createdBy: person },
    }),
  ]);

  const result: MoneyReceived = { repairs: 0, pos: 0, otherInvoices: 0, total: 0, salesPaidOn: 0, invoicesPaidOn: 0, staff: [] };
  const rows = new Map<string, StaffRevenueRow & { jobIds: Set<string>; saleIds: Set<string> }>();
  const sales = new Set<string>();
  const invoices = new Set<string>();

  const credit = (who: Person, channel: "repairs" | "pos" | "otherInvoices", amount: number, on: { jobId?: string | null; saleId?: string | null }) => {
    result[channel] += amount;
    if (!who) return;
    const row = rows.get(who.id) ?? { userId: who.id, name: who.name, repairs: 0, pos: 0, otherInvoices: 0, total: 0, jobs: 0, sales: 0, jobIds: new Set<string>(), saleIds: new Set<string>() };
    row[channel] += amount;
    if (on.jobId) row.jobIds.add(on.jobId);
    if (on.saleId) row.saleIds.add(on.saleId);
    rows.set(who.id, row);
  };

  for (const payment of payments) {
    const amount = toBaseAmount({ amount: payment.amount, currency: payment.currency, baseCurrency, exchangeRateToBase: payment.exchangeRateToBase });
    if (payment.saleId) {
      sales.add(payment.saleId);
      credit(payment.sale?.createdBy, "pos", amount, { saleId: payment.saleId });
      continue;
    }
    if (payment.invoiceId) invoices.add(payment.invoiceId);
    const channel = payment.invoice?.invoiceType === InvoiceType.REPAIR ? "repairs" : "otherInvoices";
    credit(payment.invoice?.job?.createdBy, channel, amount, { jobId: payment.invoice?.jobId });
  }
  for (const job of paidJobsWithoutInvoice) {
    credit(job.createdBy, "repairs", job.clientBill ?? 0, { jobId: job.id });
  }

  result.total = result.repairs + result.pos + result.otherInvoices;
  result.salesPaidOn = sales.size;
  result.invoicesPaidOn = invoices.size;
  result.staff = [...rows.values()]
    .map(({ jobIds, saleIds, ...row }) => ({ ...row, total: row.repairs + row.pos + row.otherInvoices, jobs: jobIds.size, sales: saleIds.size }))
    .sort((a, b) => b.total - a.total);
  return result;
}

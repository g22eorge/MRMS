import { InvoiceType } from "@prisma/client";
import { INCOMING_PAYMENT } from "@/lib/finance/payment-kinds";

import { toBaseAmount } from "@/lib/currency";
import { prisma } from "@/lib/prisma";

export type DateRange = {
  start: Date;
  end?: Date;
};

function dateWhere(range: DateRange) {
  return range.end ? { gte: range.start, lte: range.end } : { gte: range.start };
}

function baseAmount(row: {
  amount: number;
  currency: string | null;
  exchangeRateToBase: number | null;
}, baseCurrency: string) {
  return toBaseAmount({
    amount: row.amount,
    currency: row.currency,
    baseCurrency,
    exchangeRateToBase: row.exchangeRateToBase,
  });
}

export async function loadCashCollectionsByChannel(params: {
  orgId: string;
  baseCurrency: string;
  range: DateRange;
}) {
  const payments = await prisma.payment.findMany({
    where: {
      orgId: params.orgId,
      ...INCOMING_PAYMENT,
      receivedAt: dateWhere(params.range),
    },
    select: {
      amount: true,
      currency: true,
      exchangeRateToBase: true,
      saleId: true,
      invoice: { select: { invoiceType: true } },
    },
  });

  const legacyRepairPayments = await prisma.job.findMany({
    where: {
      orgId: params.orgId,
      clientPaid: true,
      clientPaidAt: dateWhere(params.range),
    },
    select: {
      clientBill: true,
      invoice: { select: { id: true } },
    },
  });

  const channels = {
    repairs: 0,
    products: 0,
    merchandise: 0,
    service: 0,
    corporate: 0,
    unallocated: 0,
  };

  for (const payment of payments) {
    const amount = baseAmount(payment, params.baseCurrency);
    if (payment.saleId) {
      channels.products += amount;
    } else if (payment.invoice?.invoiceType === InvoiceType.REPAIR) {
      channels.repairs += amount;
    } else if (payment.invoice?.invoiceType === InvoiceType.MERCHANDISE) {
      channels.merchandise += amount;
    } else if (payment.invoice?.invoiceType === InvoiceType.SERVICE) {
      channels.service += amount;
    } else if (payment.invoice) {
      channels.corporate += amount;
    } else {
      channels.unallocated += amount;
    }
  }

  for (const job of legacyRepairPayments) {
    if (job.invoice) continue;
    channels.repairs += job.clientBill ?? 0;
  }

  const total = channels.repairs + channels.products + channels.merchandise + channels.service + channels.corporate + channels.unallocated;
  return { ...channels, total };
}

type ChannelTotals = { repairs: number; products: number; merchandise: number; service: number; corporate: number; unallocated: number; total: number };

function bucketchannels(
  payments: { amount: number; currency: string | null; exchangeRateToBase: number | null; saleId: string | null; receivedAt: Date | null; invoice: { invoiceType: string } | null }[],
  legacyJobs: { clientBill: number | null; clientPaidAt: Date | null; invoice: { id: string } | null }[],
  baseCurrency: string,
  range: { start: Date; end?: Date },
): ChannelTotals {
  const channels = { repairs: 0, products: 0, merchandise: 0, service: 0, corporate: 0, unallocated: 0 };
  const end = range.end ?? new Date(8640000000000000);
  for (const p of payments) {
    if (!p.receivedAt || p.receivedAt < range.start || p.receivedAt > end) continue;
    const amount = toBaseAmount({ amount: p.amount, currency: p.currency, baseCurrency, exchangeRateToBase: p.exchangeRateToBase });
    if (p.saleId) channels.products += amount;
    else if (p.invoice?.invoiceType === InvoiceType.REPAIR) channels.repairs += amount;
    else if (p.invoice?.invoiceType === InvoiceType.MERCHANDISE) channels.merchandise += amount;
    else if (p.invoice?.invoiceType === InvoiceType.SERVICE) channels.service += amount;
    else if (p.invoice) channels.corporate += amount;
    else channels.unallocated += amount;
  }
  for (const j of legacyJobs) {
    if (j.invoice || !j.clientPaidAt || j.clientPaidAt < range.start || j.clientPaidAt > end) continue;
    channels.repairs += j.clientBill ?? 0;
  }
  const total = channels.repairs + channels.products + channels.merchandise + channels.service + channels.corporate + channels.unallocated;
  return { ...channels, total };
}

/** Single wide fetch covering chartStart→today, bucketed per period in JS — 2 queries, not 2×N */
export type CashCollectionRows = {
  payments: Array<{ amount: number; currency: string | null; exchangeRateToBase: number | null; saleId: string | null; receivedAt: Date | null; invoice: { invoiceType: string } | null }>;
  legacyJobs: Array<{ clientBill: number | null; clientPaidAt: Date | null; invoice: { id: string } | null }>;
};

export async function loadCashCollectionRows(params: {
  orgId: string;
  start: Date;
}): Promise<CashCollectionRows> {
  const [payments, legacyJobs] = await Promise.all([
    prisma.payment.findMany({
      where: { orgId: params.orgId, ...INCOMING_PAYMENT, receivedAt: { gte: params.start } },
      select: { amount: true, currency: true, exchangeRateToBase: true, saleId: true, receivedAt: true, invoice: { select: { invoiceType: true } } },
    }),
    prisma.job.findMany({
      where: { orgId: params.orgId, clientPaid: true, clientPaidAt: { gte: params.start } },
      select: { clientBill: true, clientPaidAt: true, invoice: { select: { id: true } } },
    }),
  ]);
  return {
    payments: payments.map((p) => ({ ...p, invoice: p.invoice ? { invoiceType: p.invoice.invoiceType as string } : null })),
    legacyJobs: legacyJobs.map((j) => ({ ...j, invoice: j.invoice })),
  };
}

export function bucketCashCollections(
  rows: CashCollectionRows,
  baseCurrency: string,
  range: { start: Date; end?: Date },
): ChannelTotals {
  return bucketchannels(rows.payments, rows.legacyJobs, baseCurrency, range);
}

export type ExpenseRow = { amount: number; currency: string | null; exchangeRateToBase: number | null; paidAt: Date | null };

/** Single wide fetch for the cash-flow chart — bucketed per period in JS. */
export async function loadExpenseRows(params: {
  orgId: string;
  start: Date;
}): Promise<ExpenseRow[]> {
  return prisma.expense.findMany({
    where: { orgId: params.orgId, paidAt: { gte: params.start } },
    select: { amount: true, currency: true, exchangeRateToBase: true, paidAt: true },
  });
}

type MoneyGroupRow = { currency: string | null; rate: number | null; balance: number | null; n: number | bigint | null };

function toBaseGroups(rows: MoneyGroupRow[], baseCurrency: string): number {
  let total = 0;
  for (const row of rows) {
    total += baseAmount(
      { amount: Number(row.balance ?? 0), currency: row.currency, exchangeRateToBase: row.rate },
      baseCurrency,
    );
  }
  return total;
}

export function bucketExpenses(
  rows: ExpenseRow[],
  baseCurrency: string,
  range: { start: Date; end?: Date },
): number {
  const end = range.end ?? new Date(8640000000000000);
  let total = 0;
  for (const e of rows) {
    if (!e.paidAt || e.paidAt < range.start || e.paidAt > end) continue;
    total += baseAmount(e, baseCurrency);
  }
  return total;
}

/**
 * Open-bill balances as GROUP BY (currency, rate) rows — a handful of rows
 * instead of the full open-bill table. FX conversion stays per-group in JS,
 * so multi-currency books convert exactly as the row loop did.
 */
export async function loadBillBalances(params: {
  orgId: string;
  baseCurrency: string;
  now: Date;
  weekOut: Date;
}): Promise<{ total: number; overdue: number; overdueCount: number; dueWeekCount: number; count: number }> {
  const { orgId, baseCurrency, now, weekOut } = params;
  type BillRow = MoneyGroupRow & { overdue: number | null; overdueN: number | bigint | null; dueWeekN: number | bigint | null };
  const rows = await prisma.$queryRaw<BillRow[]>`
    SELECT currency, "exchangeRateToBase" AS rate,
      SUM("totalAmount" - "paidAmount") AS balance,
      COUNT(*) AS n,
      SUM(CASE WHEN "dueAt" < ${now} THEN "totalAmount" - "paidAmount" ELSE 0 END) AS overdue,
      COUNT(CASE WHEN "dueAt" < ${now} THEN 1 END) AS "overdueN",
      COUNT(CASE WHEN "dueAt" >= ${now} AND "dueAt" <= ${weekOut} THEN 1 END) AS "dueWeekN"
    FROM "SupplierBill"
    WHERE "orgId" = ${orgId} AND "status" IN ('POSTED', 'PART_PAID')
    GROUP BY currency, "exchangeRateToBase"`;
  return {
    total: toBaseGroups(rows, baseCurrency),
    overdue: toBaseGroups(rows.map((r) => ({ ...r, balance: r.overdue })), baseCurrency),
    overdueCount: rows.reduce((s, r) => s + Number(r.overdueN ?? 0), 0),
    dueWeekCount: rows.reduce((s, r) => s + Number(r.dueWeekN ?? 0), 0),
    count: rows.reduce((s, r) => s + Number(r.n ?? 0), 0),
  };
}

/** Open expenses (owed, not spent) as GROUP BY rows. */
export async function loadOpenExpenseTotals(params: {
  orgId: string;
  baseCurrency: string;
}): Promise<{ total: number; count: number }> {
  const rows = await prisma.$queryRaw<MoneyGroupRow[]>`
    SELECT currency, "exchangeRateToBase" AS rate,
      SUM(amount) AS balance, COUNT(*) AS n
    FROM "Expense"
    WHERE "orgId" = ${params.orgId} AND "paidAt" IS NULL
    GROUP BY currency, "exchangeRateToBase"`;
  return {
    total: toBaseGroups(rows, params.baseCurrency),
    count: rows.reduce((s, r) => s + Number(r.n ?? 0), 0),
  };
}

/** Overdue issued invoices as GROUP BY rows. */
export async function loadOverdueInvoiceTotals(params: {
  orgId: string;
  baseCurrency: string;
  now: Date;
}): Promise<{ total: number; count: number }> {
  // Owed is total - credited - net paid: credit notes are rows of their own and
  // never reduce totalAmount (lib/commercial/amount-owed).
  const rows = await prisma.$queryRaw<MoneyGroupRow[]>`
    SELECT currency, rate, SUM(GREATEST(bal, 0)) AS balance, COUNT(*) AS n
    FROM (
      SELECT i.currency, i."exchangeRateToBase" AS rate,
        i."totalAmount" - i."paidAmount"
          - COALESCE((SELECT SUM(cn."totalAmount") FROM "CreditNote" cn WHERE cn."invoiceId" = i.id), 0) AS bal
      FROM "Invoice" i
      WHERE i."orgId" = ${params.orgId} AND i."status" = 'ISSUED' AND i."dueDate" < ${params.now}
    ) t
    GROUP BY currency, rate`;
  return {
    total: toBaseGroups(rows, params.baseCurrency),
    count: rows.reduce((s, r) => s + Number(r.n ?? 0), 0),
  };
}
export async function loadCashCollectionsByChannelWide(params: {
  orgId: string;
  baseCurrency: string;
  mtdStart: Date;
  todayStart: Date;
  yesterdayStart: Date;
  yesterdayEnd: Date;
}): Promise<{ mtd: ChannelTotals; today: ChannelTotals; yesterday: ChannelTotals }> {
  const { orgId, baseCurrency, mtdStart, todayStart, yesterdayStart, yesterdayEnd } = params;
  const todayEnd = new Date(8640000000000000);

  const [payments, legacyJobs] = await Promise.all([
    prisma.payment.findMany({
      where: { orgId, ...INCOMING_PAYMENT, receivedAt: { gte: mtdStart } },
      select: { amount: true, currency: true, exchangeRateToBase: true, saleId: true, receivedAt: true, invoice: { select: { invoiceType: true } } },
    }),
    prisma.job.findMany({
      where: { orgId, clientPaid: true, clientPaidAt: { gte: mtdStart } },
      select: { clientBill: true, clientPaidAt: true, invoice: { select: { id: true } } },
    }),
  ]);

  // Re-type for bucketchannels signature
  const pRows = payments.map(p => ({ ...p, receivedAt: p.receivedAt as Date | null, invoice: p.invoice ? { invoiceType: p.invoice.invoiceType as string } : null }));
  const jRows = legacyJobs.map(j => ({ ...j, clientPaidAt: j.clientPaidAt as Date | null, invoice: j.invoice }));

  return {
    mtd:       bucketchannels(pRows, jRows, baseCurrency, { start: mtdStart }),
    today:     bucketchannels(pRows, jRows, baseCurrency, { start: todayStart, end: todayEnd }),
    yesterday: bucketchannels(pRows, jRows, baseCurrency, { start: yesterdayStart, end: yesterdayEnd }),
  };
}

export async function loadRefundsTotal(params: {
  orgId: string;
  baseCurrency: string;
  range: DateRange;
}) {
  const refunds = await prisma.refund.findMany({
    where: { orgId: params.orgId, refundedAt: dateWhere(params.range) },
    select: { amount: true, currency: true, exchangeRateToBase: true },
  });

  return refunds.reduce((sum, refund) => sum + baseAmount(refund, params.baseCurrency), 0);
}

export async function loadExpensesTotal(params: {
  orgId: string;
  baseCurrency: string;
  range: DateRange;
}) {
  const expenses = await prisma.expense.findMany({
    where: { orgId: params.orgId, paidAt: dateWhere(params.range) },
    select: { amount: true, currency: true, exchangeRateToBase: true },
  });

  return expenses.reduce((sum, expense) => sum + baseAmount(expense, params.baseCurrency), 0);
}

export async function loadReceivablesTotal(orgId: string) {
  // Aggregate outstanding balance + open count in the DB instead of loading every
  // non-void invoice/sale into JS on every dashboard render (this is a hot path).
  type Row = { balance: number | null; cnt: number | bigint | null };
  // Owed is total - credited - net paid. paidAmount is net of refunds and
  // totalAmount never shrinks on a return, so leaving the credit notes out read
  // every returned-and-refunded sale as owing the refund (lib/commercial/amount-owed).
  const [invRows, saleRows] = await Promise.all([
    prisma.$queryRaw<Row[]>`
      SELECT COALESCE(SUM(CASE WHEN bal > 0 THEN bal ELSE 0 END), 0) AS balance,
             COUNT(CASE WHEN bal > 0 THEN 1 END) AS cnt
      FROM (
        SELECT i."totalAmount" - i."paidAmount"
          - COALESCE((SELECT SUM(cn."totalAmount") FROM "CreditNote" cn WHERE cn."invoiceId" = i.id), 0) AS bal
        FROM "Invoice" i WHERE i."orgId" = ${orgId} AND i."status" != 'VOID'
      ) t`,
    prisma.$queryRaw<Row[]>`
      SELECT COALESCE(SUM(CASE WHEN bal > 0 THEN bal ELSE 0 END), 0) AS balance,
             COUNT(CASE WHEN bal > 0 THEN 1 END) AS cnt
      FROM (
        SELECT s."totalAmount" - s."paidAmount"
          - COALESCE((SELECT SUM(cn."totalAmount") FROM "CreditNote" cn WHERE cn."saleId" = s.id), 0) AS bal
        FROM "Sale" s WHERE s."orgId" = ${orgId} AND s."status" != 'VOID'
      ) t`,
  ]);

  const invoiceBalance = Number(invRows[0]?.balance ?? 0);
  const saleBalance = Number(saleRows[0]?.balance ?? 0);

  return {
    invoiceBalance,
    saleBalance,
    total: invoiceBalance + saleBalance,
    invoiceCount: Number(invRows[0]?.cnt ?? 0),
    saleCount: Number(saleRows[0]?.cnt ?? 0),
  };
}

export async function loadBilledTotals(params: {
  orgId: string;
  range: DateRange;
}) {
  const [invoices, sales] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        orgId: params.orgId,
        status: { not: "VOID" },
        issuedAt: dateWhere(params.range),
      },
      select: { totalAmount: true, invoiceType: true },
    }),
    prisma.sale.findMany({
      where: {
        orgId: params.orgId,
        status: { not: "VOID" },
        createdAt: dateWhere(params.range),
      },
      select: { totalAmount: true },
    }),
  ]);

  const repairs = invoices
    .filter((invoice) => invoice.invoiceType === InvoiceType.REPAIR)
    .reduce((sum, invoice) => sum + invoice.totalAmount, 0);
  const corporate = invoices
    .filter((invoice) => invoice.invoiceType !== InvoiceType.REPAIR)
    .reduce((sum, invoice) => sum + invoice.totalAmount, 0);
  const products = sales.reduce((sum, sale) => sum + sale.totalAmount, 0);

  return {
    repairs,
    products,
    corporate,
    total: repairs + products + corporate,
  };
}

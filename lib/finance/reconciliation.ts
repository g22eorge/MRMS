import { InvoiceType, Prisma } from "@prisma/client";
import { INCOMING_PAYMENT } from "@/lib/finance/payment-kinds";

import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed, type OwedDocument } from "@/lib/commercial/amount-owed";
import { roundMoney, toBaseAmount } from "@/lib/currency";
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
  /** Only this branch (ADR-012): set for a person limited to one. */
  branchId?: string | null;
}) {
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const payments = await prisma.payment.findMany({
    where: {
      orgId: params.orgId,
      ...branch,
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
      ...branch,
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
  /** Only this branch (ADR-012); leave out for the whole business. */
  branchId?: string | null;
}): Promise<CashCollectionRows> {
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const [payments, legacyJobs] = await Promise.all([
    prisma.payment.findMany({
      where: { orgId: params.orgId, ...branch, ...INCOMING_PAYMENT, receivedAt: { gte: params.start } },
      select: { amount: true, currency: true, exchangeRateToBase: true, saleId: true, receivedAt: true, invoice: { select: { invoiceType: true } } },
    }),
    prisma.job.findMany({
      where: { orgId: params.orgId, ...branch, clientPaid: true, clientPaidAt: { gte: params.start } },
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
  /** Only this branch (ADR-012); leave out for the whole business. */
  branchId?: string | null;
}): Promise<ExpenseRow[]> {
  return prisma.expense.findMany({
    where: { orgId: params.orgId, ...(params.branchId ? { branchId: params.branchId } : {}), paidAt: { gte: params.start } },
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
  /** Only this branch (ADR-012): set for a person limited to one. */
  branchId?: string | null;
}): Promise<{ total: number; overdue: number; overdueCount: number; dueWeekCount: number; count: number }> {
  const { orgId, baseCurrency, now, weekOut } = params;
  const branch = params.branchId ? Prisma.sql` AND "branchId" = ${params.branchId}` : Prisma.empty;
  type BillRow = MoneyGroupRow & { overdue: number | null; overdueN: number | bigint | null; dueWeekN: number | bigint | null };
  const rows = await prisma.$queryRaw<BillRow[]>`
    SELECT currency, "exchangeRateToBase" AS rate,
      SUM("totalAmount" - "paidAmount") AS balance,
      COUNT(*) AS n,
      SUM(CASE WHEN "dueAt" < ${now} THEN "totalAmount" - "paidAmount" ELSE 0 END) AS overdue,
      COUNT(CASE WHEN "dueAt" < ${now} THEN 1 END) AS "overdueN",
      COUNT(CASE WHEN "dueAt" >= ${now} AND "dueAt" <= ${weekOut} THEN 1 END) AS "dueWeekN"
    FROM "SupplierBill"
    WHERE "orgId" = ${orgId} AND "status" IN ('POSTED', 'PART_PAID')${branch}
    GROUP BY currency, "exchangeRateToBase"`;
  return {
    total: toBaseGroups(rows, baseCurrency),
    overdue: toBaseGroups(rows.map((r) => ({ ...r, balance: r.overdue })), baseCurrency),
    overdueCount: rows.reduce((s, r) => s + Number(r.overdueN ?? 0), 0),
    dueWeekCount: rows.reduce((s, r) => s + Number(r.dueWeekN ?? 0), 0),
    count: rows.reduce((s, r) => s + Number(r.n ?? 0), 0),
  };
}

/** Open expenses as GROUP BY rows: what is still owed, amount less paid so far. */
export async function loadOpenExpenseTotals(params: {
  orgId: string;
  baseCurrency: string;
  /** Only this branch (ADR-012): set for a person limited to one. */
  branchId?: string | null;
}): Promise<{ total: number; count: number }> {
  const branch = params.branchId ? Prisma.sql` AND "branchId" = ${params.branchId}` : Prisma.empty;
  const rows = await prisma.$queryRaw<MoneyGroupRow[]>`
    SELECT currency, "exchangeRateToBase" AS rate,
      SUM(GREATEST(amount - "paidAmount", 0)) AS balance, COUNT(*) AS n
    FROM "Expense"
    WHERE "orgId" = ${params.orgId} AND "paidAt" IS NULL${branch}
    GROUP BY currency, "exchangeRateToBase"`;
  return {
    total: toBaseGroups(rows, params.baseCurrency),
    count: rows.reduce((s, r) => s + Number(r.n ?? 0), 0),
  };
}

type OwedRow = OwedDocument & { id?: string };

/**
 * Sum what is owed, in base currency, over sale or invoice rows. Uses
 * documentOwed so the dashboards agree with every other screen.
 */
export function sumOwedBase(rows: readonly OwedDocument[], baseCurrency: string): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const row of rows) {
    const owed = documentOwed(row, baseCurrency).base.owed;
    if (owed > 0) {
      total += owed;
      count += 1;
    }
  }
  return { total: roundMoney(total, baseCurrency), count };
}

const OWED_ROW_SELECT = {
  id: true,
  totalAmount: true,
  paidAmount: true,
  currency: true,
  exchangeRateToBase: true,
  creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
} as const;

/**
 * Ids of invoices that may still owe something. The SQL only drops rows whose
 * base total is already covered by what was paid (credits can only lower what
 * is owed); documentOwed then does the exact sum. The rate rule mirrors
 * documentOwed: base-currency rows use 1, foreign rows their own rate, else 1.
 */
async function candidateInvoiceIds(params: {
  orgId: string;
  baseCurrency: string;
  overdueAt?: Date;
}): Promise<string[]> {
  const { orgId, baseCurrency, overdueAt } = params;
  const rows = overdueAt
    ? await prisma.$queryRaw<{ id: string }[]>`
        SELECT i.id FROM "Invoice" i
        WHERE i."orgId" = ${orgId} AND i."status" = 'ISSUED' AND i."dueDate" < ${overdueAt}
          AND i."totalAmount" * (CASE
                WHEN UPPER(COALESCE(NULLIF(TRIM(i.currency), ''), ${baseCurrency})) = UPPER(${baseCurrency}) THEN 1
                WHEN i."exchangeRateToBase" > 0 THEN i."exchangeRateToBase"
                ELSE 1 END) - i."paidAmount" > 0`
    : await prisma.$queryRaw<{ id: string }[]>`
        SELECT i.id FROM "Invoice" i
        WHERE i."orgId" = ${orgId} AND i."status" NOT IN ('VOID', 'DRAFT')
          AND i."totalAmount" * (CASE
                WHEN UPPER(COALESCE(NULLIF(TRIM(i.currency), ''), ${baseCurrency})) = UPPER(${baseCurrency}) THEN 1
                WHEN i."exchangeRateToBase" > 0 THEN i."exchangeRateToBase"
                ELSE 1 END) - i."paidAmount" > 0`;
  return rows.map((r) => r.id);
}

async function candidateSaleIds(params: { orgId: string; baseCurrency: string }): Promise<string[]> {
  const { orgId, baseCurrency } = params;
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM "Sale" s
    WHERE s."orgId" = ${orgId} AND s."status" != 'VOID'
      AND s."totalAmount" * (CASE
            WHEN UPPER(COALESCE(NULLIF(TRIM(s.currency), ''), ${baseCurrency})) = UPPER(${baseCurrency}) THEN 1
            WHEN s."exchangeRateToBase" > 0 THEN s."exchangeRateToBase"
            ELSE 1 END) - s."paidAmount" > 0`;
  return rows.map((r) => r.id);
}

async function loadOwedInvoices(params: { orgId: string; baseCurrency: string; overdueAt?: Date; branchId?: string | null }): Promise<OwedRow[]> {
  const ids = await candidateInvoiceIds(params);
  if (!ids.length) return [];
  return prisma.invoice.findMany({ where: { orgId: params.orgId, ...(params.branchId ? { branchId: params.branchId } : {}), id: { in: ids } }, select: OWED_ROW_SELECT });
}

async function loadOwedSales(params: { orgId: string; baseCurrency: string; branchId?: string | null }): Promise<OwedRow[]> {
  const ids = await candidateSaleIds(params);
  if (!ids.length) return [];
  return prisma.sale.findMany({ where: { orgId: params.orgId, ...(params.branchId ? { branchId: params.branchId } : {}), id: { in: ids } }, select: OWED_ROW_SELECT });
}

/** Overdue invoices: ISSUED, past due, with something still owed. Base currency. */
export async function loadOverdueInvoiceTotals(params: {
  orgId: string;
  baseCurrency: string;
  now: Date;
  /** Only this branch (ADR-012); leave out for the whole business. */
  branchId?: string | null;
}): Promise<{ total: number; count: number }> {
  const rows = await loadOwedInvoices({ orgId: params.orgId, baseCurrency: params.baseCurrency, overdueAt: params.now, branchId: params.branchId });
  return sumOwedBase(rows, params.baseCurrency);
}
export async function loadCashCollectionsByChannelWide(params: {
  orgId: string;
  baseCurrency: string;
  mtdStart: Date;
  todayStart: Date;
  yesterdayStart: Date;
  yesterdayEnd: Date;
  /** Only this branch (ADR-012); leave out for the whole business. */
  branchId?: string | null;
}): Promise<{ mtd: ChannelTotals; today: ChannelTotals; yesterday: ChannelTotals }> {
  const { orgId, baseCurrency, mtdStart, todayStart, yesterdayStart, yesterdayEnd } = params;
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const todayEnd = new Date(8640000000000000);

  const [payments, legacyJobs] = await Promise.all([
    prisma.payment.findMany({
      where: { orgId, ...branch, ...INCOMING_PAYMENT, receivedAt: { gte: mtdStart } },
      select: { amount: true, currency: true, exchangeRateToBase: true, saleId: true, receivedAt: true, invoice: { select: { invoiceType: true } } },
    }),
    prisma.job.findMany({
      where: { orgId, ...branch, clientPaid: true, clientPaidAt: { gte: mtdStart } },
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

/**
 * What customers owe, in base currency. Invoices count once issued (not DRAFT
 * or VOID); sales unless VOID.
 */
export async function loadReceivablesTotal(orgId: string, baseCurrency: string, branchId?: string | null) {
  const [invoices, sales] = await Promise.all([
    loadOwedInvoices({ orgId, baseCurrency, branchId }),
    loadOwedSales({ orgId, baseCurrency, branchId }),
  ]);
  const inv = sumOwedBase(invoices, baseCurrency);
  const sale = sumOwedBase(sales, baseCurrency);

  return {
    invoiceBalance: inv.total,
    saleBalance: sale.total,
    total: roundMoney(inv.total + sale.total, baseCurrency),
    invoiceCount: inv.count,
    saleCount: sale.count,
  };
}

export async function loadBilledTotals(params: {
  orgId: string;
  range: DateRange;
  /** Only this branch (ADR-012); leave out for the whole business. */
  branchId?: string | null;
}) {
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const [invoices, sales] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        orgId: params.orgId,
        ...branch,
        status: { not: "VOID" },
        issuedAt: dateWhere(params.range),
      },
      select: { totalAmount: true, invoiceType: true },
    }),
    prisma.sale.findMany({
      where: {
        orgId: params.orgId,
        ...branch,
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

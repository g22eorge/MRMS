import { JOURNAL_IN_BOOKS } from "@/lib/accounting/post";
import { normalizeCurrency, toBaseAmount } from "@/lib/currency";
import { periodExchangeDifference } from "@/lib/currency/settings";
import { CASH_IN_PAYMENT, OUTGOING_PAYMENT } from "@/lib/finance/payment-kinds";
import { loadPeriodFigures, loadTechnicianCost } from "@/lib/finance/period-figures";
import { prisma } from "@/lib/prisma";

/**
 * The figures behind the finance statements: profit and loss, trial balance,
 * balance sheet and cash flow.
 *
 * Each statement page and its spreadsheet download call the same loader here,
 * so the file holds the numbers on screen. The queries and the arithmetic
 * were inline in each page under app/(app)/finance/reports; they moved here
 * unchanged. (VAT already had its own: lib/finance/vat.ts.)
 */

type Range = { start: Date; end: Date };
type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";

/** Posted debits and credits per account, with the account's code, name and type. */
async function postedAccountSums(orgId: string, date: { gte?: Date; lte: Date }) {
  const [lineSums, accounts] = await Promise.all([
    prisma.journalLine.groupBy({
      by: ["accountId"],
      where: { journalEntry: { orgId, status: JOURNAL_IN_BOOKS, date } },
      _sum: { debit: true, credit: true },
    }),
    prisma.chartOfAccount.findMany({
      where: { orgId },
      select: { id: true, code: true, name: true, type: true },
    }),
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  return lineSums.flatMap((s) => {
    const account = accountById.get(s.accountId);
    if (!account) return [];
    return [{ accountId: s.accountId, debit: s._sum.debit ?? 0, credit: s._sum.credit ?? 0, account }];
  });
}

/**
 * What the books say is in each cash account (till 1010, mobile money 1020,
 * bank 1030), keyed by code: the balance an automatic bank account shows, so
 * the bank page and the balance sheet agree (finding 26).
 */
export async function loadCashLedgerBalances(orgId: string, asOf: Date = new Date()): Promise<Map<string, number>> {
  const lines = await postedAccountSums(orgId, { lte: asOf });
  const balances = new Map<string, number>();
  for (const l of lines) {
    if (!["1010", "1020", "1030"].includes(l.account.code)) continue;
    balances.set(l.account.code, (balances.get(l.account.code) ?? 0) + l.debit - l.credit);
  }
  return balances;
}

// ── Profit and loss ──────────────────────────────────────────────────────────

export type ProfitAndLossAccountRow = { code: string; name: string; amount: number; priorAmount: number };

export async function loadProfitAndLoss(params: {
  orgId: string;
  baseCurrency: string;
  period: { current: Range; prior: Range };
  /**
   * One branch's profit (ADR-012, finding 98). The ledger is kept for the
   * whole business, not per branch, so its account lines are left out.
   */
  branchId?: string | null;
}) {
  const { orgId, baseCurrency, period } = params;
  const branchId = params.branchId ?? null;
  const { start: from, end: to } = period.current;
  const { start: priorFrom, end: priorTo } = period.prior;

  // What exchange rates gained or lost on money received in the period.
  const fxDifference = await periodExchangeDifference(prisma, { orgId, baseCurrency, range: period.current, branchId });

  const noLines: Awaited<ReturnType<typeof postedAccountSums>> = [];
  const [figures, lines, priorLines] = await Promise.all([
    // The period's profit: the same figure as Reports and the finance home.
    loadPeriodFigures({ orgId, baseCurrency, range: period.current, branchId }),
    branchId ? noLines : postedAccountSums(orgId, { gte: from, lte: to }),
    branchId ? noLines : postedAccountSums(orgId, { gte: priorFrom, lte: priorTo }),
  ]);

  function buildRows(type: "REVENUE" | "EXPENSE"): ProfitAndLossAccountRow[] {
    const map = new Map<string, ProfitAndLossAccountRow>();
    for (const l of lines) {
      if (l.account.type !== type) continue;
      const net = type === "REVENUE" ? l.credit - l.debit : l.debit - l.credit;
      const row = map.get(l.accountId);
      if (row) row.amount += net;
      else map.set(l.accountId, { code: l.account.code, name: l.account.name, amount: net, priorAmount: 0 });
    }
    for (const l of priorLines) {
      if (l.account.type !== type) continue;
      const net = type === "REVENUE" ? l.credit - l.debit : l.debit - l.credit;
      const row = map.get(l.accountId);
      if (row) row.priorAmount += net;
      else map.set(l.accountId, { code: l.account.code, name: l.account.name, amount: 0, priorAmount: net });
    }
    return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
  }

  const revenues = buildRows("REVENUE");
  const expenses = buildRows("EXPENSE");

  const totalRevenue = revenues.reduce((s, r) => s + r.amount, 0);
  const totalExpense = expenses.reduce((s, e) => s + e.amount, 0);
  const netIncome = totalRevenue - totalExpense;
  const priorRevenue = revenues.reduce((s, r) => s + r.priorAmount, 0);
  const priorExpense = expenses.reduce((s, e) => s + e.priorAmount, 0);
  const priorNetIncome = priorRevenue - priorExpense;

  return {
    figures,
    fxDifference,
    revenues,
    expenses,
    totalRevenue,
    totalExpense,
    netIncome,
    priorRevenue,
    priorExpense,
    priorNetIncome,
    /** Whether any posted entry falls in the period. */
    hasData: lines.length > 0,
    /** False for one branch: the ledger covers the whole business. */
    ledgerShown: !branchId,
  };
}

// ── Trial balance ────────────────────────────────────────────────────────────

export type TrialBalanceRow = { code: string; name: string; type: AccountType; debit: number; credit: number };

/** A cumulative snapshot of all posted activity up to a date. */
export async function loadTrialBalance(params: { orgId: string; asOf: Date }) {
  const lines = await postedAccountSums(params.orgId, { lte: params.asOf });

  // Net each account, then place its balance in the natural column.
  const byAccount = new Map<string, { code: string; name: string; type: AccountType; net: number }>();
  for (const l of lines) {
    const net = l.debit - l.credit;
    const existing = byAccount.get(l.accountId);
    if (existing) existing.net += net;
    else byAccount.set(l.accountId, { code: l.account.code, name: l.account.name, type: l.account.type as AccountType, net });
  }

  const rows: TrialBalanceRow[] = [...byAccount.values()]
    .filter((a) => Math.abs(a.net) >= 0.01)
    .map((a) => ({
      code: a.code,
      name: a.name,
      type: a.type,
      debit: a.net > 0 ? a.net : 0,
      credit: a.net < 0 ? -a.net : 0,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  const totalDebit = rows.reduce((s, r) => s + r.debit, 0);
  const totalCredit = rows.reduce((s, r) => s + r.credit, 0);
  const difference = totalDebit - totalCredit;
  const balanced = Math.abs(difference) < 0.01;

  return { rows, totalDebit, totalCredit, difference, balanced };
}

// ── Balance sheet ────────────────────────────────────────────────────────────

export type BalanceSheetAccount = { code: string; name: string; balance: number };

export async function loadBalanceSheet(params: { orgId: string; asOf: Date }) {
  const lines = await postedAccountSums(params.orgId, { lte: params.asOf });

  function summarise(type: AccountType): BalanceSheetAccount[] {
    const map = new Map<string, BalanceSheetAccount>();
    for (const l of lines) {
      if (l.account.type !== type) continue;
      const normalDebit = type === "ASSET" || type === "EXPENSE";
      const net = normalDebit ? l.debit - l.credit : l.credit - l.debit;
      const existing = map.get(l.accountId);
      if (existing) existing.balance += net;
      else map.set(l.accountId, { code: l.account.code, name: l.account.name, balance: net });
    }
    return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
  }

  const assets = summarise("ASSET");
  const liabilities = summarise("LIABILITY");
  const equity = summarise("EQUITY");
  const revenues = summarise("REVENUE");
  const expenses = summarise("EXPENSE");

  const totalAssets = assets.reduce((s, a) => s + a.balance, 0);
  const totalLiabilities = liabilities.reduce((s, l) => s + l.balance, 0);
  const totalEquity = equity.reduce((s, e) => s + e.balance, 0);
  const retainedEarnings =
    revenues.reduce((s, r) => s + r.balance, 0) -
    expenses.reduce((s, e) => s + e.balance, 0);
  const totalEquityAndRetained = totalEquity + retainedEarnings;
  const totalLiabEquity = totalLiabilities + totalEquityAndRetained;
  const balanced = Math.abs(totalAssets - totalLiabEquity) < 0.01;

  return {
    assets,
    liabilities,
    equity,
    totalAssets,
    totalLiabilities,
    totalEquity,
    retainedEarnings,
    totalEquityAndRetained,
    totalLiabEquity,
    balanced,
    hasData: lines.length > 0,
  };
}

// ── Cash flow ────────────────────────────────────────────────────────────────

const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  RENT: "Rent",
  UTILITIES: "Utilities",
  SALARIES: "Salaries and wages",
  SUPPLIES: "Supplies",
  MARKETING: "Marketing",
  TRAVEL: "Travel",
  EQUIPMENT: "Equipment",
  MAINTENANCE: "Maintenance",
  TAXES: "Taxes and levies",
  OTHER: "Other",
};

/** An expense category in words, as the cash flow page and its download print it. */
export function expenseCategoryLabel(category: string): string {
  return EXPENSE_CATEGORY_LABELS[category] ?? category;
}

const MONEY = { amount: true, currency: true, exchangeRateToBase: true } as const;
const SUPPLIER_PAYMENT_MONEY = { ...MONEY, feeAmount: true, bill: { select: { exchangeRateToBase: true } } } as const;

/**
 * Money paid back to customers in a period. Refunds are recorded two ways: a
 * Refund row (documents side) and a REFUND-kind Payment (job Billing tab).
 */
async function loadRefundsOut(orgId: string, from: Date, to: Date, branch: { branchId?: string }) {
  const [refunds, refundPayments] = await Promise.all([
    prisma.refund.findMany({ where: { orgId, ...branch, refundedAt: { gte: from, lte: to } }, select: MONEY }),
    prisma.payment.findMany({ where: { orgId, ...branch, ...OUTGOING_PAYMENT, receivedAt: { gte: from, lte: to } }, select: MONEY }),
  ]);
  return [...refunds, ...refundPayments];
}

/**
 * Cash paid on expenses in a period, as it was paid: each part payment on its
 * own date, or the whole expense when it was recorded as paid with no payment
 * rows. Profit's rule (finding 97). Rows are already in base currency.
 */
async function expenseOutflows(orgId: string, baseCurrency: string, range: Range, branchId?: string | null) {
  const branch = branchId ? { branchId } : {};
  const when = { gte: range.start, lte: range.end };
  const [payments, paidOnRecord] = await Promise.all([
    prisma.expensePayment.findMany({
      where: { orgId, ...branch, paidAt: when },
      select: { amount: true, expense: { select: { currency: true, exchangeRateToBase: true, category: true } } },
    }),
    prisma.expense.findMany({
      where: { orgId, ...branch, paidAt: when, payments: { none: {} } },
      select: { ...MONEY, category: true },
    }),
  ]);
  const base = (row: { amount: number; currency: string; exchangeRateToBase: number | null }) =>
    toBaseAmount({ amount: row.amount, currency: normalizeCurrency(row.currency, baseCurrency), baseCurrency, exchangeRateToBase: row.exchangeRateToBase });
  return [
    ...payments.map((p) => ({ amount: base({ amount: p.amount, currency: p.expense.currency, exchangeRateToBase: p.expense.exchangeRateToBase }), currency: baseCurrency, exchangeRateToBase: null, category: p.expense.category })),
    ...paidOnRecord.map((e) => ({ amount: base(e), currency: baseCurrency, exchangeRateToBase: null, category: e.category })),
  ];
}

export async function loadCashFlow(params: {
  orgId: string;
  /** The org's own base currency: every line is converted into it. */
  baseCurrency: string;
  period: { current: Range; prior: Range };
  /**
   * Only this branch (ADR-012): customer payments, expenses, supplier
   * payments, technician payouts and refunds. Bank activity has no branch and
   * stays the whole business's (`bankIsWholeBusiness`).
   */
  branchId?: string | null;
}) {
  const { orgId, baseCurrency, period, branchId } = params;
  const { start: from, end: to } = period.current;
  const { start: priorFrom, end: priorTo } = period.prior;
  const branch = branchId ? { branchId } : {};

  function toBase(p: { amount: number; currency: string; exchangeRateToBase?: number | null }) {
    return toBaseAmount({
      amount: p.amount,
      currency: normalizeCurrency(p.currency, baseCurrency),
      baseCurrency,
      exchangeRateToBase: p.exchangeRateToBase ?? null,
    });
  }

  // A payment to a supplier with no rate of its own is converted with its
  // bill's rate, as its ledger entry was (lib/commercial/supplier-payments).
  function supplierPaymentBase(p: { amount: number; currency: string; exchangeRateToBase: number | null; bill: { exchangeRateToBase: number | null } | null }) {
    return toBase({ ...p, exchangeRateToBase: p.exchangeRateToBase ?? p.bill?.exchangeRateToBase ?? null });
  }

  const [
    invoicePayments,
    salePayments,
    expenses,
    supplierPayments,
    bankCreditsAgg,
    bankDebitsAgg,
    priorInvoicePayments,
    priorSalePayments,
    priorExpenses,
    priorSupplierPayments,
    bankAccountsCount,
    refundsOut,
    priorRefundsOut,
    technicianTotal,
    priorTechnicianTotal,
  ] = await Promise.all([
    prisma.payment.findMany({
      where: { orgId, ...branch, ...CASH_IN_PAYMENT, invoiceId: { not: null }, receivedAt: { gte: from, lte: to } },
      select: MONEY,
    }),
    prisma.payment.findMany({
      where: { orgId, ...branch, ...CASH_IN_PAYMENT, saleId: { not: null }, receivedAt: { gte: from, lte: to } },
      select: MONEY,
    }),
    expenseOutflows(orgId, baseCurrency, { start: from, end: to }, branchId),
    prisma.supplierPayment.findMany({
      where: { orgId, ...branch, paidAt: { gte: from, lte: to } },
      select: SUPPLIER_PAYMENT_MONEY,
    }),
    prisma.bankTransaction.aggregate({
      where: { orgId, type: "CREDIT", date: { gte: from, lte: to } },
      _sum: { amount: true },
    }),
    prisma.bankTransaction.aggregate({
      where: { orgId, type: "DEBIT", date: { gte: from, lte: to } },
      _sum: { amount: true },
    }),
    prisma.payment.findMany({
      where: { orgId, ...branch, ...CASH_IN_PAYMENT, invoiceId: { not: null }, receivedAt: { gte: priorFrom, lte: priorTo } },
      select: MONEY,
    }),
    prisma.payment.findMany({
      where: { orgId, ...branch, ...CASH_IN_PAYMENT, saleId: { not: null }, receivedAt: { gte: priorFrom, lte: priorTo } },
      select: MONEY,
    }),
    expenseOutflows(orgId, baseCurrency, { start: priorFrom, end: priorTo }, branchId),
    prisma.supplierPayment.findMany({
      where: { orgId, ...branch, paidAt: { gte: priorFrom, lte: priorTo } },
      select: SUPPLIER_PAYMENT_MONEY,
    }),
    prisma.bankAccount.count({ where: { orgId } }),
    loadRefundsOut(orgId, from, to, branch),
    loadRefundsOut(orgId, priorFrom, priorTo, branch),
    // Paid to external technicians: cash out, by the same rule as the profit figure.
    loadTechnicianCost(orgId, period.current, branchId),
    loadTechnicianCost(orgId, period.prior, branchId),
  ]);

  // ── Current period ─────────────────────────────────────────────────────────
  const invoicePaymentsTotal = invoicePayments.reduce((s, p) => s + toBase(p), 0);
  const salePaymentsTotal = salePayments.reduce((s, p) => s + toBase(p), 0);
  const totalInflow = invoicePaymentsTotal + salePaymentsTotal;

  const expensesTotal = expenses.reduce((s, e) => s + toBase(e), 0);
  // Converted, like every other line on this report. Summing p.amount raw
  // counted an AED 1,000 payment as 1,000 shillings — a plausible-looking number
  // that understated the outflow roughly 3,800-fold. Transfer charges are added
  // because they are cash that left the account, even though the ledger books
  // them as a finance cost rather than as cost of sales.
  const supplierPaymentsTotal = supplierPayments.reduce(
    (s, p) => s + supplierPaymentBase(p) + (p.feeAmount ?? 0), 0);
  const refundsTotal = refundsOut.reduce((s, r) => s + toBase(r), 0);
  const totalOutflow = expensesTotal + supplierPaymentsTotal + technicianTotal + refundsTotal;

  const netOperating = totalInflow - totalOutflow;
  const operatingMarginPct = totalInflow > 0 ? Math.round((netOperating / totalInflow) * 100) : 0;

  const bankCreditTotal = bankCreditsAgg._sum?.amount ?? 0;
  const bankDebitTotal = bankDebitsAgg._sum?.amount ?? 0;
  const netBank = bankCreditTotal - bankDebitTotal;

  // ── Prior period ───────────────────────────────────────────────────────────
  const priorInvoiceTotal = priorInvoicePayments.reduce((s, p) => s + toBase(p), 0);
  const priorSaleTotal = priorSalePayments.reduce((s, p) => s + toBase(p), 0);
  const priorExpensesTotal = priorExpenses.reduce((s, e) => s + toBase(e), 0);
  const priorSupplierTotal = priorSupplierPayments.reduce((s, p) => s + supplierPaymentBase(p) + (p.feeAmount ?? 0), 0);
  const priorInflow = [...priorInvoicePayments, ...priorSalePayments].reduce((s, p) => s + toBase(p), 0);
  const priorRefundsTotal = priorRefundsOut.reduce((s, r) => s + toBase(r), 0);
  const priorOutflow =
    priorExpenses.reduce((s, e) => s + toBase(e), 0) +
    priorSupplierPayments.reduce((s, p) => s + supplierPaymentBase(p) + (p.feeAmount ?? 0), 0) +
    priorTechnicianTotal +
    priorRefundsTotal;
  const priorNet = priorInflow - priorOutflow;

  // ── Expenses by category, largest first ────────────────────────────────────
  const expenseByCategory = expenses.reduce((acc, e) => {
    acc[e.category] = (acc[e.category] ?? 0) + toBase(e);
    return acc;
  }, {} as Record<string, number>);
  const topExpenseCategories = Object.entries(expenseByCategory)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8);

  return {
    invoicePaymentsTotal,
    salePaymentsTotal,
    totalInflow,
    expensesTotal,
    supplierPaymentsTotal,
    technicianTotal,
    refundsTotal,
    totalOutflow,
    netOperating,
    operatingMarginPct,
    bankAccountsCount,
    bankCreditTotal,
    bankDebitTotal,
    netBank,
    /** True when one branch is shown: the bank lines are still the whole business's. */
    bankIsWholeBusiness: Boolean(branchId),
    priorInvoiceTotal,
    priorSaleTotal,
    priorExpensesTotal,
    priorSupplierTotal,
    priorTechnicianTotal,
    priorRefundsTotal,
    priorInflow,
    priorOutflow,
    priorNet,
    topExpenseCategories,
  };
}

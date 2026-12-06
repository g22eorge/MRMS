
import Link from "next/link";
import { PrintReportButton } from "@/components/reports/PrintReportButton";
import { StatCards } from "@/components/ui/StatCards";
import { redirect } from "next/navigation";
import { requireOrgSession } from "@/lib/org-context";
import { INCOMING_PAYMENT, OUTGOING_PAYMENT } from "@/lib/finance/payment-kinds";
import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { formatMoney, formatMoneyCompact, toBaseAmount, normalizeCurrency } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { DataTable } from "@/components/ui/DataTable";
import { parsePeriodInt } from "@/lib/date-eat";
import { statementPeriod } from "@/lib/date-ranges";
import { loadTechnicianCost } from "@/lib/finance/period-figures";

export const dynamic = "force-dynamic";

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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

function pctChange(curr: number, prior: number): string | null {
  if (prior === 0) return curr > 0 ? "+∞" : null;
  const p = ((curr - prior) / Math.abs(prior)) * 100;
  return (p >= 0 ? "+" : "") + p.toFixed(1) + "%";
}

/**
 * Money paid back to customers in a period. Refunds are recorded two ways: a
 * Refund row (documents side) and a REFUND-kind Payment (job Billing tab).
 */
async function loadRefundsOut(orgId: string, from: Date, to: Date) {
  const select = { amount: true, currency: true, exchangeRateToBase: true } as const;
  const [refunds, refundPayments] = await Promise.all([
    prisma.refund.findMany({ where: { orgId, refundedAt: { gte: from, lte: to } }, select }),
    prisma.payment.findMany({ where: { orgId, ...OUTGOING_PAYMENT, receivedAt: { gte: from, lte: to } }, select }),
  ]);
  return [...refunds, ...refundPayments];
}

export default async function CashFlowPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  const db = orgDb(orgId);
  if (!can.viewFinancials(user)) redirect("/dashboard");

  const sp = await searchParams;
  // The org's own base currency: every line is converted into it.
  const currency = org.baseCurrency;
  const BASE_CURRENCY = org.baseCurrency;
  const now = new Date();
  const year = parsePeriodInt(sp.year, now.getFullYear());
  const month = parsePeriodInt(sp.month, now.getMonth() + 1);
  const mode = sp.mode === "ytd" ? "ytd" : "month";

  // The organisation's calendar, not the server's.
  const period = statementPeriod(year, month, mode, org.timezone);
  const { start: from, end: to } = period.current;
  const { start: priorFrom, end: priorTo } = period.prior;

  function toBase(p: { amount: number; currency: string; exchangeRateToBase?: number | null }) {
    return toBaseAmount({
      amount: p.amount,
      currency: normalizeCurrency(p.currency, BASE_CURRENCY),
      baseCurrency: BASE_CURRENCY,
      exchangeRateToBase: p.exchangeRateToBase ?? null,
    });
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
      where: { orgId, ...INCOMING_PAYMENT, invoiceId: { not: null }, receivedAt: { gte: from, lte: to } },
      select: { amount: true, currency: true, exchangeRateToBase: true, method: true },
    }),
    prisma.payment.findMany({
      where: { orgId, ...INCOMING_PAYMENT, saleId: { not: null }, receivedAt: { gte: from, lte: to } },
      select: { amount: true, currency: true, exchangeRateToBase: true, method: true },
    }),
    db.expense.findMany({
      where: { paidAt: { gte: from, lte: to } },
      select: { amount: true, currency: true, exchangeRateToBase: true, category: true },
    }),
    prisma.supplierPayment.findMany({
      where: { orgId, paidAt: { gte: from, lte: to } },
      select: { amount: true, currency: true, exchangeRateToBase: true, feeAmount: true },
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
      where: { orgId, ...INCOMING_PAYMENT, invoiceId: { not: null }, receivedAt: { gte: priorFrom, lte: priorTo } },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    }),
    prisma.payment.findMany({
      where: { orgId, ...INCOMING_PAYMENT, saleId: { not: null }, receivedAt: { gte: priorFrom, lte: priorTo } },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    }),
    db.expense.findMany({
      where: { paidAt: { gte: priorFrom, lte: priorTo } },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    }),
    prisma.supplierPayment.findMany({
      where: { orgId, paidAt: { gte: priorFrom, lte: priorTo } },
      select: { amount: true, currency: true, exchangeRateToBase: true, feeAmount: true },
    }),
    db.bankAccount.count(),
    loadRefundsOut(orgId, from, to),
    loadRefundsOut(orgId, priorFrom, priorTo),
    // Paid to external technicians: cash out, by the same rule as the profit figure.
    loadTechnicianCost(orgId, period.current),
    loadTechnicianCost(orgId, period.prior),
  ]);

  // ── Current period computations ────────────────────────────────────────────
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
    (s, p) => s + toBase(p) + (p.feeAmount ?? 0), 0);
  const refundsTotal = refundsOut.reduce((s, r) => s + toBase(r), 0);
  const totalOutflow = expensesTotal + supplierPaymentsTotal + technicianTotal + refundsTotal;

  const netOperating = totalInflow - totalOutflow;
  const operatingMarginPct = totalInflow > 0 ? Math.round((netOperating / totalInflow) * 100) : 0;

  const bankCreditTotal = bankCreditsAgg._sum?.amount ?? 0;
  const bankDebitTotal = bankDebitsAgg._sum?.amount ?? 0;
  const netBank = bankCreditTotal - bankDebitTotal;

  // ── Prior period ────────────────────────────────────────────────────────────
  const priorInflow = [...priorInvoicePayments, ...priorSalePayments].reduce((s, p) => s + toBase(p), 0);
  const priorRefundsTotal = priorRefundsOut.reduce((s, r) => s + toBase(r), 0);
  const priorOutflow =
    priorExpenses.reduce((s, e) => s + toBase(e), 0) +
    priorSupplierPayments.reduce((s, p) => s + toBase(p) + (p.feeAmount ?? 0), 0) +
    priorTechnicianTotal +
    priorRefundsTotal;
  const priorNet = priorInflow - priorOutflow;

  // ── Expense breakdown by category ──────────────────────────────────────────
  const expenseByCategory = expenses.reduce((acc, e) => {
    const cat = (e as { category: string }).category;
    acc[cat] = (acc[cat] ?? 0) + toBase(e);
    return acc;
  }, {} as Record<string, number>);
  const topExpenseCategories = Object.entries(expenseByCategory)
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8);

  // ── Period label ────────────────────────────────────────────────────────────
  const periodLabel = mode === "ytd"
    ? `Jan to ${MONTHS_SHORT[month - 1]} ${year}`
    : `${MONTHS_SHORT[month - 1]} ${year}`;
  const priorLabel = mode === "ytd"
    ? `Jan to ${MONTHS_SHORT[month - 1]} ${year - 1}`
    : `${MONTHS_SHORT[month === 1 ? 11 : month - 2]} ${month === 1 ? year - 1 : year}`;

  // Year / month selector arrays
  const yearOptions = Array.from({ length: 5 }, (_, i) => now.getFullYear() - i);
  const monthOptions = MONTHS_SHORT.map((m, i) => ({ label: m, value: i + 1 }));

  // ── Statement rows (for DataTable) ─────────────────────────────────────────
  const priorInvoiceTotal = priorInvoicePayments.reduce((s, p) => s + toBase(p), 0);
  const priorSaleTotal = priorSalePayments.reduce((s, p) => s + toBase(p), 0);
  const priorExpensesTotal = priorExpenses.reduce((s, e) => s + toBase(e), 0);
  const priorSupplierTotal = priorSupplierPayments.reduce((s, p) => s + toBase(p) + (p.feeAmount ?? 0), 0);

  const changeCell = (c: string | null, good: boolean) =>
    c ? (
      <span className={good ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>{c}</span>
    ) : (
      <span className="text-[var(--ink-muted)]">—</span>
    );

  const statementRows = [
    {
      id: "invoice-receipts",
      section: "Operating activities",
      label: <span className="block pl-4 text-sm text-[var(--ink)]">Repair invoice receipts</span>,
      current: <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(invoicePaymentsTotal, currency)}</span>,
      prior: <span className="tabular-nums text-[var(--ink-muted)]">{formatMoney(priorInvoiceTotal, currency)}</span>,
      change: (
        <span className="text-[0.8125rem]">
          {changeCell(pctChange(invoicePaymentsTotal, priorInvoiceTotal), invoicePaymentsTotal >= priorInvoiceTotal)}
        </span>
      ),
    },
    {
      id: "sale-receipts",
      label: <span className="block pl-4 text-sm text-[var(--ink)]">Point of Sale receipts</span>,
      current: <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(salePaymentsTotal, currency)}</span>,
      prior: <span className="tabular-nums text-[var(--ink-muted)]">{formatMoney(priorSaleTotal, currency)}</span>,
      change: (
        <span className="text-[0.8125rem]">
          {changeCell(pctChange(salePaymentsTotal, priorSaleTotal), salePaymentsTotal >= priorSaleTotal)}
        </span>
      ),
    },
    {
      id: "total-inflows",
      className: "border-t border-[var(--line)] bg-emerald-500/5 font-medium hover:bg-emerald-500/10",
      label: <span className="block pl-2 text-sm font-semibold text-[var(--ink)]">Total cash inflows</span>,
      current: <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(totalInflow, currency)}</span>,
      prior: <span className="font-semibold tabular-nums text-[var(--ink-muted)]">{formatMoney(priorInflow, currency)}</span>,
      change: (
        <span className="text-[0.8125rem] font-semibold">
          {changeCell(pctChange(totalInflow, priorInflow), totalInflow >= priorInflow)}
        </span>
      ),
    },
    {
      id: "expenses-paid",
      label: <span className="block pl-4 text-sm text-[var(--ink)]">Operating expenses paid</span>,
      current: <span className="font-semibold tabular-nums text-red-700 dark:text-red-400">({formatMoney(expensesTotal, currency)})</span>,
      prior: <span className="tabular-nums text-[var(--ink-muted)]">({formatMoney(priorExpensesTotal, currency)})</span>,
      change: (
        <span className="text-[0.8125rem]">
          {changeCell(pctChange(expensesTotal, priorExpensesTotal), expensesTotal <= priorExpensesTotal)}
        </span>
      ),
    },
    {
      id: "supplier-payments",
      label: <span className="block pl-4 text-sm text-[var(--ink)]">Supplier payments</span>,
      current: <span className="font-semibold tabular-nums text-red-700 dark:text-red-400">({formatMoney(supplierPaymentsTotal, currency)})</span>,
      prior: <span className="tabular-nums text-[var(--ink-muted)]">({formatMoney(priorSupplierTotal, currency)})</span>,
      change: <span className="text-[0.8125rem]">—</span>,
    },
    {
      id: "technician-payouts",
      label: <span className="block pl-4 text-sm text-[var(--ink)]">External technicians paid</span>,
      current: <span className="font-semibold tabular-nums text-red-700 dark:text-red-400">({formatMoney(technicianTotal, currency)})</span>,
      prior: <span className="tabular-nums text-[var(--ink-muted)]">({formatMoney(priorTechnicianTotal, currency)})</span>,
      change: <span className="text-[0.8125rem]">—</span>,
    },
    {
      id: "refunds-paid",
      label: <span className="block pl-4 text-sm text-[var(--ink)]">Refunds paid to customers</span>,
      current: <span className="font-semibold tabular-nums text-red-700 dark:text-red-400">({formatMoney(refundsTotal, currency)})</span>,
      prior: <span className="tabular-nums text-[var(--ink-muted)]">({formatMoney(priorRefundsTotal, currency)})</span>,
      change: <span className="text-[0.8125rem]">—</span>,
    },
    {
      id: "total-outflows",
      className: "border-t border-[var(--line)] bg-red-500/5 font-medium hover:bg-red-500/10",
      label: <span className="block pl-2 text-sm font-semibold text-[var(--ink)]">Total cash outflows</span>,
      current: <span className="font-bold tabular-nums text-red-700 dark:text-red-400">({formatMoney(totalOutflow, currency)})</span>,
      prior: <span className="font-semibold tabular-nums text-[var(--ink-muted)]">({formatMoney(priorOutflow, currency)})</span>,
      change: (
        <span className="text-[0.8125rem] font-semibold">
          {changeCell(pctChange(totalOutflow, priorOutflow), totalOutflow <= priorOutflow)}
        </span>
      ),
    },
    {
      id: "net-operating",
      className: `border-t-2 border-[var(--line)] ${netOperating >= 0 ? "bg-emerald-500/10" : "bg-red-500/10"}`,
      label: <span className="block text-sm font-bold text-[var(--ink)]">Net operating cash flow</span>,
      current: (
        <span className={`text-base font-bold tabular-nums ${netOperating >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`}>
          {netOperating >= 0 ? "+" : ""}{formatMoney(netOperating, currency)}
        </span>
      ),
      prior: (
        <span className="font-semibold tabular-nums text-[var(--ink-muted)]">
          {priorNet >= 0 ? "+" : ""}{formatMoney(priorNet, currency)}
        </span>
      ),
      change: (
        <span className="text-[0.8125rem] font-bold">
          {changeCell(pctChange(netOperating, priorNet), netOperating >= priorNet)}
        </span>
      ),
    },
    ...(bankAccountsCount > 0
      ? [
          {
            id: "bank-credits",
            section: "Bank activity (to check against the bank)",
            label: <span className="block pl-4 text-sm text-[var(--ink)]">Bank deposits / credits</span>,
            current: <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(bankCreditTotal, currency)}</span>,
            prior: <span className="text-[var(--ink-muted)]">—</span>,
            change: <span>—</span>,
          },
          {
            id: "bank-debits",
            label: <span className="block pl-4 text-sm text-[var(--ink)]">Bank withdrawals / debits</span>,
            current: <span className="font-semibold tabular-nums text-red-700 dark:text-red-400">({formatMoney(bankDebitTotal, currency)})</span>,
            prior: <span className="text-[var(--ink-muted)]">—</span>,
            change: <span>—</span>,
          },
          {
            id: "net-bank",
            className: "border-t border-[var(--line)] bg-[var(--panel-strong)]/50 font-medium",
            label: <span className="block pl-2 text-sm font-semibold text-[var(--ink)]">Net bank movement</span>,
            current: (
              <span className={`font-bold tabular-nums ${netBank >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>
                {netBank >= 0 ? "+" : ""}{formatMoney(netBank, currency)}
              </span>
            ),
            prior: null,
            change: null,
          },
        ]
      : []),
  ];

  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const selectClass = "min-h-10 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 text-[0.8125rem] text-[var(--ink)] sm:min-h-0 sm:py-1.5";
  const goodText = "text-emerald-700 dark:text-emerald-400";
  const badText = "text-red-700 dark:text-red-400";

  const inflowChange = pctChange(totalInflow, priorInflow);
  const outflowChange = pctChange(totalOutflow, priorOutflow);
  const netOperatingText = `${netOperating >= 0 ? "+" : ""}${formatMoneyCompact(netOperating, currency)}`;
  const netBankText = `${netBank >= 0 ? "+" : ""}${formatMoneyCompact(netBank, currency)}`;
  const bankAccountsText = `${bankAccountsCount} bank account${bankAccountsCount !== 1 ? "s" : ""}`;

  return (
    <div className="print-area space-y-4">
      {/* The section tabs name the page on screen; paper needs its own heading. */}
      <div className="hidden print:block">
        <p className="text-base font-bold text-[var(--ink)]">Cash flow</p>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">{periodLabel}</p>
      </div>

      {/* ── Toolbar: period on the left, Print on the right ─────────────── */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <form className="flex flex-wrap items-center gap-2" method="GET">
          <select name="mode" aria-label="Period" defaultValue={mode} className={selectClass}>
            <option value="month">Month</option>
            <option value="ytd">Year to date</option>
          </select>
          <select name="month" aria-label="Month" defaultValue={month} className={selectClass}>
            {monthOptions.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
          <select name="year" aria-label="Year" defaultValue={year} className={selectClass}>
            {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
          <button type="submit" className="min-h-10 rounded-lg bg-[var(--accent)] px-3.5 text-[0.8125rem] font-semibold text-black sm:min-h-0 sm:py-1.5">View</button>
        </form>
        <div className="ml-auto">
          <PrintReportButton label="Print" />
        </div>
      </div>

      {/* ── Headline figures (laptop) ───────────────────────────────────── */}
      <StatCards
        columns={4}
        cards={[
          {
            key: "in",
            label: "Money in",
            value: formatMoneyCompact(totalInflow, currency),
            sub: inflowChange ? `${inflowChange} vs ${priorLabel}` : "Nothing earlier to compare",
            tone: "good",
          },
          {
            key: "out",
            label: "Money out",
            value: formatMoneyCompact(totalOutflow, currency),
            sub: outflowChange ? `${outflowChange} vs ${priorLabel}` : "Nothing earlier to compare",
            tone: "neutral",
          },
          {
            key: "net",
            label: "Net cash flow",
            value: netOperatingText,
            sub: `${operatingMarginPct}% of money in`,
            tone: netOperating >= 0 ? "good" : "crit",
          },
          {
            key: "bank",
            label: "Net bank movement",
            value: netBankText,
            sub: bankAccountsText,
            tone: "neutral",
          },
        ]}
      />

      {/* ── The same figures for a phone and for paper ──────────────────── */}
      <section className={`${cardClass} lg:hidden`}>
        <div className={cardHeadClass}>{periodLabel}</div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-3">
          <div>
            <dt className="text-[0.75rem] text-[var(--ink-muted)]">Money in</dt>
            <dd className={`text-[0.9375rem] font-semibold tabular-nums ${goodText}`}>{formatMoneyCompact(totalInflow, currency)}</dd>
            <dd className="text-[0.75rem] text-[var(--ink-muted)]">
              {inflowChange ? (
                <span className={totalInflow >= priorInflow ? goodText : badText}>{inflowChange} vs {priorLabel}</span>
              ) : "Nothing earlier to compare"}
            </dd>
          </div>
          <div>
            <dt className="text-[0.75rem] text-[var(--ink-muted)]">Money out</dt>
            <dd className="text-[0.9375rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(totalOutflow, currency)}</dd>
            <dd className="text-[0.75rem] text-[var(--ink-muted)]">
              {outflowChange ? (
                <span className={totalOutflow <= priorOutflow ? goodText : badText}>{outflowChange} vs {priorLabel}</span>
              ) : "Nothing earlier to compare"}
            </dd>
          </div>
          <div>
            <dt className="text-[0.75rem] text-[var(--ink-muted)]">Net cash flow</dt>
            <dd className={`text-[0.9375rem] font-semibold tabular-nums ${netOperating >= 0 ? goodText : badText}`}>{netOperatingText}</dd>
            <dd className="text-[0.75rem] text-[var(--ink-muted)]">{operatingMarginPct}% of money in</dd>
          </div>
          <div>
            <dt className="text-[0.75rem] text-[var(--ink-muted)]">Net bank movement</dt>
            <dd className={`text-[0.9375rem] font-semibold tabular-nums ${netBank >= 0 ? goodText : "text-amber-700 dark:text-amber-400"}`}>{netBankText}</dd>
            <dd className="text-[0.75rem] text-[var(--ink-muted)]">{bankAccountsText}</dd>
          </div>
        </dl>
      </section>

      {/* ── Statement table: scrolls inside its own card on a narrow screen ── */}
      <section className={cardClass}>
        <div className={cardHeadClass}>Cash flow statement, {periodLabel}</div>
        <DataTable
          frameless
          noAutoCard
          dense
          rows={statementRows}
          getRowKey={(row) => row.id}
          renderSectionRow={(row) => row.section ?? null}
          rowClassName={(row) => row.className}
          columns={[
            {
              key: "lineItem",
              header: "Line",
              cell: (row) => row.label,
            },
            {
              key: "current",
              header: periodLabel,
              align: "right",
              className: "whitespace-nowrap tabular-nums",
              cell: (row) => row.current,
            },
            {
              key: "prior",
              header: priorLabel,
              align: "right",
              headerClassName: "hidden md:table-cell",
              className: "hidden md:table-cell whitespace-nowrap tabular-nums",
              cell: (row) => row.prior,
            },
            {
              key: "change",
              header: "Change",
              align: "right",
              headerClassName: "hidden md:table-cell",
              className: "hidden md:table-cell",
              cell: (row) => row.change,
            },
          ]}
        />
      </section>

      {/* ── Expense Breakdown ─────────────────────────────────────────────── */}
      {topExpenseCategories.length > 0 && (
        <section className={cardClass}>
          <div className={cardHeadClass}>Expenses by type, {periodLabel}</div>
          <div className="divide-y divide-[var(--line)]">
            {topExpenseCategories.map(([cat, amount]) => {
              return (
                <div key={cat} className="flex items-center gap-3 px-4 py-2.5 text-[0.8125rem]">
                  <span className="min-w-0 flex-1 text-[var(--ink)]">
                    {EXPENSE_CATEGORY_LABELS[cat] ?? cat}
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-right font-semibold tabular-nums text-[var(--ink)]">
                    {formatMoney(amount, currency)}
                  </span>
                  <span className="w-[36px] shrink-0 text-right text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                    {totalOutflow > 0 ? Math.round((amount / totalOutflow) * 100) : 0}%
                  </span>
                </div>
              );
            })}
            <div className="flex items-center justify-between gap-3 bg-[var(--panel-strong)]/50 px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">
              <span>Total expenses</span>
              <span className="whitespace-nowrap tabular-nums">{formatMoney(expensesTotal, currency)}</span>
            </div>
          </div>
        </section>
      )}

      {/* ── Summary, as a one-line strip ──────────────────────────────────── */}
      <div className={`rounded-xl border px-4 py-2.5 ${netOperating >= 0 ? "border-emerald-400/30 bg-emerald-500/10" : "border-red-400/30 bg-red-500/10"}`}>
        <p className={`text-[0.8125rem] font-medium ${netOperating >= 0 ? goodText : badText}`}>
          {netOperating >= 0
            ? `Cash positive: ${formatMoney(netOperating, currency)} more came in than went out during ${periodLabel}.`
            : `Cash deficit: ${formatMoney(Math.abs(netOperating), currency)} more was spent than received during ${periodLabel}. Review outflows.`}
        </p>
        {priorNet !== 0 && (
          <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
            The period before ({priorLabel}): {priorNet >= 0 ? "+" : ""}{formatMoney(priorNet, currency)}
          </p>
        )}
      </div>

      {/* ── Related pages, as one quiet line ────────────────────────────── */}
      <nav aria-label="Related pages" className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
        <Link
          href="/finance/reports"
          className="inline-flex min-h-10 items-center whitespace-nowrap font-medium underline-offset-2 transition-colors hover:text-[var(--ink)] hover:underline sm:min-h-0"
        >
          All reports
        </Link>
      </nav>
    </div>
  );
}


import { can } from "@/lib/permissions";
import { ReportPeriodPicker } from "@/components/finance/ReportPeriodPicker";
import { StatusSelect } from "@/components/shared/StatusFilter";
import Link from "next/link";
import { PrintReportButton } from "@/components/reports/PrintReportButton";
import { StatCards } from "@/components/ui/StatCards";
import { redirect } from "next/navigation";
import { requireOrgSession } from "@/lib/org-context";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { expenseCategoryLabel, loadCashFlow } from "@/lib/finance/statement-figures";
import { canAccessFinanceHub } from "@/lib/finance/routes";
import { DataTable } from "@/components/ui/DataTable";
import { parsePeriodInt } from "@/lib/date-eat";
import { statementPeriod } from "@/lib/date-ranges";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { joinSalaryCategory } from "@/lib/finance/salary-privacy";

export const dynamic = "force-dynamic";

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pctChange(curr: number, prior: number): string | null {
  if (prior === 0) return curr > 0 ? "+∞" : null;
  const p = ((curr - prior) / Math.abs(prior)) * 100;
  return (p >= 0 ? "+" : "") + p.toFixed(1) + "%";
}

export default async function CashFlowPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  if (!canAccessFinanceHub(user)) redirect("/dashboard");

  const sp = await searchParams;
  // The org's own base currency: every line is converted into it.
  const currency = org.baseCurrency;
  const now = new Date();
  const year = parsePeriodInt(sp.year, now.getFullYear());
  const month = parsePeriodInt(sp.month, now.getMonth() + 1);
  const mode = sp.mode === "ytd" ? "ytd" : "month";

  // The organisation's calendar, not the server's.
  const period = statementPeriod(year, month, mode, org.timezone);

  // ADR-012: someone limited to a branch sees that branch's cash flow; anyone
  // else every branch, or the one picked with ?branch=<id> (checked). Bank
  // activity has no branch, so it stays the whole business's and says so.
  const branchView = await resolveBranchView(orgId, user, sp.branch);

  // lib/finance/statement-figures, shared with the spreadsheet download.
  const {
    invoicePaymentsTotal, salePaymentsTotal, totalInflow,
    expensesTotal, supplierPaymentsTotal, technicianTotal, refundsTotal, totalOutflow,
    netOperating, operatingMarginPct,
    bankAccountsCount, bankCreditTotal, bankDebitTotal, netBank, bankIsWholeBusiness,
    priorInvoiceTotal, priorSaleTotal, priorExpensesTotal, priorSupplierTotal,
    priorTechnicianTotal, priorRefundsTotal, priorInflow, priorOutflow, priorNet,
    topExpenseCategories: categoryTotals,
  } = await loadCashFlow({ orgId, baseCurrency: currency, period, branchId: branchView.where.branchId });
  const topExpenseCategories = joinSalaryCategory(user, categoryTotals);
  const wholeBusinessWords = bankIsWholeBusiness ? ", whole business" : "";

  // ── Period label ────────────────────────────────────────────────────────────
  const periodLabel = mode === "ytd"
    ? `Jan to ${MONTHS_SHORT[month - 1]} ${year}`
    : `${MONTHS_SHORT[month - 1]} ${year}`;
  const priorLabel = mode === "ytd"
    ? `Jan to ${MONTHS_SHORT[month - 1]} ${year - 1}`
    : `${MONTHS_SHORT[month === 1 ? 11 : month - 2]} ${month === 1 ? year - 1 : year}`;

  // Year / month selector arrays
  const yearOptions = Array.from({ length: 5 }, (_, i) => now.getFullYear() - i);
  const cashFlowHref = (nextMode: "month" | "ytd") => {
    const p = new URLSearchParams({ mode: nextMode, month: String(month), year: String(year) });
    if (branchView.picked) p.set("branch", branchView.picked);
    return `/finance/reports/cash-flow?${p.toString()}`;
  };

  // ── Statement rows (for DataTable) ─────────────────────────────────────────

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
            section: bankIsWholeBusiness
              ? "Bank activity, whole business: bank accounts are not kept per branch"
              : "Bank activity (to check against the bank)",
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
  const goodText = "text-emerald-700 dark:text-emerald-400";
  const badText = "text-red-700 dark:text-red-400";

  const inflowChange = pctChange(totalInflow, priorInflow);
  const outflowChange = pctChange(totalOutflow, priorOutflow);
  const netOperatingText = `${netOperating >= 0 ? "+" : ""}${formatMoneyCompact(netOperating, currency)}`;
  const netBankText = `${netBank >= 0 ? "+" : ""}${formatMoneyCompact(netBank, currency)}`;
  const bankAccountsText = `${bankAccountsCount} bank account${bankAccountsCount !== 1 ? "s" : ""}${wholeBusinessWords}`;

  return (
    <div className="print-area space-y-4">
      {/* The section tabs name the page on screen; paper needs its own heading. */}
      <div className="hidden print:block">
        <p className="text-base font-bold text-[var(--ink)]">Cash flow</p>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">{periodLabel}</p>
        {branchView.branchName ? <p className="text-[0.8125rem] text-[var(--ink-muted)]">Branch: {branchView.branchName}</p> : null}
      </div>

      {/* ── Toolbar: period on the left, Print on the right ─────────────── */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ReportPeriodPicker path="/finance/reports/cash-flow" month={month} year={year} years={yearOptions} keep={{ mode, branch: branchView.picked }} />
          <StatusSelect
            label="Period"
            active={mode}
            options={[
              { key: "month", label: "Month", href: cashFlowHref("month") },
              { key: "ytd", label: "Year to date", href: cashFlowHref("ytd") },
            ]}
            className="!h-9 text-[0.8125rem] font-medium max-sm:!h-10"
          />
        </div>
        {branchView.showPicker ? (
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:order-last max-sm:basis-full" />
        ) : branchView.showLimitNote && branchView.branchName ? (
          <BranchNote name={branchView.branchName} />
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {can.exportData(user) ? <a
            href={`/api/finance/statements/export?type=cash-flow&year=${year}&month=${month}&mode=${mode}${branchQuery(branchView)}`}
            className="inline-flex items-center rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
            title="Download these figures as a spreadsheet file"
          >
            Download
          </a> : null}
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
                    {expenseCategoryLabel(cat)}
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

export const dynamic = "force-dynamic";

import { startOfMonthIn } from "@/lib/date-ranges";
import { redirect } from "next/navigation";
import Link from "next/link";
import { can } from "@/lib/permissions";
import { requireOrgSession } from "@/lib/org-context";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { loadPayables } from "@/lib/finance/payables";
import { loadPeriodFigures } from "@/lib/finance/period-figures";
import {
  loadCashCollectionRows,
  bucketCashCollections,
  loadExpenseRows,
  bucketExpenses,
  loadReceivablesTotal,
  loadOverdueInvoiceTotals,
} from "@/lib/finance/reconciliation";
import { StatCards } from "@/components/ui/StatCards";

export default async function FinancePage() {
  const { user, orgId, org } = await requireOrgSession();
  if (!can.viewFinancials(user)) redirect("/dashboard");

  const now = new Date();
  const currency = org.baseCurrency;

  const tz = org.timezone;
  const monthStart    = startOfMonthIn(now, tz);
  const lastMonthStart = startOfMonthIn(now, tz, -1);
  const lastMonthEnd   = startOfMonthIn(now, tz);

  // One fetch per stream covers this month and last month, bucketed in JS.
  const wideStart = lastMonthStart;

  /* ── parallel data fetch ──────────────────────────────────────────────── */
  const [
    collectionRows,
    expenseRows,
    receivables,
    payables,
    overdueInvoicesAgg,
    monthFigures,
  ] = await Promise.all([
    loadCashCollectionRows({ orgId, start: wideStart }).catch(() => ({ payments: [], legacyJobs: [] })),
    loadExpenseRows({ orgId, start: wideStart }).catch(() => []),
    loadReceivablesTotal(orgId, currency).catch(() => ({ total: 0, invoiceBalance: 0, saleBalance: 0, invoiceCount: 0, saleCount: 0 })),


    // What is owed, in base currency: the same figures as the payables page.
    loadPayables(orgId, currency, now),
    loadOverdueInvoiceTotals({ orgId, baseCurrency: currency, now }).catch(() => ({ total: 0, count: 0 })),
    // This month's profit: the same figure as Reports and the P&L headline.
    loadPeriodFigures({ orgId, baseCurrency: currency, range: { start: monthStart } }),
  ]);

  /* ── derived values ───────────────────────────────────────────────────── */
  const collectionsMtd = bucketCashCollections(collectionRows, currency, { start: monthStart });
  const collectionsLastMonth = bucketCashCollections(collectionRows, currency, { start: lastMonthStart, end: lastMonthEnd }).total;
  const expensesTotal = bucketExpenses(expenseRows, currency, { start: monthStart });
  const revTotal  = collectionsMtd.total;
  const netMtd    = monthFigures.netProfit;
  // Everything taken off money in to reach the profit: technician cost, cost
  // of goods sold, expenses and refunds.
  const expTotal  = revTotal - netMtd;
  const revPct    = collectionsLastMonth > 0
    ? Math.round(((revTotal - collectionsLastMonth) / collectionsLastMonth) * 100)
    : null;


  /* ── payables + attention (base currency) ───────────────────────────────── */
  const overdueBillsBase = payables.bills.overdue;
  const overdueBillsCount = payables.bills.overdueCount;
  const dueWeekBills = payables.bills.dueWeekCount;
  const expensesBase = payables.expenses.total;
  const openExpensesCount = payables.expenses.count;
  const overdueInvoicesBase = overdueInvoicesAgg.total;
  const overdueInvoicesCount = overdueInvoicesAgg.count;
  const techDueBase = payables.technicians.total;
  const techDueCount = payables.technicians.count;
  const payablesBase = payables.total;

  type AttentionItem = { label: string; detail: string; href: string; tone: "red" | "amber" };
  const attentionItems: AttentionItem[] = [
    overdueBillsCount > 0 ? {
      label: `${overdueBillsCount} overdue bill${overdueBillsCount !== 1 ? "s" : ""}`,
      detail: `${formatMoneyCompact(overdueBillsBase, currency)} past due`,
      href: "/payables?section=bills",
      tone: "red",
    } : null,
    dueWeekBills > 0 ? {
      label: `${dueWeekBills} bill${dueWeekBills !== 1 ? "s" : ""} due within 7 days`,
      detail: "Maturing this week",
      href: "/payables?section=bills",
      tone: "amber",
    } : null,
    openExpensesCount > 0 ? {
      label: `${openExpensesCount} open expense${openExpensesCount !== 1 ? "s" : ""}`,
      detail: `${formatMoneyCompact(expensesBase, currency)} owed`,
      href: "/finance/expenses?status=unpaid",
      tone: "amber",
    } : null,
    overdueInvoicesCount > 0 ? {
      label: `${overdueInvoicesCount} overdue invoice${overdueInvoicesCount !== 1 ? "s" : ""}`,
      detail: `${formatMoneyCompact(overdueInvoicesBase, currency)} to chase`,
      href: "/documents/invoices",
      tone: "red",
    } : null,
    techDueCount > 0 ? {
      label: `${techDueCount} tech payout${techDueCount !== 1 ? "s" : ""} pending`,
      detail: `${formatMoneyCompact(techDueBase, currency)} to pay`,
      href: "/payables?section=tech",
      tone: "amber",
    } : null,
  ].filter((x): x is AttentionItem => x !== null);


  const revPctStr = revPct !== null ? `${revPct >= 0 ? "+" : "-"}${Math.abs(revPct)}% vs last month` : null;
  /** Money for the tight mobile strip — currency lives in the header line. */
  const compactAmount = (value: number) => formatMoneyCompact(value, currency).replace(`${currency} `, "");

  return (
    <div className="space-y-4 pb-24 lg:pb-8">

      {/* ══ MOBILE HEADER ══ */}
      <div className="space-y-3 lg:hidden">
        {/* The layout header already names the page ("Finance Hub"); a second
            heading under the tabs said it twice. */}
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          {now.toLocaleDateString("en-UG", { month: "long", year: "numeric" })} · amounts in {currency}
        </p>
        <div className="grid grid-cols-4 divide-x divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)]">
          {([
            { label: "In", value: compactAmount(revTotal) },
            { label: "Costs", value: compactAmount(expTotal) },
            { label: "Profit", value: compactAmount(netMtd) },
            { label: "Due", value: compactAmount(receivables.total) },
          ] as const).map(({ label, value }) => (
            <div key={label} className="min-w-0 px-1.5 py-3 text-center">
              <p className="truncate text-[1.0625rem] font-black leading-none tabular-nums text-[var(--ink)]">{value}</p>
              <p className="mt-1 text-[0.6875rem] text-[var(--ink-muted)]">{label}</p>
            </div>
          ))}
        </div>
      </div>

      {/* ══ DESKTOP HEADER: period on the left, related pages as one quiet line ══ */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <p className="hidden text-[0.8125rem] text-[var(--ink-muted)] lg:block">
          Cash position for {now.toLocaleDateString("en-UG", { month: "long", year: "numeric" })}
        </p>
        <nav aria-label="Finance pages" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-[var(--ink-muted)]">
          {([
            { label: "Collections", href: "/payout-followups" },
            { label: "Payables", href: "/payables" },
            { label: "Invoices", href: "/documents/invoices" },
            { label: "Cash flow", href: "/finance/reports/cash-flow" },
          ] as const).map(({ label, href }) => (
            <Link key={href} href={href} className="inline-flex min-h-10 items-center whitespace-nowrap font-medium underline-offset-2 transition-colors hover:text-[var(--ink)] hover:underline sm:min-h-0">
              {label}
            </Link>
          ))}
        </nav>
      </div>

      {/* ══ DESKTOP: KPI cards ══ */}
      <StatCards
        columns={5}
        cards={[
          {
            key: "in",
            label: "Money in this month",
            value: formatMoney(revTotal, currency),
            sub: revPctStr ?? "collections received",
            muted: revTotal === 0,
          },
          {
            key: "out",
            label: "Costs this month",
            value: formatMoney(expTotal, currency),
            sub: `${formatMoneyCompact(expensesTotal, currency)} expenses, ${formatMoneyCompact(monthFigures.costOfGoods, currency)} cost of goods`,
            muted: expTotal === 0,
          },
          {
            key: "net",
            label: "Profit this month",
            value: formatMoney(netMtd, currency),
            sub: "money in less costs, expenses and refunds",
            muted: netMtd === 0,
          },
          {
            key: "receivables",
            label: "Accounts receivable",
            value: formatMoney(receivables.total, currency),
            sub: `${receivables.invoiceCount + receivables.saleCount} open invoices`,
            muted: receivables.total === 0,
            href: "/documents/invoices",
          },
          {
            key: "payables",
            label: "Accounts payable",
            value: formatMoney(payablesBase, currency),
            sub: "bills + open expenses + tech",
            muted: payablesBase === 0,
            href: "/payables",
          },
        ]}
      />

      {/* ── Needs action ── */}
      {attentionItems.length > 0 ? (
        <section aria-label="Needs action" className="dc-card overflow-hidden">
          <p className="px-4 pt-2.5 text-[0.6875rem] font-semibold text-[var(--ink-muted)]">
            Needs action
          </p>
          <div className="mt-1 divide-y divide-[var(--line)]">
            {attentionItems.map((item) => (
              <Link key={item.label} href={item.href} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition hover:bg-[var(--panel-strong)]">
                <span className={`mt-0 h-1.5 w-1.5 shrink-0 rounded-full ${item.tone === "red" ? "bg-red-500" : "bg-amber-500"}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.8125rem] font-semibold text-[var(--ink)]">{item.label}</span>
                  <span className="block text-[0.75rem] text-[var(--ink-muted)]">{item.detail}</span>
                </span>
                <span className="shrink-0 text-[0.8125rem] font-bold text-[var(--ink-muted)]" aria-hidden></span>
              </Link>
            ))}
          </div>
        </section>
      ) : (
        <p className="text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">All clear: nothing overdue or owed.</p>
      )}

      {/* The "How clients paid" bar and the cash flow chart were here. The
          dashboard shows the split by channel and Reports has the Cash flow
          report, so this page keeps the five figures and what needs action. */}
      {/* Module navigation now lives in the finance hub tabs (shell), so the
          redundant launcher grid was removed — the overview stays focused on
          the numbers + what needs action. */}
    </div>
  );
}

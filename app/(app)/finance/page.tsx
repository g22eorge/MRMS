export const dynamic = "force-dynamic";

import { startOfMonthIn } from "@/lib/date-ranges";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { redirect } from "next/navigation";
import Link from "next/link";
import { pageAdmits } from "@/lib/nav/page-guards";
import { requireOrgSession } from "@/lib/org-context";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { loadPayables } from "@/lib/finance/payables";
import { loadPeriodFigures } from "@/lib/finance/period-figures";
import { loadMoneyReceivedSeries, type MoneyTotals } from "@/lib/finance/staff-revenue";
import {
  loadReceivablesTotal,
  loadOverdueInvoiceTotals,
} from "@/lib/finance/reconciliation";
import { StatCards } from "@/components/ui/StatCards";
import { canAccessAccountantFinance } from "@/lib/finance/routes";
import { loadBooksCheck } from "@/lib/finance/books-check";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { readFailed } from "@/lib/read-failed";
import { can } from "@/lib/permissions";

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);
  if (!pageAdmits("/finance", user)) redirect("/dashboard");

  // ADR-012: someone limited to a branch sees that branch's figures; anyone
  // else every branch, or the one picked with ?branch=<id> (checked). Every
  // figure here comes from records that carry a branch.
  const branchView = await resolveBranchView(orgId, user, (await searchParams).branch);
  const branchId = branchView.where.branchId;
  // A link to a list keeps the picked branch, so the list shows what was counted here.
  const withBranch = (href: string) => `${href}${branchQuery(branchView, href.includes("?") ? "&" : "?")}`;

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
    receivables,
    payables,
    overdueInvoicesAgg,
    monthFigures,
    booksCheck,
  ] = await Promise.all([
    // Money received, less refunds (owner 2026-12-08), this month and last.
    loadMoneyReceivedSeries({
      orgId,
      baseCurrency: currency,
      range: { start: wideStart },
      branchId,
      bucketOf: (at) => (at >= monthStart ? "this" : at < lastMonthEnd ? "last" : null),
    }).catch(() => new Map<string, MoneyTotals>()),
    loadReceivablesTotal(orgId, currency, branchId).catch(() => ({ total: 0, invoiceBalance: 0, saleBalance: 0, invoiceCount: 0, saleCount: 0 })),


    // What is owed, in base currency: the same figures as the payables page.
    loadPayables(orgId, currency, now, branchId, !can.viewSalaries(user)),
    loadOverdueInvoiceTotals({ orgId, baseCurrency: currency, now, branchId }).catch(() => ({ total: 0, count: 0 })),
    // This month's profit: the same figure as Reports and the P&L headline.
    loadPeriodFigures({ orgId, baseCurrency: currency, range: { start: monthStart }, branchId }),
    // Whole-org: the books are not split by branch. A failure hides the note
    // rather than the page.
    canAccessAccountantFinance(user)
      ? loadBooksCheck({ orgId, baseCurrency: currency, zone: tz, now, formatMoney: (n) => formatMoney(n, currency) }).catch(readFailed("(app)/finance/page.tsx", null))
      : Promise.resolve(null),
  ]);

  /* ── derived values ───────────────────────────────────────────────────── */
  const collectionsMtd = collectionRows.get("this") ?? { repairs: 0, pos: 0, otherInvoices: 0, total: 0 };
  const collectionsLastMonth = collectionRows.get("last")?.total ?? 0;
  const expensesTotal = monthFigures.expenses;
  const revTotal  = collectionsMtd.total;
  const netMtd    = monthFigures.netProfit;
  // Everything taken off money in (already less refunds) to reach the
  // profit: technician cost, cost of goods sold, expenses and bank charges.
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
      href: withBranch("/payables?section=bills"),
      tone: "red",
    } : null,
    dueWeekBills > 0 ? {
      label: `${dueWeekBills} bill${dueWeekBills !== 1 ? "s" : ""} due within 7 days`,
      detail: "Coming due this week",
      href: withBranch("/payables?section=bills"),
      tone: "amber",
    } : null,
    openExpensesCount > 0 ? {
      label: `${openExpensesCount} unpaid expense${openExpensesCount !== 1 ? "s" : ""}`,
      detail: `${formatMoneyCompact(expensesBase, currency)} owed`,
      href: withBranch("/finance/expenses?status=unpaid"),
      tone: "amber",
    } : null,
    overdueInvoicesCount > 0 ? {
      label: `${overdueInvoicesCount} overdue invoice${overdueInvoicesCount !== 1 ? "s" : ""}`,
      detail: `${formatMoneyCompact(overdueInvoicesBase, currency)} to chase`,
      href: withBranch("/documents/invoices"),
      tone: "red",
    } : null,
    techDueCount > 0 ? {
      label: `${techDueCount} technician payout${techDueCount !== 1 ? "s" : ""} waiting`,
      detail: `${formatMoneyCompact(techDueBase, currency)} to pay`,
      href: withBranch("/payables?section=tech"),
      tone: "amber",
    } : null,
  ].filter((x): x is AttentionItem => x !== null);


  const revPctStr = revPct !== null ? `${revPct >= 0 ? "+" : "-"}${Math.abs(revPct)}% vs last month` : null;
  const monthLabel = now.toLocaleDateString("en-UG", { month: "long", year: "numeric" });
  const owedCount = receivables.invoiceCount + receivables.saleCount;

  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const rowClass = "flex items-start justify-between gap-3 px-4 py-2.5";
  const rowLabelClass = "block text-[0.8125rem] text-[var(--ink)]";
  const rowSubClass = "block text-[0.75rem] text-[var(--ink-muted)]";
  const rowValueClass = "shrink-0 whitespace-nowrap text-[0.8125rem] font-semibold tabular-nums text-[var(--ink)]";

  return (
    <div className="space-y-4 pb-24 lg:pb-8">
      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}

      {/* The section tabs already name the page, so it starts with the figures. */}
      <StatCards
        columns={4}
        cards={[
          {
            key: "in",
            label: "Money in this month",
            value: formatMoney(revTotal, currency),
            sub: revPctStr ?? "money received, less refunds",
            muted: revTotal === 0,
          },
          {
            key: "net",
            label: "Profit this month",
            value: formatMoney(netMtd, currency),
            sub: "money in less costs",
            muted: netMtd === 0,
          },
          {
            key: "receivables",
            label: "Owed to you",
            value: formatMoney(receivables.total, currency),
            sub: `${owedCount} unpaid invoice${owedCount !== 1 ? "s" : ""} and sales`,
            muted: receivables.total === 0,
            href: withBranch("/documents/invoices"),
          },
          {
            key: "payables",
            label: "You owe",
            value: formatMoney(payablesBase, currency),
            sub: `bills, unpaid expenses and ${sw.workers}`,
            muted: payablesBase === 0,
            href: withBranch("/payables"),
          },
        ]}
      />

      {booksCheck ? (
        <Link
          href="/finance/check"
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[0.8125rem] hover:bg-[var(--panel-strong)]"
        >
          <span className="text-[var(--ink)]">
            {booksCheck.actionCount === 0
              ? "Books check: nothing missing."
              : `Books check: ${booksCheck.actionCount} thing${booksCheck.actionCount === 1 ? "" : "s"} to do before the books are complete.`}
          </span>
          <span className="shrink-0 font-semibold text-[var(--ink)]">Open</span>
        </Link>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
        <div className="flex min-w-0 flex-col gap-4">
          <section aria-label="This month" className={cardClass}>
            <div className={cardHeadClass}>This month, {monthLabel}</div>
            <div className="divide-y divide-[var(--line)]">
              <div className={rowClass}>
                <span className="min-w-0">
                  <span className={rowLabelClass}>Money in</span>
                  <span className={rowSubClass}>{revPctStr ?? "money received, less refunds"}</span>
                </span>
                <span className={rowValueClass}>{formatMoney(revTotal, currency)}</span>
              </div>
              <div className={rowClass}>
                <span className="min-w-0">
                  <span className={rowLabelClass}>Costs</span>
                  <span className={rowSubClass}>
                    {formatMoneyCompact(expensesTotal, currency)} expenses, {formatMoneyCompact(monthFigures.costOfGoods, currency)} cost of goods, {formatMoneyCompact(monthFigures.technicianCost, currency)} {sw.workers}{monthFigures.bankCharges > 0 ? `, ${formatMoneyCompact(monthFigures.bankCharges, currency)} bank charges` : ""}
                  </span>
                </span>
                <span className={rowValueClass}>{formatMoney(expTotal, currency)}</span>
              </div>
              <div className={`${rowClass} bg-[var(--panel-strong)]/50`}>
                <span className="min-w-0">
                  <span className="block text-[0.8125rem] font-semibold text-[var(--ink)]">Profit</span>
                  <span className={rowSubClass}>money in less costs</span>
                </span>
                <span className={`shrink-0 whitespace-nowrap text-[0.9375rem] font-bold tabular-nums ${netMtd < 0 ? "text-red-700 dark:text-red-400" : "text-[var(--ink)]"}`}>
                  {formatMoney(netMtd, currency)}
                </span>
              </div>
            </div>
          </section>

          {/* The figure cards show from a laptop up; a phone reads the same two here. */}
          <section aria-label="Money owed" className={`${cardClass} lg:hidden`}>
            <div className={cardHeadClass}>Money owed</div>
            <div className="divide-y divide-[var(--line)]">
              <Link href={withBranch("/documents/invoices")} className={`${rowClass} transition hover:bg-[var(--panel-strong)]`}>
                <span className="min-w-0">
                  <span className={rowLabelClass}>Owed to you</span>
                  <span className={rowSubClass}>{owedCount} unpaid invoice{owedCount !== 1 ? "s" : ""} and sales</span>
                </span>
                <span className={rowValueClass}>{formatMoney(receivables.total, currency)}</span>
              </Link>
              <Link href={withBranch("/payables")} className={`${rowClass} transition hover:bg-[var(--panel-strong)]`}>
                <span className="min-w-0">
                  <span className={rowLabelClass}>You owe</span>
                  <span className={rowSubClass}>bills, unpaid expenses and {sw.workers}</span>
                </span>
                <span className={rowValueClass}>{formatMoney(payablesBase, currency)}</span>
              </Link>
            </div>
          </section>
        </div>

        <section aria-label="Needs action" className={`min-w-0 ${cardClass}`}>
          <div className={cardHeadClass}>Needs action</div>
          {attentionItems.length > 0 ? (
            <div className="divide-y divide-[var(--line)]">
              {attentionItems.map((item) => (
                <Link key={item.label} href={item.href} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition hover:bg-[var(--panel-strong)]">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.tone === "red" ? "bg-red-500" : "bg-amber-500"}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.8125rem] font-semibold text-[var(--ink)]">{item.label}</span>
                    <span className="block text-[0.75rem] text-[var(--ink-muted)]">{item.detail}</span>
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="px-4 py-3 text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">All clear: nothing overdue or owed.</p>
          )}
        </section>
      </div>

      {/* Related pages outside the Finance tabs, as one quiet line. */}
      <nav aria-label="Finance pages" className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
        {([
          { label: "Collections", href: withBranch("/payout-followups") },
          { label: "Payables", href: withBranch("/payables") },
          { label: "Invoices", href: withBranch("/documents/invoices") },
          { label: "Cash flow", href: withBranch("/finance/reports/cash-flow") },
        ]).map(({ label, href }) => (
          <Link key={href} href={href} className="inline-flex min-h-10 items-center whitespace-nowrap font-medium underline-offset-2 transition-colors hover:text-[var(--ink)] hover:underline sm:min-h-0">
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

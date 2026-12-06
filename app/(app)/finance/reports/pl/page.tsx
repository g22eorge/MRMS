import { StatCards } from "@/components/ui/StatCards";
import Link from "next/link";
import { PrintReportButton } from "@/components/reports/PrintReportButton";
import { redirect } from "next/navigation";
import { requireOrgSession } from "@/lib/org-context";

import { prisma } from "@/lib/prisma";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { PLTrendChart } from "@/components/reports/FinanceCharts";
import { DataTable } from "@/components/ui/DataTable";
import { parsePeriodInt } from "@/lib/date-eat";
import { monthRange, statementPeriod } from "@/lib/date-ranges";
import { loadPeriodFigures } from "@/lib/finance/period-figures";
import { periodExchangeDifference } from "@/lib/currency/settings";

export const dynamic = "force-dynamic";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pctOfRevenue(amount: number, revenue: number) {
  if (revenue <= 0) return null;
  return ((amount / revenue) * 100).toFixed(1);
}

function changePct(current: number, prior: number) {
  if (prior === 0) return current > 0 ? "+∞" : null;
  const p = ((current - prior) / Math.abs(prior)) * 100;
  return (p >= 0 ? "+" : "") + p.toFixed(1) + "%";
}

export default async function PLPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  if (!can.viewFinancials(user)) redirect("/dashboard");

  const sp = await searchParams;
  const currency = org.baseCurrency;
  const now = new Date();
  const year = parsePeriodInt(sp.year, now.getFullYear());
  const month = parsePeriodInt(sp.month, now.getMonth() + 1);
  const mode = sp.mode === "ytd" ? "ytd" : "month";

  // The organisation's calendar, not the server's.
  const period = statementPeriod(year, month, mode, org.timezone);
  const { start: from, end: to } = period.current;
  const { start: priorFrom, end: priorTo } = period.prior;

  // 6-month trend window (ending at selected month)
  // The six months ending at the selected one, in the organisation's calendar.
  const trendMonths = Array.from({ length: 6 }, (_, i) => {
    // Date.UTC carries a month that runs past the start of the year.
    const d = new Date(Date.UTC(year, month - 1 - (5 - i), 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    return { key: `${MONTHS_SHORT[m - 1]}${y !== year ? " '" + String(y).slice(2) : ""}`, ...monthRange(y, m, org.timezone) };
  });
  const trendWindowStart = trendMonths[0].start;
  const trendWindowEnd = trendMonths[trendMonths.length - 1].end;

  // Per-account GROUP BY sums for the two statement periods (slim rows, not
  // full line history) plus one slim 6-month window scan for the trend.
  // Account metadata joins from a single lookup.
  // What exchange rates gained or lost on money received in the period.
  const fxDifference = await periodExchangeDifference(prisma, { orgId, baseCurrency: currency, range: period.current });

  const [figures, curSums, priorSums, accounts, trendLines] = await Promise.all([
    // The period's profit: the same figure as Reports and the finance home.
    loadPeriodFigures({ orgId, baseCurrency: currency, range: period.current }),
    prisma.journalLine.groupBy({
      by: ["accountId"],
      where: { journalEntry: { orgId, status: "POSTED", date: { gte: from, lte: to } } },
      _sum: { debit: true, credit: true },
    }),
    prisma.journalLine.groupBy({
      by: ["accountId"],
      where: { journalEntry: { orgId, status: "POSTED", date: { gte: priorFrom, lte: priorTo } } },
      _sum: { debit: true, credit: true },
    }),
    prisma.chartOfAccount.findMany({
      where: { orgId },
      select: { id: true, code: true, name: true, type: true },
    }),
    prisma.journalLine.findMany({
      where: {
        journalEntry: {
          orgId,
          status: "POSTED",
          date: { gte: trendWindowStart, lte: trendWindowEnd },
        },
      },
      select: { debit: true, credit: true, account: { select: { type: true } }, journalEntry: { select: { date: true } } },
    }),
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const toLine = (s: { accountId: string; _sum: { debit: number | null; credit: number | null } }) => {
    const account = accountById.get(s.accountId);
    if (!account) return null;
    return { accountId: s.accountId, debit: s._sum.debit ?? 0, credit: s._sum.credit ?? 0, account };
  };
  const lines = curSums.map(toLine).filter((l): l is NonNullable<typeof l> => l !== null);
  const priorLines = priorSums.map(toLine).filter((l): l is NonNullable<typeof l> => l !== null);

  type AccountRow = {
    code: string;
    name: string;
    amount: number;
    priorAmount: number;
  };

  function buildRows(type: "REVENUE" | "EXPENSE"): AccountRow[] {
    const map = new Map<string, AccountRow>();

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
  const netMargin = totalRevenue > 0 ? (netIncome / totalRevenue) * 100 : 0;
  const priorNetMargin = priorRevenue > 0 ? (priorNetIncome / priorRevenue) * 100 : 0;

  const trendMap = new Map(trendMonths.map((m) => [m.key, { key: m.key, revenue: 0, expenses: 0, net: 0 }]));

  for (const l of trendLines) {
    if (!l.journalEntry) continue;
    const d = l.journalEntry.date;
    const entry = trendMonths.find((m) => d >= m.start && d <= m.end);
    if (!entry) continue;
    const bucket = trendMap.get(entry.key);
    if (!bucket) continue;
    if (l.account.type === "REVENUE") bucket.revenue += l.credit - l.debit;
    if (l.account.type === "EXPENSE") bucket.expenses += l.debit - l.credit;
    bucket.net = bucket.revenue - bucket.expenses;
  }
  const trendData = [...trendMap.values()];

  const hasData = lines.length > 0;
  const hasTrend = trendLines.length > 0;

  const periodLabel = mode === "ytd"
    ? `Jan to ${MONTHS[month - 1]} ${year}`
    : `${MONTHS[month - 1]} ${year}`;
  const priorLabel = mode === "ytd"
    ? `Jan to ${MONTHS[month - 1]} ${year - 1}`
    : month === 1
      ? `${MONTHS[11]} ${year - 1}`
      : `${MONTHS[month - 2]} ${year}`;

  // Explicit discriminated union for the statement table: the synthetic
  // empty/total rows are unioned with real account rows, and each `kind`
  // carries exactly the fields the cells read.
  type PLRow =
    | { id: string; kind: "empty"; section: string; label: string }
    | { id: string; kind: "total"; section: string; label: string; amount: number; priorAmount: number }
    | { id: string; kind: "account"; section: string; code: string; name: string; amount: number; priorAmount: number };

  const plRows: PLRow[] = [
    ...(revenues.length === 0
      ? [{ id: "rev-empty", kind: "empty", section: "REVENUE", label: "No revenue accounts with activity" } as PLRow]
      : revenues.map((r): PLRow => ({ id: `rev-${r.code}`, kind: "account", section: "REVENUE", ...r }))),
    { id: "rev-total", kind: "total", section: "REVENUE", label: "Total revenue", amount: totalRevenue, priorAmount: priorRevenue },
    ...(expenses.length === 0
      ? [{ id: "exp-empty", kind: "empty", section: "EXPENSE", label: "No expense accounts with activity" } as PLRow]
      : expenses.map((e): PLRow => ({ id: `exp-${e.code}`, kind: "account", section: "EXPENSE", ...e }))),
    { id: "exp-total", kind: "total", section: "EXPENSE", label: "Total expenses", amount: totalExpense, priorAmount: priorExpense },
  ];

  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const selectClass = "min-h-10 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 text-[0.8125rem] text-[var(--ink)] sm:min-h-0 sm:py-1.5";
  const goodText = "text-emerald-700 dark:text-emerald-400";
  const badText = "text-red-700 dark:text-red-400";

  return (
    <div className="print-area space-y-4">
      {/* The section tabs name the page on screen; paper needs its own heading. */}
      <div className="hidden print:block">
        <p className="text-base font-bold text-[var(--ink)]">Profit and loss</p>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">{periodLabel}</p>
      </div>

      {/* ── Toolbar: period on the left, Print on the right ─────────────── */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <form method="GET" className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="mode" value={mode} />
          <select name="month" aria-label="Month" defaultValue={month} className={selectClass}>
            {MONTHS.map((m, i) => (
              <option key={i} value={i + 1}>{m}</option>
            ))}
          </select>
          <select name="year" aria-label="Year" defaultValue={year} className={selectClass}>
            {[year - 2, year - 1, year, year + 1].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <button
            type="submit"
            className="min-h-10 rounded-lg bg-[var(--accent)] px-3.5 text-[0.8125rem] font-semibold text-black sm:min-h-0 sm:py-1.5"
          >
            View
          </button>
        </form>

        {/* One month, or the year so far */}
        <div className="flex rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-0.5">
          <Link
            href={`/finance/reports/pl?year=${year}&month=${month}&mode=month`}
            aria-current={mode === "month" ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-[0.75rem] font-semibold transition ${
              mode === "month"
                ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            Month
          </Link>
          <Link
            href={`/finance/reports/pl?year=${year}&month=${month}&mode=ytd`}
            aria-current={mode === "ytd" ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-[0.75rem] font-semibold transition ${
              mode === "ytd"
                ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            Year to date
          </Link>
        </div>

        <div className="ml-auto">
          <PrintReportButton label="Print" />
        </div>
      </div>

      {/* ── PROFIT: the figure every screen shows ───────────────────────── */}
      <section className={cardClass}>
        <div className={cardHeadClass}>Profit, {periodLabel}</div>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 py-3">
          <div className="min-w-0">
            <p className={`text-[1.5rem] font-bold leading-none tabular-nums ${figures.netProfit >= 0 ? goodText : badText}`}>
              {figures.netProfit < 0 ? "−" : ""}{formatMoney(Math.abs(figures.netProfit), currency)}
            </p>
            <p className="mt-1.5 text-[0.8125rem] text-[var(--ink-muted)]">
              Money in less external repairs, cost of goods sold, expenses and refunds
            </p>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {([
              ["Money in", figures.moneyIn],
              ["External repairs", figures.technicianCost],
              ["Cost of goods sold", figures.costOfGoods],
              ["Expenses", figures.expenses],
              ["Refunds", figures.refunds],
            ] as const).map(([label, amount]) => (
              <div key={label}>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{label}</p>
                <p className="text-[0.9375rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(amount, currency)}</p>
              </div>
            ))}
          </div>
        </div>
        {fxDifference !== 0 ? (
          <p className="border-t border-[var(--line)] px-4 py-2.5 text-[0.8125rem] text-[var(--ink-muted)]">
            Exchange {fxDifference > 0 ? "gain" : "loss"}:{" "}
            <span className="font-semibold tabular-nums text-[var(--ink)]">{formatMoney(Math.abs(fxDifference), currency)}</span>.
            {" "}Money in another currency came in at a {fxDifference > 0 ? "better" : "worse"} rate than its invoices were raised at. It is already part of Money in.
          </p>
        ) : null}
      </section>

      {/* ── KPI cards (laptop) ──────────────────────────────────────────── */}
      {hasData && (
        <StatCards
          columns={4}
          cards={[
            {
              key: "revenue",
              label: "Revenue",
              value: formatMoneyCompact(totalRevenue, currency),
              sub: priorRevenue > 0 ? `${changePct(totalRevenue, priorRevenue)} vs ${priorLabel}` : undefined,
              tone: "good",
              muted: totalRevenue === 0,
            },
            {
              key: "expenses",
              label: "Expenses",
              value: formatMoneyCompact(totalExpense, currency),
              sub: priorExpense > 0 ? `${changePct(totalExpense, priorExpense)} vs ${priorLabel}` : undefined,
              tone: "neutral",
              muted: totalExpense === 0,
            },
            {
              key: "net",
              label: `Net ${netIncome >= 0 ? "income" : "loss"}`,
              value: formatMoneyCompact(Math.abs(netIncome), currency),
              sub: priorNetIncome !== 0 ? `${changePct(netIncome, priorNetIncome)} vs ${priorLabel}` : undefined,
              tone: netIncome >= 0 ? "good" : "crit",
              muted: netIncome === 0,
            },
            {
              key: "margin",
              label: "Net margin",
              value: `${netMargin.toFixed(1)}%`,
              sub: `${priorLabel}: ${priorRevenue > 0 ? priorNetMargin.toFixed(1) + "%" : "—"}`,
              tone: netMargin >= 0 ? "good" : "crit",
              muted: netMargin === 0,
            },
          ]}
        />
      )}

      {/* ── EMPTY STATE ──────────────────────────────────────────────────── */}
      {!hasData ? (
        <div className={`${cardClass} px-4 py-12 text-center`}>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            No posted accounting entries for this period.
          </p>
        </div>
      ) : (
        <>
          {/* ── P&L TABLE ──────────────────────────────────────────────────── */}
          <section className={cardClass}>
            <div className={cardHeadClass}>Ledger accounts, {periodLabel}</div>
            <p className="border-b border-[var(--line)] px-4 py-2 text-[0.75rem] text-[var(--ink-muted)]">
              What the ledger accounts add up to. Stock cost counts here when a supplier is paid, so this can differ from the profit above.
            </p>
            {/* The figure cards show from a laptop up; a phone and paper read the same figures here. */}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-[var(--line)] px-4 py-3 lg:hidden">
              <div>
                <dt className="text-[0.75rem] text-[var(--ink-muted)]">Net {netIncome >= 0 ? "income" : "loss"}</dt>
                <dd className={`text-[0.9375rem] font-semibold tabular-nums ${netIncome >= 0 ? goodText : badText}`}>
                  {netIncome < 0 ? "−" : ""}{formatMoney(Math.abs(netIncome), currency)}
                </dd>
              </div>
              <div>
                <dt className="text-[0.75rem] text-[var(--ink-muted)]">Net margin</dt>
                <dd className="text-[0.9375rem] font-semibold tabular-nums text-[var(--ink)]">
                  {netMargin.toFixed(1)}%
                  {priorNetIncome !== 0 && (
                    <span className={`ml-2 text-[0.75rem] ${netIncome >= priorNetIncome ? goodText : badText}`}>
                      {changePct(netIncome, priorNetIncome)} vs {priorLabel}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-[0.75rem] text-[var(--ink-muted)]">Revenue</dt>
                <dd className="text-[0.9375rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(totalRevenue, currency)}</dd>
              </div>
              <div>
                <dt className="text-[0.75rem] text-[var(--ink-muted)]">Expenses</dt>
                <dd className="text-[0.9375rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(totalExpense, currency)}</dd>
              </div>
            </dl>
          <DataTable
            frameless
            noAutoCard
            dense
            rows={plRows}
            getRowKey={(row) => row.id}
            renderSectionRow={(row, i) => {
              if (i === 0)
                return <span className="text-emerald-700 dark:text-emerald-300">Revenue</span>;
              if (row.section === "EXPENSE" && (row.id === "exp-empty" || row.id === `exp-${expenses[0]?.code}`))
                return <span className="text-red-700 dark:text-red-400">Expenses</span>;
              return null;
            }}
            rowClassName={(row) =>
              row.kind === "total"
                ? row.section === "REVENUE"
                  ? "bg-emerald-500/10"
                  : "bg-red-500/10"
                : undefined
            }
            columns={[
              {
                key: "account",
                header: "Account",
                cell: (row) => {
                  if (row.kind === "empty")
                    return <span className="text-[var(--ink-muted)]">{row.label}</span>;
                  if (row.kind === "total")
                    return (
                      <span
                        className={`text-sm font-bold ${
                          row.section === "REVENUE"
                            ? "text-emerald-800 dark:text-emerald-200"
                            : "text-red-700 dark:text-red-300"
                        }`}
                      >
                        {row.label}
                      </span>
                    );
                  const pct = row.section === "EXPENSE" ? pctOfRevenue(row.amount, totalRevenue) : null;
                  return (
                    <span className="flex items-center gap-1.5">
                      <span className="mono text-[var(--accent)]">{row.code}</span>
                      <span className="text-[var(--ink)]">{row.name}</span>
                      {pct !== null && (
                        <span className="rounded-full bg-[var(--panel-strong)] px-1.5 py-0.5 text-[0.75rem] font-semibold text-[var(--ink-muted)]">
                          {pct}%
                        </span>
                      )}
                    </span>
                  );
                },
              },
              {
                key: "current",
                header: periodLabel,
                align: "right",
                className: "whitespace-nowrap tabular-nums",
                cell: (row) => {
                  if (row.kind === "empty") return null;
                  if (row.kind === "total")
                    return (
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          row.section === "REVENUE"
                            ? "text-emerald-800 dark:text-emerald-200"
                            : "text-red-700 dark:text-red-300"
                        }`}
                      >
                        {formatMoney(row.amount, currency)}
                      </span>
                    );
                  return <span className="font-medium tabular-nums">{formatMoney(row.amount, currency)}</span>;
                },
              },
              {
                key: "prior",
                header: priorLabel,
                align: "right",
                className: "whitespace-nowrap tabular-nums",
                cell: (row) => {
                  if (row.kind === "empty") return null;
                  if (row.kind === "total")
                    return (
                      <span
                        className={`text-sm font-semibold tabular-nums ${
                          row.section === "REVENUE"
                            ? "text-emerald-700 dark:text-emerald-300/70"
                            : "text-red-700 dark:text-red-400/70"
                        }`}
                      >
                        {formatMoney(row.priorAmount, currency)}
                      </span>
                    );
                  return (
                    <span className="tabular-nums text-[var(--ink-muted)]">
                      {formatMoney(row.priorAmount, currency)}
                    </span>
                  );
                },
              },
              {
                key: "change",
                header: "Change",
                align: "right",
                className: "whitespace-nowrap",
                cell: (row) => {
                  if (row.kind === "empty") return null;
                  const improved =
                    row.section === "REVENUE" ? row.amount >= row.priorAmount : row.amount <= row.priorAmount;
                  return (
                    <span
                      className={`font-semibold tabular-nums ${improved ? goodText : badText}`}
                    >
                      {changePct(row.amount, row.priorAmount) ?? "—"}
                    </span>
                  );
                },
              },
            ]}
            tableFooter={
              <tr className={netIncome >= 0 ? "bg-emerald-500/15" : "bg-red-500/15"}>
                <td className="px-3 py-4">
                  <span className="text-base font-bold text-[var(--ink)]">
                    Net {netIncome >= 0 ? "income" : "loss"}
                  </span>
                  {totalRevenue > 0 && (
                    <span
                      className={`ml-2 text-[0.8125rem] font-semibold ${
                        netMargin >= 0 ? goodText : badText
                      }`}
                    >
                      ({netMargin.toFixed(1)}% margin)
                    </span>
                  )}
                </td>
                <td
                  className={`px-3 py-4 text-right text-lg font-bold tabular-nums ${
                    netIncome >= 0 ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-400"
                  }`}
                >
                  {formatMoney(Math.abs(netIncome), currency)}
                </td>
                <td
                  className={`px-3 py-4 text-right text-sm font-semibold tabular-nums ${
                    priorNetIncome >= 0 ? "text-emerald-700 dark:text-emerald-300/60" : "text-red-700 dark:text-red-400/60"
                  }`}
                >
                  {formatMoney(Math.abs(priorNetIncome), currency)}
                </td>
                <td
                  className={`px-3 py-4 text-right text-[0.8125rem] font-semibold tabular-nums ${
                    netIncome >= priorNetIncome ? goodText : badText
                  }`}
                >
                  {changePct(netIncome, priorNetIncome) ?? "—"}
                </td>
              </tr>
            }
          />
          </section>

          {/* ── 6-MONTH TREND ────────────────────────────────────────────────── */}
          {hasTrend && (
            <section className={cardClass}>
              <div className={cardHeadClass}>Last 6 months</div>
              <div className="px-3 py-3">
                <PLTrendChart data={trendData} currency={currency} />
              </div>
              <div className="border-t border-[var(--line)]">
                <DataTable
                  frameless
                  noAutoCard
                  dense
                  rows={trendData}
                  getRowKey={(row) => row.key}
                  columns={[
                    {
                      key: "month",
                      header: "Month",
                      className: "font-medium text-[var(--ink)]",
                      cell: (row) => row.key,
                    },
                    {
                      key: "revenue",
                      header: "Revenue",
                      align: "right",
                      className: "tabular-nums whitespace-nowrap text-[var(--ink)]",
                      cell: (row) => formatMoneyCompact(row.revenue, currency),
                    },
                    {
                      key: "expenses",
                      header: "Expenses",
                      align: "right",
                      className: "tabular-nums whitespace-nowrap text-[var(--ink-muted)]",
                      cell: (row) => formatMoneyCompact(row.expenses, currency),
                    },
                    {
                      key: "net",
                      header: "Net",
                      align: "right",
                      className: "whitespace-nowrap tabular-nums",
                      cell: (row) => (
                        <span className={`font-semibold tabular-nums ${row.net >= 0 ? goodText : badText}`}>
                          {row.net < 0 ? "−" : ""}
                          {formatMoneyCompact(Math.abs(row.net), currency)}
                        </span>
                      ),
                    },
                    {
                      key: "margin",
                      header: "Margin",
                      align: "right",
                      className: "whitespace-nowrap",
                      cell: (row) => (
                        <span
                          className={`tabular-nums ${
                            row.revenue > 0 && row.net / row.revenue >= 0 ? goodText : badText
                          }`}
                        >
                          {row.revenue > 0 ? ((row.net / row.revenue) * 100).toFixed(1) + "%" : "—"}
                        </span>
                      ),
                    },
                  ]}
                />
              </div>
            </section>
          )}
        </>
      )}

      {/* ── Related pages, as one quiet line ────────────────────────────── */}
      <nav aria-label="Related pages" className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
        {[
          { label: "Balance sheet", href: `/finance/reports/balance-sheet?year=${year}&month=${month}` },
          { label: "Trial balance", href: `/finance/reports/trial-balance?year=${year}&month=${month}` },
          { label: "Accounts", href: "/finance/accounts" },
          { label: "Expenses", href: "/finance/expenses" },
          { label: "Bank accounts", href: "/finance/bank" },
        ].map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className="inline-flex min-h-10 items-center whitespace-nowrap font-medium underline-offset-2 transition-colors hover:text-[var(--ink)] hover:underline sm:min-h-0"
          >
            {link.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

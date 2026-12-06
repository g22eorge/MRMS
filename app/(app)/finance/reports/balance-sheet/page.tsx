
import { StatCards } from "@/components/ui/StatCards";
import Link from "next/link";
import { PrintReportButton } from "@/components/reports/PrintReportButton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { redirect } from "next/navigation";
import { requireOrgSession } from "@/lib/org-context";

import { prisma } from "@/lib/prisma";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { parsePeriodInt } from "@/lib/date-eat";

export const dynamic = "force-dynamic";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

type AccountSummary = { code: string; name: string; balance: number };

function ratio(numerator: number, denominator: number, decimals = 2) {
  if (denominator === 0) return null;
  return (numerator / denominator).toFixed(decimals);
}

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const lineClass = "flex items-start justify-between gap-3 px-4 py-2.5 text-[0.8125rem]";
const totalClass = "flex items-center justify-between gap-3 bg-[var(--panel-strong)]/50 px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

function AccountSection({
  title,
  items,
  total,
  currency,
}: {
  title: string;
  items: AccountSummary[];
  total: number;
  currency: string;
}) {
  return (
    <section className={cardClass}>
      <div className={`flex items-center justify-between gap-3 ${cardHeadClass}`}>
        <span>{title}</span>
        <span className="whitespace-nowrap tabular-nums text-[var(--ink-muted)]">{formatMoneyCompact(total, currency)}</span>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-4 text-[0.8125rem] text-[var(--ink-muted)]">No activity</p>
      ) : (
        <div className="divide-y divide-[var(--line)]">
          {items.map((item) => (
            <div key={item.code} className={lineClass}>
              <div className="flex min-w-0 items-baseline gap-1.5">
                <span className="mono shrink-0 text-[0.75rem] text-[var(--ink-muted)]">{item.code}</span>
                <span className="min-w-0 text-[var(--ink)]">{item.name}</span>
              </div>
              <span className="shrink-0 whitespace-nowrap font-medium tabular-nums text-[var(--ink)]">
                {formatMoney(item.balance, currency)}
              </span>
            </div>
          ))}
          <div className={totalClass}>
            <span>Total {title.toLowerCase()}</span>
            <span className="whitespace-nowrap tabular-nums">{formatMoney(total, currency)}</span>
          </div>
        </div>
      )}
    </section>
  );
}

export default async function BalanceSheetPage({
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

  const asOf = new Date(year, month, 0, 23, 59, 59);

  // Per-account totals via GROUP BY — one slim row per account instead of
  // the entire posted history. Account metadata joins from a single lookup.
  const [lineSums, accounts] = await Promise.all([
    prisma.journalLine.groupBy({
      by: ["accountId"],
      where: { journalEntry: { orgId, status: "POSTED", date: { lte: asOf } } },
      _sum: { debit: true, credit: true },
    }),
    prisma.chartOfAccount.findMany({
      where: { orgId },
      select: { id: true, code: true, name: true, type: true },
    }),
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const lines = lineSums.flatMap((s) => {
    const account = accountById.get(s.accountId);
    if (!account) return [];
    return [{ accountId: s.accountId, debit: s._sum.debit ?? 0, credit: s._sum.credit ?? 0, account }];
  });

  function summarise(
    type: "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE",
  ): AccountSummary[] {
    const map = new Map<string, AccountSummary>();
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

  // Financial ratios (using totals as proxy for current since we don't sub-classify)
  const workingCapital = totalAssets - totalLiabilities;
  const debtRatio = ratio(totalLiabilities, totalAssets);
  const _equityRatio = ratio(totalEquityAndRetained, totalAssets);
  const debtToEquity =
    totalEquityAndRetained !== 0
      ? ratio(totalLiabilities, Math.abs(totalEquityAndRetained))
      : null;

  const hasData = lines.length > 0;

  const selectClass = "min-h-10 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 text-[0.8125rem] text-[var(--ink)] sm:min-h-0 sm:py-1.5";
  const goodText = "text-emerald-700 dark:text-emerald-400";
  const warnText = "text-amber-700 dark:text-amber-400";
  const badText = "text-red-700 dark:text-red-400";

  // The same three ratios as before, as one plain card of rows.
  const currentRatio = totalLiabilities !== 0 ? totalAssets / totalLiabilities : null;
  const dte =
    totalEquityAndRetained !== 0
      ? totalLiabilities / Math.abs(totalEquityAndRetained)
      : null;
  const ratioRows = [
    {
      label: "Current ratio",
      how: "Assets divided by liabilities (approx.)",
      value: currentRatio !== null ? currentRatio.toFixed(2) : "—",
      color:
        currentRatio === null ? "text-[var(--ink-muted)]"
        : currentRatio >= 2 ? goodText
        : currentRatio >= 1 ? warnText
        : badText,
    },
    {
      label: "Debt-to-equity",
      how: "Liabilities divided by equity",
      value: dte !== null ? dte.toFixed(2) : "—",
      color:
        dte === null ? "text-[var(--ink-muted)]"
        : dte < 1 ? goodText
        : dte < 2 ? warnText
        : badText,
    },
    {
      label: "Working capital",
      how: "Assets less liabilities (approx.)",
      value: `${workingCapital < 0 ? "−" : ""}${formatMoneyCompact(Math.abs(workingCapital), currency)}`,
      color: workingCapital >= 0 ? goodText : badText,
    },
  ];

  return (
    <div className="print-area space-y-4">
      {/* The section tabs name the page on screen; paper needs its own heading. */}
      <div className="hidden print:block">
        <p className="text-base font-bold text-[var(--ink)]">Balance sheet</p>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">As of {MONTHS[month - 1]} {year}</p>
      </div>

      {/* ── Toolbar: period on the left, Print on the right ─────────────── */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <form method="GET" className="flex flex-wrap items-center gap-2">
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
        <div className="ml-auto">
          <PrintReportButton label="Print" />
        </div>
      </div>

      {!hasData ? (
        <div className={`${cardClass} px-4 py-12 text-center`}>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            No posted accounting entries up to this date.
          </p>
        </div>
      ) : (
        <>
          {/* ── BALANCE WARNING ──────────────────────────────────────────── */}
          {!balanced && (
            <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] text-red-700 dark:text-red-400">
              The balance sheet does not balance. Check for missing or incorrect entries.
            </div>
          )}

          {/* ── Headline figures (laptop) ────────────────────────────────── */}
          <StatCards
            columns={4}
            cards={[
              {
                key: "assets",
                label: "Total assets",
                value: formatMoneyCompact(totalAssets, currency),
                sub: "everything up to this date",
                tone: "accent",
                muted: totalAssets === 0,
              },
              {
                key: "workingCapital",
                label: "Working capital",
                value: `${workingCapital < 0 ? "-" : ""}${formatMoneyCompact(Math.abs(workingCapital), currency)}`,
                sub: "assets less liabilities",
                tone: workingCapital >= 0 ? "good" : "crit",
                muted: workingCapital === 0,
              },
              {
                key: "debtRatio",
                label: "Debt ratio",
                value: debtRatio !== null ? debtRatio : "—",
                sub: "liabilities divided by assets",
                tone: Number(debtRatio ?? 0) <= 0.5 ? "good" : "warn",
                muted: debtRatio === null,
              },
              {
                key: "debtToEquity",
                label: "Debt-to-equity",
                value: debtToEquity !== null ? debtToEquity : "—",
                sub: "liabilities divided by equity",
                tone: Number(debtToEquity ?? 0) <= 1 ? "good" : "warn",
                muted: debtToEquity === null,
              },
            ]}
          />

          {/* ── MAIN LAYOUT: two columns on wide screens ─────────────────── */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
            {/* Left: Assets */}
            <div className="min-w-0">
              <AccountSection title="Assets" items={assets} total={totalAssets} currency={currency} />
            </div>

            {/* Right: Liabilities + Equity */}
            <div className="flex min-w-0 flex-col gap-4">
              <AccountSection title="Liabilities" items={liabilities} total={totalLiabilities} currency={currency} />

              {/* Equity (including retained earnings) */}
              <section className={cardClass}>
                <div className={`flex items-center justify-between gap-3 ${cardHeadClass}`}>
                  <span>Equity</span>
                  <span className="whitespace-nowrap tabular-nums text-[var(--ink-muted)]">
                    {formatMoneyCompact(totalEquityAndRetained, currency)}
                  </span>
                </div>
                <div className="divide-y divide-[var(--line)]">
                  {equity.map((e) => (
                    <div key={e.code} className={lineClass}>
                      <div className="flex min-w-0 items-baseline gap-1.5">
                        <span className="mono shrink-0 text-[0.75rem] text-[var(--ink-muted)]">{e.code}</span>
                        <span className="min-w-0 text-[var(--ink)]">{e.name}</span>
                      </div>
                      <span className="shrink-0 whitespace-nowrap font-medium tabular-nums text-[var(--ink)]">{formatMoney(e.balance, currency)}</span>
                    </div>
                  ))}
                  <div className={lineClass}>
                    <span className="text-[var(--ink-muted)]">Retained earnings (net income)</span>
                    <span className={`shrink-0 whitespace-nowrap font-medium tabular-nums ${retainedEarnings >= 0 ? goodText : badText}`}>
                      {formatMoney(retainedEarnings, currency)}
                    </span>
                  </div>
                  <div className={totalClass}>
                    <span>Total equity</span>
                    <span className="whitespace-nowrap tabular-nums">{formatMoney(totalEquityAndRetained, currency)}</span>
                  </div>
                </div>
              </section>
            </div>
          </div>

          {/* ── EQUATION CHECK ───────────────────────────────────────────── */}
          <section className={cardClass}>
            <div className={`flex items-center justify-between gap-3 ${cardHeadClass}`}>
              <span>Assets = Liabilities + Equity</span>
              <StatusBadge tone={balanced ? "success" : "danger"}>{balanced ? "Balanced" : "Out of balance"}</StatusBadge>
            </div>
            <p className="px-4 py-2.5 text-[0.8125rem] tabular-nums text-[var(--ink-muted)]">
              {formatMoney(totalAssets, currency)} ={" "}
              {formatMoney(totalLiabilities, currency)} +{" "}
              {formatMoney(totalEquityAndRetained, currency)}
            </p>
          </section>

          {/* ── FINANCIAL RATIOS ─────────────────────────────────────────── */}
          <section className={cardClass}>
            <div className={cardHeadClass}>Ratios</div>
            <div className="divide-y divide-[var(--line)]">
              {ratioRows.map((r) => (
                <div key={r.label} className={lineClass}>
                  <span className="min-w-0">
                    <span className="block text-[var(--ink)]">{r.label}</span>
                    <span className="block text-[0.75rem] text-[var(--ink-muted)]">{r.how}</span>
                  </span>
                  <span className={`shrink-0 whitespace-nowrap font-semibold tabular-nums ${r.color}`}>{r.value}</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {/* ── Related pages, as one quiet line ────────────────────────────── */}
      <nav aria-label="Related pages" className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
        {[
          { label: "Profit and loss", href: `/finance/reports/pl?year=${year}&month=${month}` },
          { label: "Trial balance", href: `/finance/reports/trial-balance?year=${year}&month=${month}` },
          { label: "Accounts", href: "/finance/accounts" },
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

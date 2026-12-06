import { StatCards } from "@/components/ui/StatCards";
import { PrintReportButton } from "@/components/reports/PrintReportButton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import Link from "next/link";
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

type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "REVENUE" | "EXPENSE";
const TYPE_WORDS: Record<AccountType, string> = {
  ASSET: "Asset",
  LIABILITY: "Liability",
  EQUITY: "Equity",
  REVENUE: "Revenue",
  EXPENSE: "Expense",
};
type TrialRow = { code: string; name: string; type: AccountType; debit: number; credit: number };

export default async function TrialBalancePage({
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

  // Trial balance is a cumulative snapshot of all posted activity up to a date.
  const asOf = new Date(year, month, 0, 23, 59, 59);

  // Org-scoped (avoid the C3-class cross-tenant leak the finance reports had).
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

  // Net each account, then place its balance in the natural column.
  const byAccount = new Map<string, { code: string; name: string; type: AccountType; net: number }>();
  for (const l of lines) {
    const net = l.debit - l.credit;
    const existing = byAccount.get(l.accountId);
    if (existing) existing.net += net;
    else byAccount.set(l.accountId, { code: l.account.code, name: l.account.name, type: l.account.type as AccountType, net });
  }

  const rows: TrialRow[] = [...byAccount.values()]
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
  const hasData = rows.length > 0;

  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const selectClass = "min-h-10 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 text-[0.8125rem] text-[var(--ink)] sm:min-h-0 sm:py-1.5";

  return (
    <div className="print-area space-y-4">
      {/* The section tabs name the page on screen; paper needs its own heading. */}
      <div className="hidden print:block">
        <p className="text-base font-bold text-[var(--ink)]">Trial balance</p>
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
          <button type="submit" className="min-h-10 rounded-lg bg-[var(--accent)] px-3.5 text-[0.8125rem] font-semibold text-black sm:min-h-0 sm:py-1.5">
            View
          </button>
        </form>
        <div className="ml-auto">
          <PrintReportButton label="Print" />
        </div>
      </div>

      {!hasData ? (
        <div className={`${cardClass} px-4 py-12 text-center`}>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">No posted accounting entries up to this date.</p>
        </div>
      ) : (
        <>
          {!balanced && (
            <div className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] text-red-700 dark:text-red-400">
              Trial balance does not balance: debits and credits differ by {formatMoney(Math.abs(difference), currency)}. A journal entry is missing a line or is itself unbalanced.
            </div>
          )}

          <StatCards
            columns={4}
            cards={[
              { key: "debits", label: "Total debits", value: formatMoneyCompact(totalDebit, currency), sub: "everything up to this date", tone: "accent" },
              { key: "credits", label: "Total credits", value: formatMoneyCompact(totalCredit, currency), sub: "everything up to this date", tone: "accent" },
              {
                key: "difference",
                label: "Difference",
                value: `${difference < 0 ? "−" : ""}${formatMoneyCompact(Math.abs(difference), currency)}`,
                sub: "debits less credits",
                tone: balanced ? "good" : "crit",
                muted: balanced,
              },
              { key: "accounts", label: "Accounts", value: String(rows.length), sub: "with a balance", tone: "neutral" },
            ]}
          />

          {/* ── LEDGER TABLE: scrolls inside its own card on a narrow screen ── */}
          <section className={cardClass}>
            <div className={`flex items-center justify-between gap-3 ${cardHeadClass}`}>
              <span>As of {MONTHS[month - 1]} {year}</span>
              <StatusBadge tone={balanced ? "success" : "danger"}>{balanced ? "Balanced" : "Out of balance"}</StatusBadge>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[0.8125rem]">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[0.6875rem] text-[var(--ink-muted)]">
                    <th className="px-3 py-2 text-left font-medium sm:px-4">Account</th>
                    <th className="hidden px-4 py-2 text-left font-medium sm:table-cell">Type</th>
                    <th className="px-3 py-2 text-right font-medium sm:px-4">Debit</th>
                    <th className="px-3 py-2 text-right font-medium sm:px-4">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.code} className="border-b border-[var(--line)]/50 last:border-0">
                      <td className="px-3 py-2 sm:px-4">
                        <span className="mono mr-2 text-[0.75rem] text-[var(--ink-muted)]">{r.code}</span>
                        <span className="text-[var(--ink)]">{r.name}</span>
                      </td>
                      <td className="hidden px-4 py-2 text-[0.75rem] text-[var(--ink-muted)] sm:table-cell">{TYPE_WORDS[r.type] ?? r.type}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums sm:px-4">{r.debit ? formatMoney(r.debit, currency) : "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums sm:px-4">{r.credit ? formatMoney(r.credit, currency) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[var(--line)] bg-[var(--panel-strong)]/50 font-semibold text-[var(--ink)]">
                    <td className="px-3 py-2.5 sm:px-4">Totals</td>
                    <td className="hidden sm:table-cell" />
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:px-4">{formatMoney(totalDebit, currency)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:px-4">{formatMoney(totalCredit, currency)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          {/* ── BALANCE CHECK ────────────────────────────────────────────── */}
          <section className={cardClass}>
            <div className={`flex items-center justify-between gap-3 ${cardHeadClass}`}>
              <span>Total debits = Total credits</span>
              <StatusBadge tone={balanced ? "success" : "danger"}>{balanced ? "Balanced" : "Out of balance"}</StatusBadge>
            </div>
            <p className="px-4 py-2.5 text-[0.8125rem] tabular-nums text-[var(--ink-muted)]">
              {formatMoney(totalDebit, currency)} = {formatMoney(totalCredit, currency)}
            </p>
          </section>
        </>
      )}

      {/* ── Related pages, as one quiet line ────────────────────────────── */}
      <nav aria-label="Related pages" className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
        {[
          { label: "Profit and loss", href: `/finance/reports/pl?year=${year}&month=${month}` },
          { label: "Balance sheet", href: `/finance/reports/balance-sheet?year=${year}&month=${month}` },
          { label: "Accounts", href: "/finance/accounts" },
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

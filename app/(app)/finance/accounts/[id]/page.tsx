import { RecordAddress } from "@/components/routing/RecordAddress";
import { docNo } from "@/lib/document-number-display";
import { recordId } from "@/lib/routing/record-ref";
import Link from "next/link";
import { canAccessAccountantFinance, canAccessFinanceHub } from "@/lib/finance/routes";
import { notFound, redirect } from "next/navigation";
import { getCurrentUserRole } from "@/lib/session";

import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { formatMoney } from "@/lib/currency";
import { DataTable } from "@/components/ui/DataTable";
import { toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail } from "@/components/record/RecordSummaryRail";
import { parsePeriodInt } from "@/lib/date-eat";
import { isSystemEntryReference, JOURNAL_IN_BOOKS } from "@/lib/accounting/post";
import { readFailed } from "@/lib/read-failed";
import { can } from "@/lib/permissions";
import { HIDDEN_COST, hiddenSalaryEntryIds, isSalaryAccount } from "@/lib/finance/salary-privacy";

export const dynamic = "force-dynamic";

const MONTHS = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];

const TYPE_TONES: Record<string, BadgeTone> = {
  ASSET:     "info",
  LIABILITY: "danger",
  EQUITY:    "purple",
  REVENUE:   "success",
  EXPENSE:   "warning",
};

// What the stored kind of account reads as on the screen.
const TYPE_LABELS: Record<string, string> = {
  ASSET: "Asset",
  LIABILITY: "Liability",
  EQUITY: "Equity",
  REVENUE: "Revenue",
  EXPENSE: "Expense",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const fieldClass =
  "rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50";
const quietButton =
  "rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";

export default async function AccountLedgerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const { user } = await getCurrentUserRole();
  const db = orgDb(user.orgId);
  if (!canAccessFinanceHub(user)) redirect("/dashboard");
  // Same rule as the accounts list this page is opened from.
  if (!canAccessAccountantFinance(user)) redirect("/finance");

  const { id: ref } = await params;
  const id = await recordId("account", ref, user.orgId);
  const sp = await searchParams;

  const now = new Date();
  const year  = parsePeriodInt(sp.year, now.getFullYear());
  const month = parsePeriodInt(sp.month, 0); // 0 = all time

  const account = await db.chartOfAccount.findFirst({
    where: { id },
    include: { parent: { select: { code: true, name: true } } },
  });
  if (!account || (isSalaryAccount(account) && !can.viewSalaries(user))) notFound();

  // Date filter
  const dateFilter =
    month > 0
      ? { gte: new Date(year, month - 1, 1), lte: new Date(year, month, 0, 23, 59, 59) }
      : year !== now.getFullYear()
        ? { gte: new Date(year, 0, 1), lte: new Date(year, 11, 31, 23, 59, 59) }
        : undefined;

  const lines = await prisma.journalLine.findMany({
    where: {
      accountId: id,
      journalEntry: {
        status: JOURNAL_IN_BOOKS,
        ...(dateFilter ? { date: dateFilter } : {}),
      },
    },
    select: {
      id: true,
      description: true,
      debit: true,
      credit: true,
      journalEntry: {
        select: {
          id: true,
          entryNumber: true,
          date: true,
          description: true,
          reference: true,
        },
      },
    },
    orderBy: { journalEntry: { date: "asc" } },
    // Safety valve for decade-old accounts on the All-Time view; the
    // opening balance and totals below always cover the full history.
    take: 2000,
  });

  // Opening + all-time balances as aggregates — the old code loaded every
  // all-time line twice (once here, once above) just to sum them.
  const [openingAgg, allTimeAgg, allTimeCount] = await Promise.all([
    dateFilter?.gte
      ? prisma.journalLine.aggregate({
          where: { accountId: id, journalEntry: { status: JOURNAL_IN_BOOKS, date: { lt: dateFilter.gte } } },
          _sum: { debit: true, credit: true },
        })
      : null,
    prisma.journalLine.aggregate({
      where: { accountId: id, journalEntry: { status: JOURNAL_IN_BOOKS } },
      _sum: { debit: true, credit: true },
    }),
    prisma.journalLine.count({
      where: { accountId: id, journalEntry: { status: JOURNAL_IN_BOOKS } },
    }),
  ]);

  // The organisation's own currency, not a literal. A tenant whose books are
  // kept in KES was shown every figure on this page labelled UGX.
  const currency =
    (await prisma.organization.findUnique({
      where: { id: user.orgId ?? "" },
      select: { baseCurrency: true },
    }).catch(readFailed("(app)/finance/accounts/[id]/page.tsx", null)))?.baseCurrency ?? "UGX";
  const isDebitNormal = account.type === "ASSET" || account.type === "EXPENSE";

  // Running balance from start up to filter start (opening balance for period)
  const openingSums = openingAgg?._sum ?? { debit: null, credit: null };
  const openingBalance = dateFilter?.gte
    ? isDebitNormal
      ? (openingSums.debit ?? 0) - (openingSums.credit ?? 0)
      : (openingSums.credit ?? 0) - (openingSums.debit ?? 0)
    : 0;

  // Build rows with running balance
  const hiddenEntries = new Set(user.orgId ? await hiddenSalaryEntryIds(user, user.orgId) : []);
  const shownLines = lines.map((l) =>
    // The amount stays, so the balance still agrees; no entry number, so nothing to open.
    hiddenEntries.has(l.journalEntry.id)
      ? { ...l, description: null, journalEntry: { id: "", entryNumber: "", date: l.journalEntry.date, description: HIDDEN_COST, reference: null } }
      : l,
  );
  const rows = shownLines.reduce<Array<(typeof shownLines)[number] & { net: number; runningBalance: number }>>((acc, l) => {
    const previous = acc.at(-1)?.runningBalance ?? openingBalance;
    const net = isDebitNormal ? l.debit - l.credit : l.credit - l.debit;
    acc.push({
      ...l,
      net,
      runningBalance: previous + net,
    });
    return acc;
  }, []);

  const totalDebit  = lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = lines.reduce((s, l) => s + l.credit, 0);
  const closingBalance = openingBalance + rows.reduce((s, r) => s + r.net, 0);

  // All-time balance
  const allTimeSums = allTimeAgg._sum;
  const allTimeBalance = isDebitNormal
    ? (allTimeSums.debit ?? 0) - (allTimeSums.credit ?? 0)
    : (allTimeSums.credit ?? 0) - (allTimeSums.debit ?? 0);

  // Period label
  const periodLabel =
    month > 0
      ? `${MONTHS[month - 1]} ${year}`
      : year !== now.getFullYear()
        ? `Year ${year}`
        : "All time";

  const availableYears = [now.getFullYear() - 1, now.getFullYear()];

  // Explicit ledger-row shape so the synthetic opening-balance row and the real
  // journal lines share one type. `journalEntry` is null only for the opening
  // row; `runningBalance` has a real home on the type instead of being attached
  // untyped.
  type LedgerRow = {
    id: string;
    journalEntry: { id: string; entryNumber: string; date: Date; description: string; reference: string | null } | null;
    description: string | null;
    debit: number;
    credit: number;
    net: number;
    runningBalance: number;
  };

  const openingRow: LedgerRow = {
    id: "__opening__",
    journalEntry: null,
    description: null,
    debit: 0,
    credit: 0,
    net: 0,
    runningBalance: openingBalance,
  };

  const ledgerRows: LedgerRow[] =
    lines.length === 0
      ? []
      : openingBalance !== 0
        ? [openingRow, ...rows]
        : rows;

  // Most-recent postings for the summary rail activity trail.
  const recentActivity = [...rows]
    .slice(-6)
    .reverse()
    .map((r) => ({
      label: `${r.journalEntry.id ? docNo(r.journalEntry.entryNumber) : HIDDEN_COST}, ${r.net < 0 ? "−" : "+"}${formatMoney(Math.abs(r.net), currency)}`,
      at: new Date(r.journalEntry.date).toLocaleDateString("en-UG", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    }));

  const rowDate = (row: LedgerRow) =>
    !row.journalEntry
      ? "—"
      : new Date(row.journalEntry.date).toLocaleDateString("en-UG", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });
  // Each entry number opens that journal entry's own page.
  const entryHref = (entryId: string) => `/finance/journal/${entryId}`;
  const entryLink = (entry: { id: string; entryNumber: string }, className: string) =>
    entry.id ? <Link href={entryHref(entry.id)} className={className}>{docNo(entry.entryNumber)}</Link> : null;
  const signed = (amount: number) => `${amount < 0 ? "−" : ""}${formatMoney(Math.abs(amount), currency)}`;

  return (
    <div className="space-y-4">
      <RecordAddress kind="account" id={id} orgId={user.orgId} />
      <RecordActionBar
        backHref="/finance/accounts"
        title={`${account.code} ${account.name}`}
        status={{ label: TYPE_LABELS[account.type] ?? account.type, tone: toneFor(TYPE_TONES, account.type) }}
        secondary={
          <Link href="/finance/reports/pl" className={quietButton}>
            Profit and loss
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
              <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Ledger, {month > 0 || year !== now.getFullYear() ? periodLabel : "all time"}</p>
              {/* Which month and year the lines below cover. */}
              <form method="GET" className="flex flex-wrap items-center gap-2">
                <select name="month" aria-label="Month" defaultValue={month} className={fieldClass}>
                  <option value="0">All months</option>
                  {MONTHS.map((m, i) => (
                    <option key={i} value={i + 1}>{m}</option>
                  ))}
                </select>
                <select name="year" aria-label="Year" defaultValue={year} className={fieldClass}>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
                <button type="submit" className={quietButton}>Apply</button>
                {(month > 0 || year !== now.getFullYear()) && (
                  <Link href={`/finance/accounts/${id}`} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">
                    Clear
                  </Link>
                )}
              </form>
            </div>

            <DataTable
              frameless
              rows={ledgerRows}
              getRowKey={(row) => row.id}
              empty="No posted transactions for this period."
              rowClassName={(row) => (row.id === "__opening__" ? "bg-[var(--panel-strong)]/50" : undefined)}
              columns={[
                {
                  key: "date",
                  header: "Date",
                  // Beside the summary a laptop has no room for these two
                  // columns: the date and entry number sit under the description.
                  headerClassName: "hidden 2xl:table-cell",
                  className: "hidden whitespace-nowrap text-[var(--ink-muted)] 2xl:table-cell",
                  cell: (row) => rowDate(row),
                },
                {
                  key: "entry",
                  header: "Entry",
                  headerClassName: "hidden 2xl:table-cell",
                  className: "hidden 2xl:table-cell",
                  cell: (row) =>
                    !row.journalEntry ? null : entryLink(row.journalEntry, "mono font-semibold text-[var(--ink)] hover:text-[var(--accent)] hover:underline"),
                },
                {
                  key: "description",
                  header: "Description",
                  cell: (row) =>
                    !row.journalEntry ? (
                      <span className="italic text-[var(--ink-muted)]">Opening balance</span>
                    ) : (
                      <>
                        <p className="font-medium text-[var(--ink)]">{row.journalEntry.description}</p>
                        <p className="text-[0.75rem] text-[var(--ink-muted)] 2xl:hidden">
                          {rowDate(row)}{row.journalEntry.id ? ", " : ""}
                          {entryLink(row.journalEntry, "mono hover:text-[var(--accent)] hover:underline")}
                        </p>
                        {row.journalEntry.reference && !isSystemEntryReference(row.journalEntry.reference) && (
                          <p className="text-[0.75rem] text-[var(--ink-muted)]">{row.journalEntry.reference}</p>
                        )}
                      </>
                    ),
                },
                {
                  key: "memo",
                  header: "Note",
                  headerClassName: "hidden 2xl:table-cell",
                  className: "hidden text-[var(--ink-muted)] 2xl:table-cell",
                  cell: (row) => (row.id === "__opening__" ? null : row.description || "—"),
                },
                {
                  key: "debit",
                  header: "Debit",
                  align: "right",
                  className: "tabular-nums whitespace-nowrap",
                  cell: (row) =>
                    row.id === "__opening__" ? null : row.debit > 0 ? (
                      <span className="font-medium text-[var(--ink)]">{formatMoney(row.debit, currency)}</span>
                    ) : (
                      <span className="text-[var(--ink-muted)]">—</span>
                    ),
                },
                {
                  key: "credit",
                  header: "Credit",
                  align: "right",
                  className: "tabular-nums whitespace-nowrap",
                  cell: (row) =>
                    row.id === "__opening__" ? null : row.credit > 0 ? (
                      <span className="text-[var(--ink-muted)]">{formatMoney(row.credit, currency)}</span>
                    ) : (
                      <span className="text-[var(--ink-muted)]">—</span>
                    ),
                },
                {
                  key: "balance",
                  header: "Balance",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums",
                  cell: (row) =>
                    row.id === "__opening__" ? (
                      <span className="font-semibold tabular-nums text-[var(--ink-muted)]">
                        {formatMoney(openingBalance, currency)}
                      </span>
                    ) : (
                      <span
                        className={`font-semibold tabular-nums ${
                          row.runningBalance >= 0 ? "text-[var(--ink)]" : "text-red-600 dark:text-red-400"
                        }`}
                      >
                        {signed(row.runningBalance)}
                      </span>
                    ),
                },
              ]}
              tableFooter={
                <tr>
                  {/* Three of the four leading columns only show on a wide
                      screen, so the label takes one cell and the spacer the rest. */}
                  <td className="px-4 py-3 font-bold text-[var(--ink)]">Totals</td>
                  <td colSpan={3} className="hidden 2xl:table-cell" />
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums text-[var(--ink)]">
                    {formatMoney(totalDebit, currency)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums text-[var(--ink-muted)]">
                    {formatMoney(totalCredit, currency)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-3 text-right text-sm font-bold tabular-nums ${
                      closingBalance >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {signed(closingBalance)}
                  </td>
                </tr>
              }
              renderMobileCard={(row) =>
                !row.journalEntry ? (
                  <div className="flex items-baseline justify-between gap-3 bg-[var(--panel-strong)]/50 px-4 py-3">
                    <p className="text-[0.8125rem] italic text-[var(--ink-muted)]">Opening balance</p>
                    <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink-muted)]">{formatMoney(openingBalance, currency)}</p>
                  </div>
                ) : (
                  <div className="px-4 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{row.journalEntry.description}</p>
                      <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">
                        {row.debit > 0 ? `Debit ${formatMoney(row.debit, currency)}` : row.credit > 0 ? `Credit ${formatMoney(row.credit, currency)}` : "—"}
                      </p>
                    </div>
                    <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem] text-[var(--ink-muted)]">
                      <p className="min-w-0 [overflow-wrap:anywhere]">
                        {rowDate(row)}{row.journalEntry.id ? ", " : ""}
                        {entryLink(row.journalEntry, "mono hover:text-[var(--accent)]")}
                      </p>
                      <p className={`shrink-0 tabular-nums ${row.runningBalance >= 0 ? "" : "text-red-600 dark:text-red-400"}`}>
                        Balance {signed(row.runningBalance)}
                      </p>
                    </div>
                  </div>
                )
              }
            />
          </div>
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{
              label: "All-time balance",
              value: signed(allTimeBalance),
              tone: allTimeBalance >= 0 ? "good" : "crit",
            }}
            rows={[
              { label: "Code", value: <span className="mono">{account.code}</span> },
              { label: "Kind", value: TYPE_LABELS[account.type] ?? account.type },
              { label: "Normal balance", value: isDebitNormal ? "Debit" : "Credit" },
              { label: "Entries posted", value: allTimeCount },
              ...(account.parent
                ? [{ label: "Sits under", value: `${account.parent.code} ${account.parent.name}` }]
                : []),
              ...(account.description ? [{ label: "Note", value: account.description }] : []),
              { label: `${periodLabel} debits`, value: formatMoney(totalDebit, currency) },
              { label: `${periodLabel} credits`, value: formatMoney(totalCredit, currency) },
              {
                label: "Closing balance",
                value: (
                  <span className={closingBalance >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}>
                    {signed(closingBalance)}
                  </span>
                ),
              },
              { label: `${periodLabel} lines`, value: lines.length },
            ]}
            activity={recentActivity}
          />
        </div>
      </div>
    </div>
  );
}

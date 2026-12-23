
import { canFollow } from "@/lib/nav/page-guards";
import { loadOrgZone } from "@/lib/org-zone";
import { calendarDateIn, endOfMonthIn, startOfMonthIn, yearRange } from "@/lib/date-ranges";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { JournalEntryStatus } from "@prisma/client";
import { getCurrentUserRole } from "@/lib/session";

import { orgDb } from "@/lib/db";
import { canAccessAccountantFinance, canAccessFinanceHub } from "@/lib/finance/routes";
import { createManualEntry, isSystemEntryReference } from "@/lib/accounting/post";
import { journalPageIds } from "@/lib/accounting/journal-list-order";
import { deleteJournalEntryAction, postJournalEntryAction, voidJournalEntryAction } from "./actions";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { RowActionsMenu, MenuActionButton, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { NewJournalEntryModal } from "./NewJournalEntryModal";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { parsePeriodInt } from "@/lib/date-eat";

import { icontains } from "@/lib/db/search";
import { readFailed } from "@/lib/read-failed";
import { can } from "@/lib/permissions";
import { hiddenSalaryEntryIds, isSalaryAccount } from "@/lib/finance/salary-privacy";
const MONTHS = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];

const STATUSES: JournalEntryStatus[] = ["DRAFT", "POSTED", "VOID"];

const STATUS_LABELS: Record<JournalEntryStatus, string> = {
  DRAFT:  "Draft",
  POSTED: "Posted",
  VOID:   "Void",
};

const STATUS_TONES: Record<JournalEntryStatus, BadgeTone> = {
  DRAFT:  "warning",
  POSTED: "success",
  VOID:   "neutral",
};

export const dynamic = "force-dynamic";

export default async function JournalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const { user } = await getCurrentUserRole();
  if (!canAccessFinanceHub(user)) redirect("/dashboard");
  if (!user.orgId) redirect("/dashboard");
  // Accountant-only surface — matches the hidden nav tab.
  if (!canAccessAccountantFinance(user)) redirect("/finance");
  const db = orgDb(user.orgId);

  const sp = await searchParams;
  const now    = new Date();
  const year   = parsePeriodInt(sp.year, now.getFullYear());
  const month  = parsePeriodInt(sp.month, 0); // 0 = all months
  const statusFilter = sp.status ?? "all";
  const searchQ = (sp.q ?? "").trim();
  // The organisation's own currency, not a literal. A tenant whose books are
  // kept in KES was shown every figure on this page labelled UGX.
  const currency =
    (await prisma.organization.findUnique({
      where: { id: user.orgId ?? "" },
      select: { baseCurrency: true },
    }).catch(readFailed("(app)/finance/journal/page.tsx", null)))?.baseCurrency ?? "UGX";
  const page = parsePage(sp.page);
  const pageSize = parsePageSize(sp.size);

  // ── Date ranges ───────────────────────────────────────────────────────────
  const periodFilter =
    month > 0
      ? { gte: new Date(year, month - 1, 1), lte: new Date(year, month, 0, 23, 59, 59) }
      : { gte: new Date(year, 0, 1), lte: new Date(year, 11, 31, 23, 59, 59) };

  const tz = await loadOrgZone(user.orgId);
  const thisMonthStart = startOfMonthIn(now, tz);
  const lastMonthStart = startOfMonthIn(now, tz, -1);
  const lastMonthEnd   = endOfMonthIn(now, tz, -1);
  const ytdStart       = yearRange(calendarDateIn(now, tz).year, tz).start;

  // ── Server actions ────────────────────────────────────────────────────────
  async function createEntry(fd: FormData) {
    "use server";
    const { user: _u, org } = await requireOrgSession();
    await assertModule(_u.orgId, "INVOICING");
    if (!_u.orgId) return { error: "Your account is not attached to a workspace." };
    // The page redirects a non-accountant at render, but a server action is
    // callable on its own — the render guard never runs for a direct
    // invocation, so raising a journal entry needs the same check here that
    // decides who may see the screen.
    if (!canAccessAccountantFinance(_u)) return { error: "You do not have access to the journal." };
    assertOrgCanMutate({ access: org.access, userRole: _u.role, userAccessMode: _u.accessMode, kind: "GENERAL" });

    const description = (fd.get("description") as string)?.trim();
    const dateStr     = fd.get("date") as string;
    const reference   = ((fd.get("reference") as string) || "").trim() || null;

    // A bare return here made the client treat the result as success and clear
    // the form, so a description of only spaces looked like a saved entry.
    if (!description) return { error: "Enter a description for this entry." };
    if (!dateStr) return { error: "Choose a date for this entry." };

    const lines: { accountId: string; debit: number; credit: number; description: string }[] = [];
    for (let i = 0; i < 10; i++) {
      const accountId = ((fd.get(`lines[${i}][accountId]`) as string) || "").trim();
      if (!accountId) continue;
      const debit  = parseFloat((fd.get(`lines[${i}][debit]`)  as string) || "0") || 0;
      const credit = parseFloat((fd.get(`lines[${i}][credit]`) as string) || "0") || 0;
      const desc   = ((fd.get(`lines[${i}][description]`) as string) || "").trim();
      if (debit > 0 || credit > 0) lines.push({ accountId, debit, credit, description: desc });
    }
    if (!can.viewSalaries(_u)) {
      const used = await prisma.chartOfAccount.findMany({ where: { orgId: _u.orgId, id: { in: lines.map((l) => l.accountId) } }, select: { code: true, name: true } });
      if (used.some(isSalaryAccount)) return { error: "Ask an administrator to let you record salaries." };
    }
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return { error: "Choose a date for this entry." };

    // Accounts checked against the organisation, the number from the shared
    // allocator, system references refused: lib/accounting/post.ts.
    const created = await prisma.$transaction((tx) =>
      createManualEntry(tx, { orgId: _u.orgId as string, userId: _u.id, date, description, reference, lines }),
    );
    if (created.status === "TOO_FEW_LINES") return { error: "At least 2 lines are required." };
    if (created.status === "NOT_BALANCED")
      return { error: `Entry is not balanced — debits ${created.totalDebit.toFixed(2)} ≠ credits ${created.totalCredit.toFixed(2)}.` };
    if (created.status === "UNKNOWN_ACCOUNT") return { error: "One of the accounts is not in your chart of accounts. Reload and try again." };
    if (created.status === "RESERVED_REFERENCE")
      return { error: "That reference is used by the system for payments and refunds. Choose another reference." };
    const entry = { id: created.id };
    const entryNumber = created.entryNumber;
    const totalDebit = created.totalAmount;

    await writeSystemAuditEvent({
      orgId: _u.orgId,
      actorUserId: _u.id,
      entityType: "JournalEntry",
      entityId: entry.id,
      action: "JOURNAL_ENTRY_CREATED",
      summary: `${entryNumber} — ${description} (${totalDebit.toLocaleString()})`,
    });
    revalidatePath("/finance/journal");
    return { ok: true };
  }

  // Posting, voiding and deleting a draft are shared with the page of one
  // entry (./actions.ts).
  const postEntry = postJournalEntryAction;
  const voidEntry = voidJournalEntryAction;
  const deleteEntry = deleteJournalEntryAction;


  // ── Data fetch ────────────────────────────────────────────────────────────
  const searchWhere = searchQ
    ? {
        OR: [
          { description: icontains(searchQ) },
          { reference:   icontains(searchQ) },
          { entryNumber: icontains(searchQ) },
        ],
      }
    : {};

  // Salary entries are for those who may see salaries (ADR-016).
  const hiddenIds = await hiddenSalaryEntryIds(user, user.orgId);
  const seen = hiddenIds.length ? { id: { notIn: hiddenIds } } : {};
  const entriesWhere = {
    ...seen,
    ...(statusFilter !== "all" ? { status: statusFilter as JournalEntryStatus } : {}),
    date: periodFilter,
    ...searchWhere,
  };

  const [
    entries,
    total,
    filteredPostedStats,
    accounts,
    thisMonthStats,
    lastMonthStats,
    ytdStats,
    draftCount,
    voidCount,
    statusCounts,
  ] = await Promise.all([
    // Newest day first, and within a day the entry made last
    // (lib/accounting/journal-list-order.ts); the rows then load by id.
    journalPageIds(
      prisma,
      {
        orgId: user.orgId,
        from: periodFilter.gte,
        to: periodFilter.lte,
        status: statusFilter !== "all" ? (statusFilter as JournalEntryStatus) : undefined,
        search: searchQ || undefined,
        excludeIds: hiddenIds,
      },
      { skip: (page - 1) * pageSize, take: pageSize },
    ).then(async (ids) => {
      const rows = await db.journalEntry.findMany({
        where: { id: { in: ids } },
        include: {
          lines: {
            include: { account: { select: { code: true, name: true } } },
            orderBy: { debit: "desc" },
          },
        },
      });
      const byId = new Map(rows.map((row) => [row.id, row]));
      return ids.flatMap((id) => byId.get(id) ?? []);
    }),
    db.journalEntry.count({ where: entriesWhere }),
    // Whole-dataset "posted total" for the filtered view (simple, non-converted
    // sum → SQL aggregate); stays correct after the list is paginated.
    db.journalEntry.aggregate({
      where: { AND: [entriesWhere, { status: "POSTED" }] },
      _sum: { totalAmount: true },
    }),
    db.chartOfAccount.findMany({ where: { isActive: true }, orderBy: { code: "asc" } })
      .then((rows) => (can.viewSalaries(user) ? rows : rows.filter((a) => !isSalaryAccount(a)))),
    db.journalEntry.aggregate({
      where: { ...seen, status: "POSTED", date: { gte: thisMonthStart } },
      _sum: { totalAmount: true },
      _count: true,
    }),
    db.journalEntry.aggregate({
      where: { ...seen, status: "POSTED", date: { gte: lastMonthStart, lte: lastMonthEnd } },
      _sum: { totalAmount: true },
      _count: true,
    }),
    db.journalEntry.aggregate({
      where: { ...seen, status: "POSTED", date: { gte: ytdStart } },
      _sum: { totalAmount: true },
      _count: true,
    }),
    db.journalEntry.count({ where: { ...seen, status: "DRAFT" } }),
    db.journalEntry.count({ where: { ...seen, status: "VOID" } }),
    // For the counts on the status tabs: the same period and search as the list.
    db.journalEntry.groupBy({ by: ["status"], where: { ...seen, date: periodFilter, ...searchWhere }, _count: { _all: true } }),
  ]);

  // ── KPI computations ──────────────────────────────────────────────────────
  const thisMonthAmt = thisMonthStats._sum.totalAmount ?? 0;
  const lastMonthAmt = lastMonthStats._sum.totalAmount ?? 0;
  const ytdAmt       = ytdStats._sum.totalAmount ?? 0;
  const ytdCount     = ytdStats._count;
  const avgEntryAmt  = ytdCount > 0 ? ytdAmt / ytdCount : 0;

  const momChange =
    lastMonthAmt > 0
      ? ((thisMonthAmt - lastMonthAmt) / lastMonthAmt) * 100
      : null;

  // Period label
  const periodLabel =
    month > 0
      ? `${MONTHS[month - 1]} ${year}`
      : `Year ${year}`;

  const availableYears = [now.getFullYear() - 1, now.getFullYear()];

  // Filtered summary — whole-dataset posted total (not just the current page)
  const filteredTotal = filteredPostedStats._sum.totalAmount ?? 0;

  const pageView = paginationView(page, total, pageSize);
  const journalHrefFilters = {
    month: month > 0 ? String(month) : "",
    year: String(year),
    status: statusFilter !== "all" ? statusFilter : "",
    q: searchQ,
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const journalHref = pageHrefBuilder("/finance/journal", journalHrefFilters);
  const journalHrefSize = sizeHrefBuilder("/finance/journal", journalHrefFilters);

  // The other filters a tab, a search or a period change has to carry along.
  const thisYear = now.getFullYear();
  const listHref = (status: string, query: string) => {
    const p = new URLSearchParams();
    if (month > 0) p.set("month", String(month));
    if (year !== thisYear) p.set("year", String(year));
    if (status !== "all") p.set("status", status);
    if (query) p.set("q", query);
    if (pageSize !== PAGE_SIZE) p.set("size", String(pageSize));
    const qs = p.toString();
    return qs ? `/finance/journal?${qs}` : "/finance/journal";
  };
  const countFor = (status: string) => statusCounts.find((row) => row.status === status)?._count._all ?? 0;
  const tabCounts: Record<string, number> = {
    all: statusCounts.reduce((sum, row) => sum + row._count._all, 0),
    DRAFT: countFor("DRAFT"),
    POSTED: countFor("POSTED"),
    VOID: countFor("VOID"),
  };

  type Entry = (typeof entries)[number];
  const lineTotals = (entry: Entry) => {
    const debit  = entry.lines.reduce((s, l) => s + l.debit,  0);
    const credit = entry.lines.reduce((s, l) => s + l.credit, 0);
    return { debit, credit, balanced: Math.abs(debit - credit) < 0.01 };
  };
  const entryDate = (entry: Entry) =>
    new Date(entry.date).toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" });
  const statusBadges = (entry: Entry) => (
    <span className="inline-flex shrink-0 items-center gap-1">
      <StatusBadge tone={toneFor(STATUS_TONES, entry.status)}>{STATUS_LABELS[entry.status] ?? entry.status}</StatusBadge>
      {!lineTotals(entry).balanced ? <StatusBadge tone="danger">Does not balance</StatusBadge> : null}
    </span>
  );
  // The system's own references (pay:…, refund:…) are record ids, not words.
  const shownReference = (entry: Entry) =>
    entry.reference && !isSystemEntryReference(entry.reference) ? entry.reference : null;

  // Each entry has a page of its own; its lines also open in place under it.
  const entryHref = (entry: Entry) => `/finance/journal/${entry.id}`;
  const entryLines = (entry: Entry) => {
    const totals = lineTotals(entry);
    return (
      <details className="mt-1">
        <summary className="cursor-pointer text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">
          Show the {entry.lines.length} line{entry.lines.length === 1 ? "" : "s"}
        </summary>
        <div className="mt-2 max-w-xl rounded-lg border border-[var(--line)] text-[0.75rem]">
          {entry.lines.map((line) => (
            <div key={line.id} className="flex items-baseline justify-between gap-3 border-b border-[var(--line)] px-3 py-1.5">
              <p className="min-w-0 [overflow-wrap:anywhere]">
                <span className="mono text-[var(--ink)]">{line.account.code}</span>
                <span className="ml-1.5 text-[var(--ink)]">{line.account.name}</span>
                {line.description ? <span className="ml-1.5 text-[var(--ink-muted)]">{line.description}</span> : null}
              </p>
              <p className="shrink-0 whitespace-nowrap tabular-nums text-[var(--ink)]">
                {line.debit > 0 ? <>Debit {formatMoney(line.debit, currency)}</> : null}
                {line.debit > 0 && line.credit > 0 ? ", " : null}
                {line.credit > 0 ? <>Credit {formatMoney(line.credit, currency)}</> : null}
              </p>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-3 px-3 py-1.5 font-semibold text-[var(--ink)]">
            <p>Totals</p>
            <p className="shrink-0 whitespace-nowrap tabular-nums">
              Debit {formatMoney(totals.debit, currency)}, Credit {formatMoney(totals.credit, currency)}
            </p>
          </div>
          {!totals.balanced ? (
            <p className="px-3 pb-2 text-right font-semibold text-red-600 dark:text-red-400">
              Out by {formatMoney(Math.abs(totals.debit - totals.credit), currency)}
            </p>
          ) : null}
        </div>
      </details>
    );
  };

  // Named so the same actions render in the desktop table AND the mobile card.
  const renderEntryActions = (entry: Entry) => {
    const canVoid = entry.status === "POSTED" && !isSystemEntryReference(entry.reference);
    if (entry.status !== "DRAFT" && !canVoid) return null;
    return (
      <RowActionsMenu label={`Entry ${entry.entryNumber}`}>
        {entry.status === "DRAFT" && (
          <form action={postEntry}>
            <input type="hidden" name="id" value={entry.id} />
            <MenuActionButton icon="save" tone="accent">Post entry</MenuActionButton>
          </form>
        )}
        {canVoid && (
          <form action={voidEntry}>
            <input type="hidden" name="id" value={entry.id} />
            <ConfirmSubmitButton
              message={`Void entry ${entry.entryNumber}? A reversing entry is posted to cancel it. This cannot be undone.`}
              confirmLabel="Void entry"
              className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-[var(--panel-strong)] disabled:opacity-60 text-[var(--ink)]"
            >
              Void entry
            </ConfirmSubmitButton>
          </form>
        )}
        {entry.status === "DRAFT" && (
          <MenuDestructiveRow>
            <form action={deleteEntry}>
              <input type="hidden" name="id" value={entry.id} />
              <ConfirmSubmitButton
                message="Delete this draft entry? This cannot be undone."
                className="w-full px-3 py-1.5 text-left text-sm text-red-600 hover:bg-red-500/10 dark:text-red-400"
              >
                Delete draft
              </ConfirmSubmitButton>
            </form>
          </MenuDestructiveRow>
        )}
      </RowActionsMenu>
    );
  };

  const quietButton =
    "rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  const selectClass =
    "h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
  const periodForm = (
    <form method="GET" action="/finance/journal" className="flex flex-wrap items-center gap-1.5">
      {searchQ ? <input type="hidden" name="q" value={searchQ} /> : null}
      {statusFilter !== "all" ? <input type="hidden" name="status" value={statusFilter} /> : null}
      {pageSize !== PAGE_SIZE ? <input type="hidden" name="size" value={pageSize} /> : null}
      <select name="month" aria-label="Month" defaultValue={month} className={selectClass}>
        <option value="0">All months</option>
        {MONTHS.map((m, i) => (
          <option key={i} value={i + 1}>{m}</option>
        ))}
      </select>
      <select name="year" aria-label="Year" defaultValue={year} className={selectClass}>
        {availableYears.map((y) => (
          <option key={y} value={y}>{y}</option>
        ))}
      </select>
      <button type="submit" className={quietButton}>Apply</button>
      {(month > 0 || statusFilter !== "all" || searchQ) && (
        <Link href="/finance/journal" className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
      )}
    </form>
  );
  const entryWord = (n: number) => `${n} entr${n === 1 ? "y" : "ies"}`;

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      {accounts.length === 0 ? (
        <p className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-2.5 text-[0.8125rem] text-[var(--ink-muted)]">
          Set up your{" "}
          <Link href="/finance/accounts" className="font-semibold text-[var(--accent)] hover:underline">
            accounts
          </Link>{" "}
          before you record journal entries.
        </p>
      ) : null}

      <StatCards columns={4} cards={[
          {
            label: "Posted this month",
            value: formatMoneyCompact(thisMonthAmt, currency),
            sub: `${entryWord(thisMonthStats._count)}${
              momChange !== null
                ? `, ${momChange >= 0 ? "+" : ""}${momChange.toFixed(1)}% on last month`
                : ""
            }`,
          },
          {
            label: "Posted this year",
            value: formatMoneyCompact(ytdAmt, currency),
            sub: `${entryWord(ytdCount)} in ${now.getFullYear()}`,
          },
          {
            label: "Drafts to post",
            value: draftCount,
            tone: draftCount > 0 ? "warn" : "neutral",
            muted: draftCount === 0,
            sub: draftCount > 0 ? "check them, then post" : "nothing waiting",
            href: "/finance/journal?status=DRAFT",
          },
          {
            label: "Average entry this year",
            value: formatMoneyCompact(avgEntryAmt, currency),
            sub: `${entryWord(voidCount)} voided`,
          },
        ]} />

      <DocListToolbar
        action="/finance/journal"
        q={searchQ}
        hidden={{
          month: month > 0 ? String(month) : "",
          year: year !== thisYear ? String(year) : "",
          status: statusFilter !== "all" ? statusFilter : "",
          size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
        }}
        clearHref={listHref(statusFilter, "")}
        label="Search journal entries"
        placeholder="Search number, description or reference"
        phonePlaceholder="Search entries"
        navLabel="Show entries"
        tabs={[
          { key: "all", label: "All" },
          ...STATUSES.map((s) => ({ key: s as string, label: STATUS_LABELS[s] })),
        ].map((t) => ({
          ...t,
          href: listHref(t.key, searchQ),
          active: statusFilter === t.key,
          count: tabCounts[t.key] ?? 0,
        }))}
        extra={
          <>
            {periodForm}
            {can.exportData(user) ? <a
              href={`/api/lists/export?${new URLSearchParams({ type: "journal", year: String(year), ...(month > 0 ? { month: String(month) } : {}), ...(statusFilter !== "all" ? { status: statusFilter } : {}), ...(searchQ ? { q: searchQ } : {}) }).toString()}`}
              className={quietButton}
              title="Download the entries in this list as a spreadsheet file"
            >
              Export
            </a> : null}
          </>
        }
        primary={accounts.length > 0 ? (
          <NewJournalEntryModal accounts={accounts} salaries={can.viewSalaries(user)} createEntry={createEntry} triggerClassName="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold" />
        ) : undefined}
        phonePrimary={accounts.length > 0 ? (
          <NewJournalEntryModal accounts={accounts} salaries={can.viewSalaries(user)} createEntry={createEntry} triggerClassName="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold" />
        ) : undefined}
      />
      {/* The toolbar shows the period on a laptop only; a phone gets it here. */}
      <div className="flex flex-wrap items-center gap-2 lg:hidden">{periodForm}</div>

      {/* What the list is showing, and what it adds up to. */}
      {total > 0 && (
        <p className="px-1 text-[0.8125rem] text-[var(--ink-muted)]">
          {periodLabel}: {entryWord(total)}
          {filteredTotal > 0 ? (
            <>, posted total <span className="font-semibold tabular-nums text-[var(--ink)]">{formatMoney(filteredTotal, currency)}</span></>
          ) : null}
        </p>
      )}

      <DataTable stickyHeader
        rows={entries}
        getRowKey={(entry) => entry.id}
        empty={
          searchQ || statusFilter !== "all" || month > 0 ? (
            <>No journal entries match. <Link href="/finance/journal" className="text-[var(--accent)] hover:underline">Show all entries</Link></>
          ) : (
            <>No journal entries in {periodLabel}.</>
          )
        }
        columns={[
          {
            key: "number",
            header: "Entry",
            className: "align-top whitespace-nowrap",
            // The date sits under the number, as on the other lists, so the
            // description keeps room to read on one or two lines.
            cell: (entry) => (
              <>
                <Link href={entryHref(entry)} className="mono font-semibold text-[var(--ink)] hover:text-[var(--accent)] hover:underline">
                  {entry.entryNumber}
                </Link>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{entryDate(entry)}</p>
              </>
            ),
          },
          {
            key: "description",
            header: "What it is for",
            className: "align-top min-w-[14rem]",
            cell: (entry) => (
              <>
                <p className="font-medium text-[var(--ink)] [overflow-wrap:anywhere]">{entry.description}</p>
                {entryLines(entry)}
              </>
            ),
          },
          {
            key: "reference",
            header: "Reference",
            headerClassName: "hidden xl:table-cell",
            className: "hidden align-top text-[var(--ink-muted)] xl:table-cell",
            cell: (entry) => (shownReference(entry) ? <span className="mono">{shownReference(entry)}</span> : "—"),
          },
          {
            key: "status",
            header: "Status",
            className: "align-top",
            cell: (entry) => statusBadges(entry),
          },
          {
            key: "amount",
            header: "Amount",
            align: "right",
            className: "align-top whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (entry) => formatMoney(entry.totalAmount, currency),
          },
        ]}
        renderMobileCard={(entry) => (
          <div className="relative px-4 py-3 pr-14">
            <div className="flex items-baseline justify-between gap-3">
              <Link href={entryHref(entry)} className="mono text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere] hover:text-[var(--accent)]">
                {entry.entryNumber}
              </Link>
              <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoney(entry.totalAmount, currency)}</p>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
              <p className="text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                {entryDate(entry)}, {entry.description}
                {shownReference(entry) ? <>, <span className="mono">{shownReference(entry)}</span></> : null}
              </p>
              {statusBadges(entry)}
            </div>
            {entryLines(entry)}
            <div className="absolute right-2 top-3">{renderEntryActions(entry)}</div>
          </div>
        )}
        actions={renderEntryActions}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="entries"
        hrefForPage={journalHref}
        pageSize={pageSize}
        hrefForSize={journalHrefSize}
      />

      {/* The pages an entry is usually checked against. */}
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--line)] px-1 pt-3 text-[0.8125rem]">
        <span className="text-[var(--ink-muted)]">See also</span>
        {canFollow("/finance/accounts", user) ? <Link href="/finance/accounts" className="font-semibold text-[var(--ink)] hover:text-[var(--accent)]">Accounts</Link> : null}
        <Link href="/finance/reports/pl" className="font-semibold text-[var(--ink)] hover:text-[var(--accent)]">Profit and loss</Link>
        <Link href="/finance/reports/balance-sheet" className="font-semibold text-[var(--ink)] hover:text-[var(--accent)]">Balance sheet</Link>
        <Link href="/finance/bank" className="font-semibold text-[var(--ink)] hover:text-[var(--accent)]">Bank accounts</Link>
        <Link href="/finance/expenses" className="font-semibold text-[var(--ink)] hover:text-[var(--accent)]">Expenses</Link>
      </p>
    </section>
  );
}

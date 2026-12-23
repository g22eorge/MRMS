import Link from "next/link";
import { docNo } from "@/lib/document-number-display";
import { notFound, redirect } from "next/navigation";
import type { JournalEntryStatus } from "@prisma/client";

import { getCurrentUserRole } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { canAccessAccountantFinance, canAccessFinanceHub } from "@/lib/finance/routes";
import { loadJournalEntry } from "@/lib/accounting/journal-entry";
import { formatMoney } from "@/lib/currency";
import { formatEATDateTime } from "@/lib/date-eat";
import { DataTable } from "@/components/ui/DataTable";
import { toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { RecordSummaryRail, type RelatedDoc } from "@/components/record/RecordSummaryRail";
import { RowActionsMenu, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { deleteJournalEntryAction, postJournalEntryAction, voidJournalEntryAction } from "../actions";
import { readFailed } from "@/lib/read-failed";
import { hiddenSalaryEntryIds } from "@/lib/finance/salary-privacy";

export const dynamic = "force-dynamic";

// The same words and colours as the journal list.
const STATUS_LABELS: Record<JournalEntryStatus, string> = {
  DRAFT: "Draft",
  POSTED: "Posted",
  VOID: "Void",
};

const STATUS_TONES: Record<JournalEntryStatus, BadgeTone> = {
  DRAFT: "warning",
  POSTED: "success",
  VOID: "neutral",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";

export default async function JournalEntryPage({ params }: { params: Promise<{ id: string }> }) {
  // The same checks as the journal list this page is opened from.
  const { user } = await getCurrentUserRole();
  if (!canAccessFinanceHub(user)) redirect("/dashboard");
  if (!user.orgId) redirect("/dashboard");
  if (!canAccessAccountantFinance(user)) redirect("/finance");
  const orgId = user.orgId;

  const { id } = await params;
  const entry = await loadJournalEntry(orgId, id, user);
  if (!entry || (await hiddenSalaryEntryIds(user, orgId)).includes(entry.id)) notFound();

  const currency =
    (await prisma.organization.findUnique({
      where: { id: orgId },
      select: { baseCurrency: true },
    }).catch(readFailed("(app)/finance/journal/[id]/page.tsx", null)))?.baseCurrency ?? "UGX";

  const entryDate = new Date(entry.date).toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" });
  type Line = (typeof entry.lines)[number];
  const amount = (value: number) =>
    value > 0 ? <span className="font-medium text-[var(--ink)]">{formatMoney(value, currency)}</span> : <span className="text-[var(--ink-muted)]">—</span>;

  // Offered exactly when the list offers them: a draft is posted or deleted,
  // a posted entry written by hand is voided.
  const isDraft = entry.status === "DRAFT";
  const canVoid = entry.status === "POSTED" && !entry.isSystemEntry;
  const primary = isDraft ? (
    <form action={postJournalEntryAction}>
      <input type="hidden" name="id" value={entry.id} />
      <button type="submit" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">
        Post entry
      </button>
    </form>
  ) : null;
  const overflow = isDraft || canVoid ? (
    <RowActionsMenu label={`Entry ${entry.entryNumber}`}>
      {canVoid && (
        <form action={voidJournalEntryAction}>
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
      {isDraft && (
        <MenuDestructiveRow>
          <form action={deleteJournalEntryAction}>
            <input type="hidden" name="id" value={entry.id} />
            {/* The page is gone once the draft is: go back to the list. */}
            <input type="hidden" name="back" value="list" />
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
  ) : null;

  const related: RelatedDoc[] = [
    ...(entry.source?.record && entry.source.href && !entry.reverses
      ? [{ label: entry.source.record, sub: entry.source.label, href: entry.source.href }]
      : []),
    ...(entry.voidedBy
      ? [{ label: entry.voidedBy.entryNumber, sub: "the entry that voided it", href: `/finance/journal/${entry.voidedBy.id}` }]
      : []),
    ...(entry.reverses
      ? [{ label: entry.reverses.entryNumber, sub: "the entry this one voids", href: `/finance/journal/${entry.reverses.id}` }]
      : []),
  ];

  const totalsTone = entry.balanced ? "text-[var(--ink)]" : "text-red-600 dark:text-red-400";

  return (
    <div className="space-y-4 pb-24 lg:pb-8">
      <RecordActionBar
        backHref="/finance/journal"
        title={`Journal entry ${entry.entryNumber}`}
        status={{ label: STATUS_LABELS[entry.status] ?? entry.status, tone: toneFor(STATUS_TONES, entry.status) }}
        primary={primary}
        overflow={overflow}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <div className={`${cardClass} px-4 py-3`}>
            <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{entry.description}</p>
            <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-muted)]">
              {entryDate}
              {entry.shownReference ? <>, reference <span className="mono">{entry.shownReference}</span></> : null}
            </p>
            {/* What wrote it, in words; the void of an entry says so below. */}
            {entry.source && !entry.reverses ? (
              <p className="mt-2 text-[0.8125rem] text-[var(--ink-muted)]">
                Written by the system: {entry.source.label}
                {entry.source.record ? (
                  <>
                    ,{" "}
                    {entry.source.href ? (
                      <Link href={entry.source.href} className="font-semibold text-[var(--ink)] hover:text-[var(--accent)]">
                        {entry.source.record}
                      </Link>
                    ) : (
                      <span className="font-semibold text-[var(--ink)]">{entry.source.record}</span>
                    )}
                  </>
                ) : null}
                .
              </p>
            ) : null}
            {entry.voidedBy ? (
              <p className="mt-2 text-[0.8125rem] text-[var(--ink-muted)]">
                Voided. Cancelled by entry{" "}
                <Link href={`/finance/journal/${entry.voidedBy.id}`} className="mono font-semibold text-[var(--ink)] hover:text-[var(--accent)]">
                  {entry.voidedBy.entryNumber}
                </Link>
                .
              </p>
            ) : null}
            {entry.reverses ? (
              <p className="mt-2 text-[0.8125rem] text-[var(--ink-muted)]">
                Cancels entry{" "}
                <Link href={`/finance/journal/${entry.reverses.id}`} className="mono font-semibold text-[var(--ink)] hover:text-[var(--accent)]">
                  {entry.reverses.entryNumber}
                </Link>
                , which was voided.
              </p>
            ) : null}
          </div>

          <div className={cardClass}>
            <div className="border-b border-[var(--line)] px-4 py-2.5">
              <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">
                {entry.lines.length} line{entry.lines.length === 1 ? "" : "s"}
              </p>
            </div>
            <DataTable<Line>
              frameless
              rows={entry.lines}
              getRowKey={(line) => line.id}
              empty="This entry has no lines."
              columns={[
                {
                  key: "account",
                  header: "Account",
                  // The line's note sits under its account, so a narrow table
                  // keeps room for it instead of breaking it letter by letter.
                  className: "min-w-[12rem]",
                  cell: (line) => (
                    <>
                      <Link href={`/finance/accounts/${line.accountId}`} className="hover:text-[var(--accent)]">
                        <span className="mono font-semibold text-[var(--ink)]">{line.accountCode}</span>
                        <span className="ml-1.5 text-[var(--ink)]">{line.accountName}</span>
                      </Link>
                      {line.description ? (
                        <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{line.description}</p>
                      ) : null}
                    </>
                  ),
                },
                {
                  key: "debit",
                  header: "Debit",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums",
                  cell: (line) => amount(line.debit),
                },
                {
                  key: "credit",
                  header: "Credit",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums",
                  cell: (line) => amount(line.credit),
                },
              ]}
              tableFooter={
                <tr>
                  <td className="px-4 py-3 font-bold text-[var(--ink)]">Totals</td>
                  <td className={`whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums ${totalsTone}`}>{formatMoney(entry.totalDebit, currency)}</td>
                  <td className={`whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums ${totalsTone}`}>{formatMoney(entry.totalCredit, currency)}</td>
                </tr>
              }
              renderMobileCard={(line) => (
                <div className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <Link href={`/finance/accounts/${line.accountId}`} className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere] hover:text-[var(--accent)]">
                      <span className="mono">{line.accountCode}</span> {line.accountName}
                    </Link>
                    <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">
                      {line.debit > 0 ? `Debit ${formatMoney(line.debit, currency)}` : null}
                      {line.debit > 0 && line.credit > 0 ? ", " : null}
                      {line.credit > 0 ? `Credit ${formatMoney(line.credit, currency)}` : null}
                    </p>
                  </div>
                  {line.description ? (
                    <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{line.description}</p>
                  ) : null}
                </div>
              )}
            />
            {/* The table's totals row shows on a laptop only; a phone gets it here. */}
            {entry.lines.length > 0 ? (
              <div className="border-t border-[var(--line)] px-4 py-3 text-[0.8125rem] lg:hidden">
                <div className={`flex items-baseline justify-between gap-3 font-bold ${totalsTone}`}>
                  <p>Total debits</p>
                  <p className="tabular-nums">{formatMoney(entry.totalDebit, currency)}</p>
                </div>
                <div className={`mt-1 flex items-baseline justify-between gap-3 font-bold ${totalsTone}`}>
                  <p>Total credits</p>
                  <p className="tabular-nums">{formatMoney(entry.totalCredit, currency)}</p>
                </div>
              </div>
            ) : null}
            {!entry.balanced ? (
              <p className="border-t border-[var(--line)] px-4 py-2 text-right text-[0.8125rem] font-semibold text-red-600 dark:text-red-400">
                Does not balance: out by {formatMoney(Math.abs(entry.totalDebit - entry.totalCredit), currency)}
              </p>
            ) : null}
          </div>
        </div>

        <div className="min-w-0 lg:sticky lg:top-4 lg:order-first lg:self-start">
          <RecordSummaryRail
            headline={{ label: "Amount", value: formatMoney(entry.totalAmount, currency) }}
            rows={[
              { label: "Number", value: <span className="mono">{docNo(entry.entryNumber)}</span> },
              { label: "Date", value: entryDate },
              ...(entry.shownReference ? [{ label: "Reference", value: <span className="mono">{entry.shownReference}</span> }] : []),
              ...(entry.source ? [{ label: "From", value: entry.source.label }] : []),
              { label: "Status", value: STATUS_LABELS[entry.status] ?? entry.status },
              { label: "Recorded by", value: entry.createdByName ?? "—" },
              { label: "Recorded", value: formatEATDateTime(entry.createdAt) },
              ...(entry.postedAt ? [{ label: "Posted", value: formatEATDateTime(entry.postedAt) }] : []),
              { label: "Balances", value: entry.balanced ? "Yes" : "No" },
            ]}
            related={related}
          />
        </div>
      </div>
    </div>
  );
}

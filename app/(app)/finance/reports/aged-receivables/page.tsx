import Link from "next/link";
import { redirect } from "next/navigation";

import { PrintReportButton } from "@/components/reports/PrintReportButton";
import { StatCards } from "@/components/ui/StatCards";
import { requireOrgSession } from "@/lib/org-context";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { formatEATDocDate } from "@/lib/date-eat";
import { AGE_BUCKETS, AGE_BUCKET_LABEL, loadAgedReceivables } from "@/lib/finance/aged-receivables";
import { can } from "@/lib/permissions";
import { canAccessFinanceHub } from "@/lib/finance/routes";
import { shortId } from "@/lib/routing/short-ref";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";

export const dynamic = "force-dynamic";

/**
 * Aged receivables: each client with what they still owe, split by how long
 * it has been overdue, as at today. The rule and the figures are
 * lib/finance/aged-receivables; the spreadsheet download reads the same.
 */
export default async function AgedReceivablesPage({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  if (!canAccessFinanceHub(user)) redirect("/dashboard");

  // ADR-012: that branch's invoices and sales for someone limited to one;
  // anyone else every branch, or the one picked with ?branch=<id> (checked).
  const branchView = await resolveBranchView(orgId, user, (await searchParams).branch);
  const currency = org.baseCurrency;
  const asAt = new Date();
  const { rows, totals } = await loadAgedReceivables({ orgId, baseCurrency: currency, zone: org.timezone, asAt, branchId: branchView.where.branchId });
  const overdue = totals.total - totals.notDue;
  const hasData = rows.length > 0;
  const asAtWords = formatEATDocDate(asAt);
  const canOpenClients = can.viewClientInfo(user);

  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const amount = (value: number) => (value ? formatMoney(value, currency) : "—");

  // "No client on the document" is not a client (AK1i).
  const named = rows.filter((row) => row.clientId).length;
  const clientCountWords = named === rows.length
    ? `${named} client${named === 1 ? "" : "s"}`
    : named === 0 ? "No client named" : `${named} client${named === 1 ? "" : "s"}, and some with none`;

  return (
    <div className="print-area space-y-4">
      {/* The section tabs name the page on screen; paper needs its own heading. */}
      <div className="hidden print:block">
        <p className="text-base font-bold text-[var(--ink)]">Aged receivables</p>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">As at {asAtWords}</p>
        {branchView.branchName ? <p className="text-[0.8125rem] text-[var(--ink-muted)]">Branch: {branchView.branchName}</p> : null}
      </div>

      {/* ── Toolbar: the date on the left, Download and Print on the right ── */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">As at {asAtWords}</p>
        {branchView.showPicker ? (
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:order-last max-sm:basis-full" />
        ) : branchView.showLimitNote && branchView.branchName ? (
          <BranchNote name={branchView.branchName} />
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {can.exportData(user) ? <a
            href={`/api/finance/statements/export?type=aged-receivables${branchQuery(branchView)}`}
            className="inline-flex items-center rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
            title="Download these figures as a spreadsheet file"
          >
            Download
          </a> : null}
          <PrintReportButton label="Print" />
        </div>
      </div>

      {!hasData ? (
        <div className={`${cardClass} px-4 py-12 text-center`}>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">Nobody owes anything today.</p>
        </div>
      ) : (
        <>
          <StatCards
            columns={4}
            cards={[
              { key: "total", label: "Total owed", value: formatMoneyCompact(totals.total, currency), sub: clientCountWords, tone: "accent" },
              { key: "notDue", label: "Not yet due", value: formatMoneyCompact(totals.notDue, currency), sub: "due today or later", tone: "neutral", muted: totals.notDue === 0 },
              { key: "overdue", label: "Overdue", value: formatMoneyCompact(overdue, currency), sub: "past the due date", tone: overdue > 0 ? "warn" : "good", muted: overdue === 0 },
              { key: "over90", label: "Over 90 days overdue", value: formatMoneyCompact(totals.over90, currency), sub: "the oldest debts", tone: totals.over90 > 0 ? "crit" : "good", muted: totals.over90 === 0 },
            ]}
          />

          {/* ── The table: scrolls inside its own card on a narrow screen ── */}
          <section className={cardClass}>
            <div className={cardHeadClass}>What each client owes, {asAtWords}</div>
            <p className="border-b border-[var(--line)] px-4 py-2 text-[0.75rem] text-[var(--ink-muted)]">In {currency}. Aged from the due date, or with none, the days to pay after issue.</p>
            <div className="overflow-x-auto">
              <table className="w-full text-[0.8125rem]">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[0.6875rem] text-[var(--ink-muted)]">
                    <th className="px-3 py-2 text-left font-medium sm:px-4">Client</th>
                    {AGE_BUCKETS.map((bucket) => (
                      <th key={bucket} className="whitespace-nowrap px-3 py-2 text-right font-medium sm:px-4">{AGE_BUCKET_LABEL[bucket]}</th>
                    ))}
                    <th className="whitespace-nowrap px-3 py-2 text-right font-medium sm:px-4">Total owed</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.clientId ?? "none"} className="border-b border-[var(--line)]/50 last:border-0">
                      <td className="px-3 py-2 sm:px-4">
                        {row.clientId && canOpenClients ? (
                          <Link href={`/clients/${shortId(row.clientId)}`} className="text-[var(--ink)] hover:underline">{row.client}</Link>
                        ) : (
                          <span className="text-[var(--ink)]">{row.client}</span>
                        )}
                        <span className="ml-2 text-[0.75rem] text-[var(--ink-muted)]">{row.documents} document{row.documents === 1 ? "" : "s"}</span>
                      </td>
                      {AGE_BUCKETS.map((bucket) => (
                        <td key={bucket} className="whitespace-nowrap px-3 py-2 text-right tabular-nums sm:px-4">{amount(row[bucket])}</td>
                      ))}
                      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-[var(--ink)] sm:px-4">{formatMoney(row.total, currency)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-[var(--line)] bg-[var(--panel-strong)]/50 font-semibold text-[var(--ink)]">
                    <td className="px-3 py-2.5 sm:px-4">Totals</td>
                    {AGE_BUCKETS.map((bucket) => (
                      <td key={bucket} className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:px-4">{amount(totals[bucket])}</td>
                    ))}
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums sm:px-4">{formatMoney(totals.total, currency)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </>
      )}

      {/* ── Related pages, as one quiet line ────────────────────────────── */}
      <nav aria-label="Related pages" className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
        {[
          { label: "Invoices", href: "/documents/invoices" },
          { label: "Profit and loss", href: "/finance/reports/pl" },
          { label: "Balance sheet", href: "/finance/reports/balance-sheet" },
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

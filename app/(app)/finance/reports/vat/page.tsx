import Link from "next/link";
import { redirect } from "next/navigation";

import { StatCards } from "@/components/ui/StatCards";
import { PrintReportButton } from "@/components/reports/PrintReportButton";
import { DataTable } from "@/components/ui/DataTable";
import { requireOrgSession } from "@/lib/org-context";
import { loadVatFigures } from "@/lib/finance/vat";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { parsePeriodInt } from "@/lib/date-eat";
import { resolveBranchView } from "@/lib/reports/branch-view";
import { BranchNote } from "@/components/shared/BranchPicker";

export const dynamic = "force-dynamic";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * VAT summary — document-computed (NOT journal-sourced), in base currency.
 * Output VAT is read from the tax already stored on paid sales/invoices
 * (Sale.vatAmount and InvoiceLine.taxAmount), less credit notes issued in the
 * period; input VAT from supplier bills. See lib/finance/vat.ts. This never touches the
 * ledger, where sale payments post revenue gross of VAT and VAT Payable (2100)
 * is currently unposted — so this is the only place the VAT actually charged is
 * surfaced. Output side is cash-basis (documents paid in the period); the
 * purchases side is by bill issue date.
 */
export default async function VatReportPage({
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

  const from = mode === "ytd" ? new Date(year, 0, 1) : new Date(year, month - 1, 1);
  const to = new Date(year, month, 0, 23, 59, 59);

  // Someone limited to a branch sees that branch's VAT only (finding 98).
  const view = await resolveBranchView(orgId, user);
  const figures = await loadVatFigures({ orgId, baseCurrency: currency, from, to, branchId: view.where.branchId ?? null });

  const posVat = figures.pos.vat;
  const posGross = figures.pos.gross;
  const invoiceVat = figures.invoices.vat;
  const invoiceGross = figures.invoices.gross;
  const outputVat = figures.output.vat;
  const grossRevenue = figures.output.gross;
  const netRevenue = figures.output.net;
  const inputVat = figures.purchases.vat;
  const purchasesNet = figures.purchases.net;
  const netVatPayable = figures.netPayable;
  const posNet = posGross - posVat;
  const invoiceNet = invoiceGross - invoiceVat;

  const hasData = posGross > 0 || invoiceGross > 0 || figures.credits.count > 0 || inputVat > 0 || purchasesNet > 0;

  const periodLabel = mode === "ytd" ? `Jan to ${MONTHS[month - 1]} ${year}` : `${MONTHS[month - 1]} ${year}`;

  type OutRow = { id: string; channel: string; gross: number; vat: number; net: number; kind: "channel" | "total" };
  const outputRows: OutRow[] = [
    { id: "pos", channel: "Point of Sale", gross: posGross, vat: posVat, net: posNet, kind: "channel" },
    { id: "invoices", channel: "Invoices", gross: invoiceGross, vat: invoiceVat, net: invoiceNet, kind: "channel" },
    ...(figures.credits.count > 0
      ? [{ id: "credits", channel: "Less credit notes", gross: -figures.credits.gross, vat: -figures.credits.vat, net: -(figures.credits.gross - figures.credits.vat), kind: "channel" as const }]
      : []),
    { id: "total", channel: "Total output", gross: grossRevenue, vat: outputVat, net: netRevenue, kind: "total" },
  ];

  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
  const selectClass = "min-h-10 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 text-[0.8125rem] text-[var(--ink)] sm:min-h-0 sm:py-1.5";
  const netVatLabel = `Net VAT ${netVatPayable >= 0 ? "payable" : "reclaimable"}`;
  const netVatColor = netVatPayable >= 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400";

  return (
    <div className="print-area space-y-4">
      {/* The section tabs name the page on screen; paper needs its own heading. */}
      <div className="hidden print:block">
        <p className="text-base font-bold text-[var(--ink)]">VAT</p>
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">{periodLabel}</p>
        {view.limited ? <p className="text-[0.8125rem] text-[var(--ink-muted)]">Branch: {view.branchName}</p> : null}
      </div>
      {view.showLimitNote && view.branchName ? <BranchNote name={view.branchName} className="no-print" /> : null}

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
          <button type="submit" className="min-h-10 rounded-lg bg-[var(--accent)] px-3.5 text-[0.8125rem] font-semibold text-black sm:min-h-0 sm:py-1.5">View</button>
        </form>

        <div className="flex rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-0.5">
          <Link
            href={`/finance/reports/vat?year=${year}&month=${month}&mode=month`}
            aria-current={mode === "month" ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-[0.75rem] font-semibold transition ${mode === "month" ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
          >
            Month
          </Link>
          <Link
            href={`/finance/reports/vat?year=${year}&month=${month}&mode=ytd`}
            aria-current={mode === "ytd" ? "page" : undefined}
            className={`rounded-md px-3 py-1.5 text-[0.75rem] font-semibold transition ${mode === "ytd" ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
          >
            Year to date
          </Link>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <a
            href={`/api/finance/statements/export?type=vat&year=${year}&month=${month}&mode=${mode}`}
            className="inline-flex items-center rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
            title="Download these figures as a spreadsheet file"
          >
            Download
          </a>
          <PrintReportButton label="Print" />
        </div>
      </div>

      {!hasData ? (
        <div className={`${cardClass} px-4 py-12 text-center`}>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">No sales, invoices or purchases in this period.</p>
        </div>
      ) : (
        <>
          {/* ── Headline figures (laptop) ──────────────────────────────────── */}
          <StatCards
            columns={4}
            cards={[
              { key: "net", label: "Net revenue (without VAT)", value: formatMoneyCompact(netRevenue, currency), tone: "good", muted: netRevenue === 0 },
              { key: "output", label: "VAT collected", value: formatMoneyCompact(outputVat, currency), tone: "accent", muted: outputVat === 0 },
              { key: "input", label: "VAT on purchases", value: formatMoneyCompact(inputVat, currency), tone: "neutral", muted: inputVat === 0 },
              { key: "payable", label: netVatLabel, value: formatMoneyCompact(Math.abs(netVatPayable), currency), tone: netVatPayable >= 0 ? "warn" : "good", muted: netVatPayable === 0 },
            ]}
          />

          {/* ── The same position for a phone and for paper ───────────────── */}
          <section className={`${cardClass} lg:hidden`}>
            <div className={cardHeadClass}>{netVatLabel}, {periodLabel}</div>
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 py-3">
              <div className="min-w-0">
                <p className={`text-[1.5rem] font-bold leading-none tabular-nums ${netVatColor}`}>
                  {netVatPayable < 0 ? "−" : ""}{formatMoney(Math.abs(netVatPayable), currency)}
                </p>
                <p className="mt-1.5 text-[0.8125rem] text-[var(--ink-muted)]">
                  Output VAT {formatMoneyCompact(outputVat, currency)} less input VAT {formatMoneyCompact(inputVat, currency)}
                </p>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                <div>
                  <p className="text-[0.75rem] text-[var(--ink-muted)]">Net revenue (without VAT)</p>
                  <p className="text-[0.9375rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(netRevenue, currency)}</p>
                </div>
                <div>
                  <p className="text-[0.75rem] text-[var(--ink-muted)]">Gross revenue</p>
                  <p className="text-[0.9375rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(grossRevenue, currency)}</p>
                </div>
              </div>
            </div>
          </section>

          {/* ── OUTPUT VAT BY CHANNEL: scrolls inside its own card when narrow ── */}
          <section className={cardClass}>
            <div className={cardHeadClass}>Output VAT: sales paid in {periodLabel}</div>
            <DataTable
              frameless
              noAutoCard
              dense
              rows={outputRows}
              getRowKey={(row) => row.id}
              rowClassName={(row) => (row.kind === "total" ? "bg-[var(--panel-strong)]/50" : undefined)}
              columns={[
                {
                  key: "channel",
                  header: "Where",
                  cell: (row) => <span className={row.kind === "total" ? "font-semibold text-[var(--ink)]" : "text-[var(--ink)]"}>{row.channel}</span>,
                },
                {
                  key: "gross",
                  header: "Gross (with VAT)",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums",
                  cell: (row) => <span className={row.kind === "total" ? "font-semibold tabular-nums text-[var(--ink)]" : "tabular-nums text-[var(--ink-muted)]"}>{formatMoney(row.gross, currency)}</span>,
                },
                {
                  key: "vat",
                  header: "VAT",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums",
                  cell: (row) => <span className={`tabular-nums text-[var(--ink)] ${row.kind === "total" ? "font-semibold" : "font-medium"}`}>{formatMoney(row.vat, currency)}</span>,
                },
                {
                  key: "net",
                  header: "Net (without VAT)",
                  align: "right",
                  className: "whitespace-nowrap tabular-nums",
                  cell: (row) => <span className={row.kind === "total" ? "font-semibold tabular-nums text-[var(--ink)]" : "tabular-nums"}>{formatMoney(row.net, currency)}</span>,
                },
              ]}
            />
          </section>

          {/* ── INPUT VAT / NET POSITION ───────────────────────────────────── */}
          <section className={cardClass}>
            <div className={cardHeadClass}>Input VAT: supplier bills issued in {periodLabel}</div>
            <dl className="divide-y divide-[var(--line)]">
              {[
                ["Net purchases (without VAT)", formatMoney(purchasesNet, currency)],
                ["Input VAT (reclaimable)", formatMoney(inputVat, currency)],
                ["Output VAT (collected)", formatMoney(outputVat, currency)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <dt className="text-[0.8125rem] text-[var(--ink-muted)]">{label}</dt>
                  <dd className="whitespace-nowrap text-[0.8125rem] font-semibold tabular-nums text-[var(--ink)]">{value}</dd>
                </div>
              ))}
              <div className="flex items-center justify-between gap-3 bg-[var(--panel-strong)]/50 px-4 py-3">
                <dt className="text-[0.8125rem] font-semibold text-[var(--ink)]">{netVatLabel}</dt>
                <dd className={`whitespace-nowrap text-[0.9375rem] font-bold tabular-nums ${netVatColor}`}>
                  {netVatPayable < 0 ? "−" : ""}{formatMoney(Math.abs(netVatPayable), currency)}
                </dd>
              </div>
            </dl>
          </section>

          <p className="px-1 text-[0.75rem] text-[var(--ink-muted)]">
            Output VAT: sales and invoices paid in the period. Input VAT: supplier bills issued in it. Read from documents, not the ledger.
          </p>
        </>
      )}

      {/* ── Related pages, as one quiet line ────────────────────────────── */}
      <nav aria-label="Related pages" className="no-print flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
        <Link
          href={`/finance/reports/pl?year=${year}&month=${month}`}
          className="inline-flex min-h-10 items-center whitespace-nowrap font-medium underline-offset-2 transition-colors hover:text-[var(--ink)] hover:underline sm:min-h-0"
        >
          Profit and loss
        </Link>
      </nav>
    </div>
  );
}

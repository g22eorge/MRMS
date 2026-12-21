import { loadScreenWords } from "@/lib/trades/screen-words";
import { linkRef } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import Link from "next/link";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";

import { StatCards } from "@/components/ui/StatCards";

import { formatMoneyCompact, getAppCurrency, normalizeCurrency, toBaseAmount } from "@/lib/currency";
import { calendarDateIn, monthLabel, startOfMonthIn } from "@/lib/date-ranges";
import { CASH_IN_PAYMENT } from "@/lib/finance/payment-kinds";
import { loadMoneyReceived } from "@/lib/finance/staff-revenue";
import { loadOverdueInvoiceTotals, loadReceivablesTotal } from "@/lib/finance/reconciliation";
import { loadAgedReceivables } from "@/lib/finance/aged-receivables";
import { routeLabel } from "@/lib/nav/registry";
import { prisma } from "@/lib/prisma";

import type { BranchScope } from "./data";
import { DashboardHero } from "./shared";

import { clientDisplayName } from "@/lib/client-name";
import { docNo } from "@/lib/document-number-display";
export async function FinanceDashboard({ orgId, branch = {} }: { orgId: string; branch?: BranchScope }) {
  // The org's own currency, not the process-wide default — every figure here
  // is converted into it below.
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
  const currency = normalizeCurrency(org?.baseCurrency, getAppCurrency());
  const toBase = (amount: number, curr?: string | null, rate?: number | null) =>
    toBaseAmount({ amount, currency: curr ?? null, baseCurrency: currency, exchangeRateToBase: rate ?? null });
  const today = new Date();
  const tz = await loadOrgZone(orgId);
  const sw = await loadScreenWords(orgId);
  const mtdStart = startOfMonthIn(today, tz);
  const mtdLabel = monthLabel(calendarDateIn(today, tz).year, calendarDateIn(today, tz).month);

  // Whole-ledger figures, not a display slice: the old take:50/take:20 rows
  // fed every total on this card, so anything past fifty invoices read low.
  // VOID invoices are excluded everywhere — a cancelled document is not
  // revenue, collected or outstanding.
  //
  // The two totals are summed by the database, per currency and rate, and
  // only open invoices are read for the list: this card read every invoice
  // ever issued on every visit, and grew slower each month (owner, 2026-12-20).
  const [invoiceTotals, issued, mtdPayments, received, receivables, overdue, aged] = await Promise.all([
    prisma.invoice.groupBy({
      by: ["currency", "exchangeRateToBase"],
      where: { orgId, ...branch, status: { not: "VOID" } },
      _sum: { totalAmount: true, paidAmount: true },
    }),
    // Only an issued invoice owes; a draft has not been sent. The newest 100
    // are plenty for the eight the card lists.
    prisma.invoice.findMany({
      where: { orgId, ...branch, status: "ISSUED" },
      select: { id: true, invoiceNumber: true, status: true, totalAmount: true, paidAmount: true, issuedAt: true, dueDate: true, currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT }, job: { select: { jobNumber: true, client: { select: { fullName: true, organization: true } } } } },
      orderBy: { issuedAt: "desc" },
      take: 100,
    }),
    // Money in only: REFUND-kind rows are cash back out (positive amount,
    // negated at read time) and must not inflate collections.
    prisma.payment.findMany({
      // receivedAt is when the money came in; createdAt is when it was typed.
      where: { orgId, ...branch, ...CASH_IN_PAYMENT, receivedAt: { gte: mtdStart } },
      select: { amount: true, method: true, currency: true, exchangeRateToBase: true, invoiceId: true, saleId: true },
    }),
    // The month's money received, less refunds: the same figure as every
    // other "Revenue" and "Money in" (owner 2026-12-08).
    loadMoneyReceived({ orgId, baseCurrency: currency, range: { start: mtdStart }, branchId: branch.branchId }),
    // Owed, overdue and their ages by the one rule every other screen uses
    // (lib/finance/reconciliation.ts): till sales with money owing count too,
    // and age runs from the due date (finding 91).
    loadReceivablesTotal(orgId, currency, branch.branchId),
    loadOverdueInvoiceTotals({ orgId, baseCurrency: currency, now: today, branchId: branch.branchId }),
    loadAgedReceivables({ orgId, baseCurrency: currency, zone: tz, asAt: today, branchId: branch.branchId }),
  ]);

  // Owed after credit notes, in base (lib/commercial/amount-owed).
  const balanceOf = (i: (typeof issued)[number]) => documentOwed(i, currency).base.owed;
  const totalInvoiced = invoiceTotals.reduce(
    (s, g) => s + toBase(Number(g._sum.totalAmount ?? 0), g.currency, g.exchangeRateToBase == null ? null : Number(g.exchangeRateToBase)),
    0,
  );
  // paidAmount is already in base currency; converting it again double-applied the rate.
  const totalCollected = invoiceTotals.reduce((s, g) => s + Number(g._sum.paidAmount ?? 0), 0);
  const totalOutstanding = receivables.total;
  const overdueCount = overdue.count;
  const ageingCurrent  = aged.totals.notDue + aged.totals.d1to30;
  const ageing30to60   = aged.totals.d31to60;
  const ageing60plus   = aged.totals.d61to90 + aged.totals.over90;
  // Single-source cash-in: every MTD payment counted once. The old total added
  // POS sale *billings* on top of the payments table that already contained
  // the POS *collections*, double-counting every till sale; and the "invoice
  // payments" row showed billed totals of paid invoices rather than cash.
  const payIn = (p: { amount: number; currency: string | null; exchangeRateToBase: number | null }) =>
    toBase(p.amount, p.currency, p.exchangeRateToBase);
  const invoiceRevenueMtd = received.repairs + received.otherInvoices;
  const posRevenueMtd  = received.pos;
  const mtdPaymentsTotal = received.total;
  const methodTotals = mtdPayments.reduce((acc, p) => { acc[p.method] = (acc[p.method] ?? 0) + payIn(p); return acc; }, {} as Record<string, number>);
  const unpaidInvoices = issued.filter(i => balanceOf(i) > 0);

  return (
    <div className="space-y-4">
      <DashboardHero
        title="Finance & Accounts"
        summary={`${formatMoneyCompact(totalOutstanding, currency)} outstanding · ${overdueCount} overdue invoices · ${formatMoneyCompact(mtdPaymentsTotal, currency)} collected MTD`}
        primaryHref="/documents/invoices"
        primaryLabel={routeLabel("/documents/invoices")}
        secondaryHref="/reports"
        secondaryLabel={routeLabel("/reports")}
        icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>}
      />

      {/* StatCards rather than a hand-rolled band with a `color` field. This
          reported state as the hue of a number and nothing else — "Overdue" in
          red-400 said nothing to anyone scanning, printing, or unable to see
          the hue. The shared component adds a rail and, for the two states that
          demand action, a word.

          Collected is not marked good on purpose: money already in the bank is
          the resting state of the figure, and a permanent green badge on it
          teaches the reader that the colours mean nothing. */}
      <StatCards
        columns={4}
        cards={[
          { label: "Total Invoiced", value: formatMoneyCompact(totalInvoiced, currency), href: "/documents/invoices" },
          { label: "Collected", value: formatMoneyCompact(totalCollected, currency), href: "/documents/invoices?status=PAID", sub: "paid to date" },
          {
            label: "Outstanding",
            value: formatMoneyCompact(totalOutstanding, currency),
            href: "/documents/invoices?status=ISSUED",
            tone: totalOutstanding > 0 ? "warn" : "good",
            muted: totalOutstanding === 0,
          },
          {
            label: "Overdue",
            value: String(overdueCount),
            href: "/documents/invoices",
            sub: "past due",
            tone: overdueCount > 0 ? "crit" : "good",
            muted: overdueCount === 0,
          },
        ]}
      />

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="dc-card px-3 py-2.5">
          <p className="mb-3 text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">Invoice Ageing</p>
          <div className="space-y-2">
            {[
              { label: "Not due, or up to 30 days late", amount: ageingCurrent, color: "bg-[var(--accent)]/10 border-[var(--accent)]/20 text-[var(--accent)]" },
              { label: "31–60 days late",     amount: ageing30to60, color: "bg-amber-500/10 border-amber-500/25 text-amber-600" },
              { label: "Over 60 days late",   amount: ageing60plus, color: "bg-red-500/10 border-red-500/20 text-red-400" },
            ].map(row => (
              <div key={row.label} className={`flex items-center justify-between rounded-lg border px-3 py-2.5 ${row.color}`}>
                <p className="text-xs font-medium">{row.label}</p>
                <p className="text-sm font-bold">{formatMoneyCompact(row.amount, currency)}</p>
              </div>
            ))}
            <div className="mt-2 flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2.5">
              <p className="text-xs font-semibold text-[var(--ink)]">Total Outstanding</p>
              <p className="text-sm font-black text-[var(--ink)]">{formatMoneyCompact(totalOutstanding, currency)}</p>
            </div>
          </div>
        </section>

        <section className="dc-card px-3 py-2.5">
          <p className="mb-3 text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">MTD Cash In, {mtdLabel}</p>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2.5">
              <p className="text-xs text-[var(--ink-muted)]">{sw.staged ? "Invoices and jobs, less refunds" : "Invoices and repairs, less refunds"}</p>
              <p className="text-sm font-bold text-emerald-600">{formatMoneyCompact(invoiceRevenueMtd, currency)}</p>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2.5">
              <p className="text-xs text-[var(--ink-muted)]">Till sales, less refunds</p>
              <p className="text-sm font-bold text-emerald-600">{formatMoneyCompact(posRevenueMtd, currency)}</p>
            </div>
            {Object.keys(methodTotals).length > 0 && (
              <p className="pt-1 text-[0.6875rem] text-[var(--ink-muted)]">Payments by method, before refunds</p>
            )}
            {Object.entries(methodTotals).map(([method, amount]) => (
              <div key={method} className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2">
                <p className="text-xs text-[var(--ink-muted)]">{method.replace(/_/g, " ")}</p>
                <p className="text-sm font-semibold text-[var(--ink)]">{formatMoneyCompact(amount, currency)}</p>
              </div>
            ))}
            <div className="mt-1 flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5">
              <p className="text-xs font-bold text-emerald-600">Total in MTD</p>
              <p className="text-sm font-black text-emerald-600">{formatMoneyCompact(mtdPaymentsTotal, currency)}</p>
            </div>
          </div>
        </section>
      </div>

      <section className="dc-card px-3 py-2.5">
        <div className="mb-3 flex items-center justify-between">
          <p className="text-[0.8125rem] font-bold tracking-[-0.01em] text-[var(--dc-ink)]">Unpaid Invoices</p>
          <Link href="/documents/invoices" className="text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">View all</Link>
        </div>
        {unpaidInvoices.length === 0 ? (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5">
            <p className="text-[0.8125rem] font-medium text-emerald-600">All invoices paid. Nothing outstanding.</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {unpaidInvoices.slice(0, 8).map(inv => {
              const balance = balanceOf(inv);
              const ageDays = Math.floor((today.getTime() - inv.issuedAt.getTime()) / 86400000);
              return (
                <Link key={inv.id} href={`/documents/invoices/${linkRef(inv.invoiceNumber, inv.id)}`} className="flex items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 transition hover:border-[var(--accent)]/35">
                  <div className="min-w-0">
                    <p className="mono truncate text-xs font-bold text-[var(--accent)]">{docNo(inv.invoiceNumber)}</p>
                    <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">{clientDisplayName(inv.job?.client)} · {inv.job?.jobNumber ?? "—"}</p>
                  </div>
                  <div className="ml-3 shrink-0 text-right">
                    <p className="text-xs font-semibold text-[var(--accent)]">{formatMoneyCompact(balance, currency)}</p>
                    <span className={`text-[0.75rem] font-medium ${ageDays > 60 ? "text-red-400" : ageDays > 30 ? "text-amber-600" : "text-[var(--ink-muted)]"}`}>{ageDays}d</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

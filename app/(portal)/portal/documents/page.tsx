import { plainStatus } from "@/lib/portal/status-label";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { loadPortalWords } from "@/lib/trades/org-trade";
import { requirePortalSession } from "@/lib/portal-auth";
import { requirePortalSection } from "@/lib/portal/sections";
import { CASH_IN_PAYMENT } from "@/lib/finance/payment-kinds";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/currency";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { getClientStatement } from "@/lib/commercial/statements";
import { portalDirectInvoiceWhere } from "@/lib/portal/invoices";
import { PortalHeader } from "@/components/portal/PortalHeader";

import { ShareButton } from "@/components/shared/ShareButton";

export const dynamic = "force-dynamic";
import { eatDateKey } from "@/lib/date-eat";

function fmtDate(d: Date | null) {
  return d ? eatDateKey(d) : "—";
}

export default async function PortalDocumentsPage() {
  const { portalUser, client, org, accessibleClients } = await requirePortalSession();
  const sections = await requirePortalSection(org.id, "documents");
  const tradePortal = (await loadScreenWords(org.id).catch(() => null))?.staged ?? false;

  const invoiceSelect = {
    id: true, invoiceNumber: true, subject: true, totalAmount: true, paidAmount: true, currency: true, status: true, issuedAt: true,
    exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
    payments: {
      where: { ...CASH_IN_PAYMENT },
      orderBy: { receivedAt: "desc" as const },
      select: { id: true, amount: true, currency: true, receivedAt: true, method: true },
    },
  };

  // Every document is scoped to THIS client + shop, aggregated across all their
  // repairs into one place. Downloads reuse the per-repair portal PDF routes.
  const jobs = await prisma.job.findMany({
    where: { orgId: org.id, clientId: client.id },
    orderBy: { receivedAt: "desc" },
    select: {
      id: true,
      jobNumber: true,
      invoice: { select: invoiceSelect },
      quotations: {
        // Internal drafts never reach the client, nor voided ones.
        where: { status: { notIn: ["DRAFT", "VOID"] } },
        orderBy: { createdAt: "desc" },
        select: { id: true, quoteNumber: true, totalAmount: true, currency: true, status: true, validUntil: true },
      },
    },
  });

  // Invoices raised straight to the customer, with no repair behind them. They
  // count in the billed total below, so they are listed and downloadable too.
  const directInvoices = await prisma.invoice.findMany({
    where: portalDirectInvoiceWhere(org.id, client.id),
    orderBy: { issuedAt: "desc" },
    select: invoiceSelect,
  });

  const invoices = [
    ...jobs
      // A draft or voided repair invoice has no download, so it is not listed.
      .filter((j) => j.invoice && j.invoice.status !== "DRAFT" && j.invoice.status !== "VOID")
      .map((j) => ({ ...j.invoice!, about: j.jobNumber, href: `/api/portal/invoice/${j.id}` })),
    ...directInvoices.map((inv) => ({ ...inv, about: inv.subject ?? "", href: `/api/portal/invoice-pdf/${inv.id}` })),
  ].sort((a, b) => b.issuedAt.getTime() - a.issuedAt.getTime());
  // Quotations made out to the customer with no repair behind them.
  const directQuotations = await prisma.quotation.findMany({
    where: { orgId: org.id, clientId: client.id, jobId: null, status: { notIn: ["DRAFT", "VOID"] } },
    orderBy: { createdAt: "desc" },
    select: { id: true, quoteNumber: true, totalAmount: true, currency: true, status: true, validUntil: true },
  });
  const quotations = [
    ...jobs.flatMap((j) => j.quotations.map((q) => ({ ...q, jobId: j.id as string | null, jobNumber: j.jobNumber as string | null }))),
    ...directQuotations.map((q) => ({ ...q, jobId: null, jobNumber: null })),
  ];
  // Things bought over the counter. They are in the billed total as well; the
  // paper for a purchase is its receipt, listed with the others below.
  const purchases = await prisma.sale.findMany({
    // The one rule for owed (lib/finance/reconciliation.ts): a cart nobody
    // has paid anything on is not a purchase and is not debt (finding 100).
    where: { orgId: org.id, clientId: client.id, status: { not: "VOID" }, payments: { some: CASH_IN_PAYMENT } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, saleNumber: true, status: true, totalAmount: true, paidAmount: true, currency: true, createdAt: true,
      exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      payments: invoiceSelect.payments,
    },
  });
  const receipts = [
    ...invoices.flatMap((inv) => inv.payments.map((p) => ({ ...p, invoiceNumber: inv.invoiceNumber }))),
    ...purchases.flatMap((sale) => sale.payments.map((p) => ({ ...p, invoiceNumber: sale.saleNumber }))),
  ].sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime());

  // Same builder the staff client page uses, so the customer and the shop
  // always quote the same balance.
  const statement = await getClientStatement(org.id, client.id, org.baseCurrency);

  const companyName = client.organization || client.fullName;
  const dlClass = "inline-flex min-h-10 items-center whitespace-nowrap rounded-lg border border-[var(--line)] px-2.5 text-[0.75rem] font-semibold text-[var(--accent)] hover:bg-[var(--panel-strong)]";
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const headClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.75rem] font-bold text-[var(--ink-muted)]";
  const emptyClass = "px-4 py-8 text-center text-[0.8125rem] text-[var(--ink-muted)]";
  const rowClass = "flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)]/60 px-4 py-2.5 text-[0.8125rem] last:border-0";

  // The business's word for its jobs (lib/trades): repairs, or jobs.
  const portalWords = await loadPortalWords(org.id);
  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
      <PortalHeader worksLabel={portalWords.Works} orgName={org.name} userName={portalUser.name} role={portalUser.role} company={companyName} active="documents" accounts={accessibleClients} activeClientId={client.id} sections={[...sections]} />
      <div>
        <h1 className="text-xl font-black text-[var(--ink)]">Documents</h1>
      </div>

      {/* Account summary — the figures staff see on this client, same source */}
      <section className={cardClass}>
        <div className="flex flex-wrap items-end justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">Balance due</p>
            <p className={`text-2xl font-black tabular-nums ${statement.totals.outstanding > 0 ? "text-red-500" : "text-emerald-600"}`}>
              {formatMoney(statement.totals.outstanding, statement.currency)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.8125rem]">
            <span className="whitespace-nowrap text-[var(--ink-muted)]">
              Billed <span className="font-semibold tabular-nums text-[var(--ink)]">{formatMoney(statement.totals.billed, statement.currency)}</span>
            </span>
            {statement.totals.credited ? (
              <span className="whitespace-nowrap text-[var(--ink-muted)]">
                Credited <span className="font-semibold tabular-nums text-[var(--ink)]">{formatMoney(statement.totals.credited, statement.currency)}</span>
              </span>
            ) : null}
            <span className="whitespace-nowrap text-[var(--ink-muted)]">
              Paid <span className="font-semibold tabular-nums text-emerald-600">{formatMoney(statement.totals.paid, statement.currency)}</span>
            </span>
          </div>
          <a
            href="/api/portal/statement?download=1"
            className="inline-flex min-h-10 items-center rounded-lg bg-[var(--accent)] px-3 text-[0.8125rem] font-bold text-[var(--accent-ink,#0f172a)] hover:opacity-90"
          >
            Download statement (PDF)
          </a>
          <ShareButton url="/api/portal/statement" />
        </div>
        {/* What is owed, by how long overdue: the same bands staff see. */}
        {statement.ageing.total > 0 ? (
          <div className="border-t border-[var(--line)] px-4 py-3">
            <p className="text-[0.75rem] text-[var(--ink-muted)]">Still owed, by how long overdue</p>
            <dl className={`mt-1.5 grid grid-cols-2 gap-x-4 gap-y-2 ${statement.ageing.credit > 0 ? "sm:grid-cols-3" : "sm:grid-cols-5"}`}>
              {statement.ageing.bands.map((band) => (
                <div key={band.key} className="min-w-0">
                  <dt className="text-[0.6875rem] text-[var(--ink-muted)]">{band.label}</dt>
                  <dd className={`text-[0.8125rem] font-semibold tabular-nums ${band.amount ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                    {band.amount ? formatMoney(band.amount, statement.currency) : "—"}
                  </dd>
                </div>
              ))}
              {/* Credit on other documents: the row then ends on the balance due. */}
              {statement.ageing.credit > 0 ? (
                <div className="min-w-0">
                  <dt className="text-[0.6875rem] text-[var(--ink-muted)]">Less credit held</dt>
                  <dd className="text-[0.8125rem] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                    -{formatMoney(statement.ageing.credit, statement.currency)}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
        ) : null}
      </section>

      {/* Quotations */}
      {quotations.length + invoices.length + purchases.length + receipts.length === 0 ? (
        <section className={cardClass}>
          <p className={emptyClass}>No documents yet.</p>
        </section>
      ) : null}

      {quotations.length > 0 ? (
      <section className={cardClass}>
        <p className={headClass}>Quotations ({quotations.length})</p>
        {(
          quotations.map((q) => (
            <div key={q.id} className={rowClass}>
              <div className="min-w-0">
                <span className="mono font-semibold text-[var(--ink)]">{q.quoteNumber}</span>
                <span className="ml-2 text-[var(--ink-muted)]">{[q.jobNumber, q.validUntil ? `valid until ${fmtDate(q.validUntil)}` : null].filter(Boolean).join(" · ")}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tabular-nums whitespace-nowrap text-[var(--ink)]">{formatMoney(q.totalAmount, q.currency)}</span>
                <span className="rounded-full bg-[var(--panel-strong)] px-2 py-0.5 text-[0.6875rem] font-bold text-[var(--ink-muted)]">{plainStatus(q.status)}</span>
                <a href={`/api/portal/quotation/${q.id}`} target="_blank" rel="noopener" className={dlClass}>↓ PDF</a>
                <ShareButton url={`/api/portal/quotation/${q.id}`} />
              </div>
            </div>
          ))
        )}
      </section>
      ) : null}

      {/* Invoices */}
      {invoices.length > 0 ? (
      <section className={cardClass}>
        <p className={headClass}>Invoices ({invoices.length})</p>
        {(
          invoices.map((inv) => {
            const owedNow = documentOwed(inv, org.baseCurrency);
            const outstanding = owedNow.doc.owed;
            // Cleared by a credit note on a cancelled trade job, not paid.
            const creditedOff = tradePortal && outstanding <= 0 && owedNow.credited > 0 && owedNow.netPaid < inv.totalAmount;
            return (
              <div key={inv.id} className={rowClass}>
                <div className="min-w-0">
                  <span className="mono font-semibold text-[var(--ink)]">{inv.invoiceNumber}</span>
                  <span className="ml-2 text-[var(--ink-muted)]">{inv.about ? `${inv.about} · ` : ""}{fmtDate(inv.issuedAt)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold tabular-nums whitespace-nowrap text-[var(--ink)]">{formatMoney(inv.totalAmount, inv.currency)}</span>
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[0.6875rem] font-bold ${outstanding > 0 ? "bg-red-500/15 text-red-500" : "bg-emerald-500/15 text-emerald-600"}`}>
                    {outstanding > 0 ? `${formatMoney(outstanding, inv.currency)} due` : creditedOff ? "Credited" : "Paid"}
                  </span>
                  <a href={inv.href} target="_blank" rel="noopener" className={dlClass}>↓ PDF</a>
                  <ShareButton url={inv.href} />
                </div>
              </div>
            );
          })
        )}
      </section>
      ) : null}

      {/* Shop purchases */}
      {purchases.length > 0 ? (
      <section className={cardClass}>
        <p className={headClass}>Shop purchases ({purchases.length})</p>
        {purchases.map((sale) => {
          const outstanding = sale.status === "RETURNED" ? 0 : documentOwed(sale, org.baseCurrency).doc.owed;
          return (
            <div key={sale.id} className={rowClass}>
              <div className="min-w-0">
                <span className="mono font-semibold text-[var(--ink)]">{sale.saleNumber}</span>
                <span className="ml-2 text-[var(--ink-muted)]">{fmtDate(sale.createdAt)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tabular-nums whitespace-nowrap text-[var(--ink)]">{formatMoney(sale.totalAmount, sale.currency)}</span>
                <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[0.6875rem] font-bold ${outstanding > 0 ? "bg-red-500/15 text-red-500" : "bg-emerald-500/15 text-emerald-600"}`}>
                  {outstanding > 0 ? `${formatMoney(outstanding, sale.currency)} due` : "Paid"}
                </span>
              </div>
            </div>
          );
        })}
      </section>
      ) : null}

      {/* Receipts */}
      {receipts.length > 0 ? (
      <section className={cardClass}>
        <p className={headClass}>Receipts ({receipts.length})</p>
        {(
          receipts.map((r) => (
            <div key={r.id} className={rowClass}>
              <div className="min-w-0">
                <span className="text-[var(--ink)]">{fmtDate(r.receivedAt)}</span>
                <span className="ml-2 text-[var(--ink-muted)]">{r.invoiceNumber} · {plainStatus(r.method)}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tabular-nums whitespace-nowrap text-[var(--ink)]">{formatMoney(r.amount, r.currency)}</span>
                <a href={`/api/portal/receipt/${r.id}`} target="_blank" rel="noopener" className={dlClass}>↓ Receipt</a>
                <ShareButton url={`/api/portal/receipt/${r.id}`} />
              </div>
            </div>
          ))
        )}
      </section>
      ) : null}

      {accessibleClients.length > 1 ? (
        <p className="text-center text-[0.6875rem] text-[var(--ink-muted)]">Documents for {companyName}.</p>
      ) : null}
    </div>
  );
}

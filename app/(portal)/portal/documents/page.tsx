import { plainStatus } from "@/lib/portal/status-label";
import { requirePortalSession } from "@/lib/portal-auth";
import { INCOMING_PAYMENT } from "@/lib/finance/payment-kinds";
import { prisma } from "@/lib/prisma";
import { formatMoney } from "@/lib/currency";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { getClientStatement } from "@/lib/commercial/statements";
import { PortalHeader } from "@/components/portal/PortalHeader";

import { ShareButton } from "@/components/shared/ShareButton";

export const dynamic = "force-dynamic";
import { eatDateKey } from "@/lib/date-eat";

function fmtDate(d: Date | null) {
  return d ? eatDateKey(d) : "—";
}

export default async function PortalDocumentsPage() {
  const { portalUser, client, org, accessibleClients } = await requirePortalSession();

  // Every document is scoped to THIS client + shop, aggregated across all their
  // repairs into one place. Downloads reuse the per-repair portal PDF routes.
  const jobs = await prisma.job.findMany({
    where: { orgId: org.id, clientId: client.id },
    orderBy: { receivedAt: "desc" },
    select: {
      id: true,
      jobNumber: true,
      invoice: {
        select: {
          id: true, invoiceNumber: true, totalAmount: true, paidAmount: true, currency: true, status: true, issuedAt: true,
          exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
          payments: {
            where: { ...INCOMING_PAYMENT },
            orderBy: { receivedAt: "desc" },
            select: { id: true, amount: true, currency: true, receivedAt: true, method: true },
          },
        },
      },
      quotations: {
        // Internal drafts never reach the client.
        where: { status: { not: "DRAFT" } },
        orderBy: { createdAt: "desc" },
        select: { id: true, quoteNumber: true, totalAmount: true, currency: true, status: true, validUntil: true },
      },
    },
  });

  const invoices = jobs
    .filter((j) => j.invoice)
    .map((j) => ({ ...j.invoice!, jobId: j.id, jobNumber: j.jobNumber }));
  const quotations = jobs.flatMap((j) => j.quotations.map((q) => ({ ...q, jobId: j.id, jobNumber: j.jobNumber })));
  const receipts = jobs.flatMap((j) =>
    (j.invoice?.payments ?? []).map((p) => ({ ...p, jobNumber: j.jobNumber, invoiceNumber: j.invoice!.invoiceNumber })),
  );

  // Same builder the staff client page uses, so the customer and the shop
  // always quote the same balance.
  const statement = await getClientStatement(org.id, client.id, org.baseCurrency);

  const companyName = client.organization || client.fullName;
  const dlClass = "inline-flex min-h-10 items-center whitespace-nowrap rounded-lg border border-[var(--line)] px-2.5 text-[0.75rem] font-semibold text-[var(--accent)] hover:bg-[var(--panel-strong)]";
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const headClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.75rem] font-bold text-[var(--ink-muted)]";
  const emptyClass = "px-4 py-8 text-center text-[0.8125rem] text-[var(--ink-muted)]";
  const rowClass = "flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)]/60 px-4 py-2.5 text-[0.8125rem] last:border-0";

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
      <PortalHeader orgName={org.name} userName={portalUser.name} role={portalUser.role} company={companyName} active="documents" accounts={accessibleClients} activeClientId={client.id} />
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
            href="/api/portal/statement"
            className="inline-flex min-h-10 items-center rounded-lg bg-[var(--accent)] px-3 text-[0.8125rem] font-bold text-[var(--accent-ink,#0f172a)] hover:opacity-90"
          >
            Download statement (PDF)
          </a>
          <ShareButton url="/api/portal/statement" />
        </div>
      </section>

      {/* Quotations */}
      {quotations.length + invoices.length + receipts.length === 0 ? (
        <section className={cardClass}>
          <p className={emptyClass}>No documents yet. Quotations, invoices and receipts for your repairs appear here.</p>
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
                <span className="ml-2 text-[var(--ink-muted)]">{q.jobNumber}{q.validUntil ? ` · valid until ${fmtDate(q.validUntil)}` : ""}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold tabular-nums whitespace-nowrap text-[var(--ink)]">{formatMoney(q.totalAmount, q.currency)}</span>
                <span className="rounded-full bg-[var(--panel-strong)] px-2 py-0.5 text-[0.6875rem] font-bold text-[var(--ink-muted)]">{plainStatus(q.status)}</span>
                <a href={`/api/portal/quotation/${q.jobId}`} target="_blank" rel="noopener" className={dlClass}>↓ PDF</a>
                <ShareButton url={`/api/portal/quotation/${q.jobId}`} />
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
            const outstanding = documentOwed(inv, org.baseCurrency).doc.owed;
            return (
              <div key={inv.id} className={rowClass}>
                <div className="min-w-0">
                  <span className="mono font-semibold text-[var(--ink)]">{inv.invoiceNumber}</span>
                  <span className="ml-2 text-[var(--ink-muted)]">{inv.jobNumber} · {fmtDate(inv.issuedAt)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold tabular-nums whitespace-nowrap text-[var(--ink)]">{formatMoney(inv.totalAmount, inv.currency)}</span>
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[0.6875rem] font-bold ${outstanding > 0 ? "bg-red-500/15 text-red-500" : "bg-emerald-500/15 text-emerald-600"}`}>
                    {outstanding > 0 ? `${formatMoney(outstanding, inv.currency)} due` : "Paid"}
                  </span>
                  <a href={`/api/portal/invoice/${inv.jobId}`} target="_blank" rel="noopener" className={dlClass}>↓ PDF</a>
                  <ShareButton url={`/api/portal/invoice/${inv.jobId}`} />
                </div>
              </div>
            );
          })
        )}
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

      <p className="text-center text-[0.6875rem] text-[var(--ink-muted)]">
        Showing documents for {companyName} only.
      </p>
    </div>
  );
}

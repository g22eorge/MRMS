// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";

import { runDataHeal } from "@/lib/data-heal";
import { prisma } from "@/lib/prisma";
import { getCurrentUserRole } from "@/lib/session";
import { checkCanRunOpsTools } from "@/lib/platform-admin";
import { DataTable } from "@/components/ui/DataTable";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { JobInvoiceResolutionFailed, listJobsAwaitingInvoice, resolveJobAwaitingInvoice, type JobInvoiceDecision } from "@/lib/commercial/legacy-job-invoices";
import { PAYMENT_METHODS, formatPaymentMethodLabel, parsePaymentMethod } from "@/lib/constants/payment-methods";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { flash, flashError } from "@/lib/flash";
import { formatEATDateTime } from "@/lib/date-eat";
export default async function DataHealPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; fixed?: string; pending?: string; checked?: string; dry?: string; at?: string; resynced?: string }>;
}) {
  const { user } = await getCurrentUserRole();
  // Platform operators everywhere; org ADMINs additionally on the
  // single-tenant care deployment (no second tenant exists to leak into).
  if (!(await checkCanRunOpsTools(user))) {
    redirect("/dashboard");
  }

  const feedback = await searchParams;

  // Jobs whose invoice was sent before sending issued one (issue #11): each
  // is marked by a person, in the signed-in user's own organisation.
  const orgId = user.orgId;
  const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } }) : null;
  const baseCurrency = normalizeCurrency(org?.baseCurrency, "UGX");
  const awaitingInvoice = orgId ? await listJobsAwaitingInvoice(prisma, orgId) : [];

  async function resolveAwaitingInvoice(formData: FormData) {
    "use server";
    const { user: actor } = await getCurrentUserRole();
    if (!(await checkCanRunOpsTools(actor)) || !actor.orgId) return;
    const actorOrgId = actor.orgId;
    const jobId = String(formData.get("jobId") ?? "").trim();
    const decisionRaw = String(formData.get("decision") ?? "").trim();
    if (!jobId || !["PAID", "OWED", "WRITE_OFF"].includes(decisionRaw)) {
      redirect(flashError("/settings/data-heal", "Choose paid, owed or write off."));
    }
    const decision = decisionRaw as JobInvoiceDecision;
    const paidOnRaw = String(formData.get("paidOn") ?? "").trim();
    const paidOn = paidOnRaw ? new Date(`${paidOnRaw}T12:00:00.000Z`) : null;
    if (paidOn && (Number.isNaN(paidOn.getTime()) || paidOn.getTime() > Date.now())) {
      redirect(flashError("/settings/data-heal", "Enter a payment date that is not in the future."));
    }
    const actorOrg = await prisma.organization.findUnique({ where: { id: actorOrgId }, select: { baseCurrency: true } });
    const result = await prisma
      .$transaction((tx) =>
        resolveJobAwaitingInvoice(tx, {
          orgId: actorOrgId,
          userId: actor.id,
          baseCurrency: normalizeCurrency(actorOrg?.baseCurrency, "UGX"),
          jobId,
          decision,
          paidOn,
          method: parsePaymentMethod(String(formData.get("method") ?? "CASH"), "CASH"),
        }),
      )
      .catch((error: unknown) => {
        if (error instanceof JobInvoiceResolutionFailed) return { status: "FAILED" as const, message: error.message };
        throw error;
      });
    if (result.status === "FAILED") redirect(flashError("/settings/data-heal", result.message));
    if (result.status === "NOT_FOUND") redirect(flashError("/settings/data-heal", "That job is no longer awaiting an invoice."));
    const done = result.decision === "PAID" ? "issued and recorded as paid" : result.decision === "OWED" ? "issued as owed" : "issued and written off";
    redirect(flash("/settings/data-heal", `${result.invoiceNumber} ${done}`));
  }

  const [unresolved, lastHealedAt, preview] = await Promise.all([
    prisma.job.count({
      where: { OR: [{ brand: "Unknown" }, { model: "Unknown" }, { deviceType: "OTHER" }] },
    }),
    prisma.auditLog.findFirst({
      where: { action: "DATA_HEAL_JOB_DEVICE_FIELDS" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    }),
    runDataHeal(prisma, { dryRun: true, limit: 25 }),
  ]);

  async function runDry() {
    "use server";
    const { user: actor } = await getCurrentUserRole();
    if (!(await checkCanRunOpsTools(actor))) return;
    const result = await runDataHeal(prisma, { dryRun: true, actorUserId: actor.id });
    redirect(
      `/settings/data-heal?mode=dry&checked=${result.checked}&fixed=${result.fixed}&pending=${result.pending}&resynced=${result.invoicesResynced ?? 0}&at=${Date.now()}`,
    );
  }

  async function runApply() {
    "use server";
    const { user: actor } = await getCurrentUserRole();
    if (!(await checkCanRunOpsTools(actor))) return;
    const result = await runDataHeal(prisma, { dryRun: false, actorUserId: actor.id });
    redirect(
      `/settings/data-heal?mode=apply&checked=${result.checked}&fixed=${result.fixed}&pending=${result.pending}&resynced=${result.invoicesResynced ?? 0}&at=${Date.now()}`,
    );
  }

  return (
    <div className="space-y-4">
      <div className="dc-card overflow-hidden px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[0.8125rem] font-bold text-[var(--ink)]">Fix data problems</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-[0.8125rem] font-semibold ${unresolved > 0 ? "border-amber-400/30 bg-amber-500/10 text-amber-700 dark:text-amber-400" : "border-emerald-400/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"}`}>
              {unresolved} unresolved
            </span>
            <span className="rounded-full border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-0.5 text-[0.8125rem] text-[var(--ink-muted)]">
              Last: {lastHealedAt ? formatEATDateTime(lastHealedAt.createdAt) : "Never"}
            </span>
          </div>
        </div>
      </div>

      <section className="dc-card px-3 py-2.5">
        {feedback.mode ? (
          <div className="mb-3 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-xs text-[var(--ink)]">
            {feedback.mode === "dry" ? "Dry check complete" : "Heal run complete"}: checked {feedback.checked ?? "0"},
            fixable {feedback.fixed ?? "0"}, pending {feedback.pending ?? "0"}
            {` · invoices resynced to paid: ${feedback.resynced ?? "0"}`}
            {feedback.at ? ` (run ${new Date(Number(feedback.at)).toLocaleTimeString()})` : ""}.
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <form action={runDry}>
            <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-2 text-sm">Run Dry Check</SubmitButton>
          </form>
          <form action={runApply}>
            <SubmitButton bare className="btn-premium rounded-lg px-3 py-2 text-sm font-semibold text-white">Run Heal Now</SubmitButton>
          </form>
        </div>
      </section>

      {awaitingInvoice.length > 0 ? (
        <section className="dc-card overflow-hidden">
          <div className="border-b border-[var(--line)] px-4 py-3">
            <p className="text-sm font-semibold text-[var(--ink)]">Jobs awaiting an invoice ({awaitingInvoice.length})</p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              Each has an invoice number and a bill but no invoice record, so it is in no receivables list or client statement. Mark each one:
              <strong> Paid</strong> issues the invoice and records the payment in full on the date given (the completion date if left empty);
              <strong> Owed</strong> issues it unpaid, and payment reminders will then go to the client;
              <strong> Write off</strong> issues it and cancels it with a credit note.
            </p>
          </div>
          <ul className="divide-y divide-[var(--line)]">
            {awaitingInvoice.map((job) => (
              <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="mono font-bold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">{job.jobNumber}</Link>
                  <p className="truncate text-[0.8125rem] text-[var(--ink-muted)]">
                    {job.clientName ?? "No client"} · {job.invoiceNumber} · {job.completedAt ? `completed ${job.completedAt.toLocaleDateString("en-GB")}` : job.status.toLowerCase()}
                  </p>
                  <p className="text-sm font-semibold tabular-nums text-[var(--ink)]">{formatMoney(job.clientBill, baseCurrency)}</p>
                </div>
                <form action={resolveAwaitingInvoice} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="jobId" value={job.id} />
                  <label className="text-xs text-[var(--ink-muted)]">
                    Decision
                    <select name="decision" required defaultValue="" className="mt-0.5 block rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-sm text-[var(--ink)]">
                      <option value="" disabled>Choose…</option>
                      <option value="PAID">Paid</option>
                      <option value="OWED">Owed</option>
                      <option value="WRITE_OFF">Write off</option>
                    </select>
                  </label>
                  <label className="text-xs text-[var(--ink-muted)]">
                    Paid on
                    <input type="date" name="paidOn" className="mt-0.5 block rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-sm text-[var(--ink)]" />
                  </label>
                  <label className="text-xs text-[var(--ink-muted)]">
                    Method
                    <select aria-label="Method" name="method" defaultValue="CASH" className="mt-0.5 block rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-sm text-[var(--ink)]">
                      {PAYMENT_METHODS.map((method) => (
                        <option key={method} value={method}>{formatPaymentMethodLabel(method)}</option>
                      ))}
                    </select>
                  </label>
                  <SubmitButton bare className="btn-premium rounded-lg px-3 py-2 text-sm font-semibold text-white">Save</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="dc-card overflow-hidden">
        <div className="border-b border-[var(--line)] px-4 py-3">
          <p className="text-sm font-semibold text-[var(--ink)]">Dry-run Preview</p>
          <p className="text-xs text-[var(--ink-muted)]">Showing up to 25 rows that can be healed right now.</p>
        </div>
        {(preview.resyncedInvoiceNumbers ?? []).length > 0 ? (
          <div className="border-b border-[var(--line)] px-4 py-3">
            <p className="text-[0.75rem] font-bold text-emerald-600">
              Paid-in-full invoices stranded as collectable ({preview.resyncedInvoiceNumbers.length})
            </p>
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">
              {(preview.resyncedInvoiceNumbers ?? []).join(", ")}
            </p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">Run Heal Now flips these to paid and drops them from Collections.</p>
          </div>
        ) : null}
        {(preview.noChargeJobsInvoiced ?? []).length > 0 ? (
          <div className="border-b border-[var(--line)] px-4 py-3">
            <p className="text-[0.75rem] font-bold text-emerald-600">
              No-charge jobs without an invoice ({preview.noChargeJobsInvoiced.length})
            </p>
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">{preview.noChargeJobsInvoiced.join(", ")}</p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">Run Heal Now issues each a PAID zero invoice, as new no-charge jobs get. Nothing is sent to the client.</p>
          </div>
        ) : null}
        {(preview.paidJobsRecorded ?? []).length > 0 ? (
          <div className="border-b border-[var(--line)] px-4 py-3">
            <p className="text-[0.75rem] font-bold text-emerald-600">
              Jobs marked paid by hand, with no invoice ({preview.paidJobsRecorded.length})
            </p>
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">{preview.paidJobsRecorded.join(", ")}</p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">Run Heal Now issues each invoice and records the payment on the date it was marked paid, with its receipt and ledger entry.</p>
          </div>
        ) : null}
        <DataTable
          frameless
          dense
          className="doc-list"
          rows={preview.changes}
          getRowKey={(change) => change.id}
          empty="No healable placeholder rows found."
          columns={[
            {
              key: "job",
              header: "Job #",
              cell: (change) => (
                <Link href={`/jobs/${linkRef(change.jobNumber, change.id)}`} className="mono font-bold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">{change.jobNumber}</Link>
              ),
            },
            {
              key: "from",
              header: "From",
              className: "text-[var(--ink-muted)]",
              cell: (change) => `${change.from.brand} / ${change.from.model} / ${change.from.deviceType}`,
            },
            {
              key: "to",
              header: "To",
              className: "text-[var(--ink)]",
              cell: (change) => `${change.to.brand} / ${change.to.model} / ${change.to.deviceType}`,
            },
          ]}
          renderMobileCard={(change) => (
            <div className="px-4 py-3">
              <Link href={`/jobs/${linkRef(change.jobNumber, change.id)}`} className="mono font-bold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">{change.jobNumber}</Link>
              <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">{change.from.brand} / {change.from.model} / {change.from.deviceType}</p>
              <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink)]">→ {change.to.brand} / {change.to.model} / {change.to.deviceType}</p>
            </div>
          )}
        />
      </section>
    </div>
  );
}

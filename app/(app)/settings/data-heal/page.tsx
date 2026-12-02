// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";

import { runDataHeal } from "@/lib/data-heal";
import { prisma } from "@/lib/prisma";
import { getCurrentUserRole } from "@/lib/session";
import { checkCanRunOpsTools } from "@/lib/platform-admin";
import { DataTable } from "@/components/ui/DataTable";

import { SubmitButton } from "@/components/ui/SubmitButton";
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
            <p className="text-[0.8125rem] font-bold text-[var(--ink)]">Data Heal</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-[0.8125rem] font-semibold ${unresolved > 0 ? "border-amber-400/30 bg-amber-500/10 text-amber-700 dark:text-amber-400" : "border-emerald-400/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"}`}>
              {unresolved} unresolved
            </span>
            <span className="rounded-full border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-0.5 text-[0.8125rem] text-[var(--ink-muted)]">
              Last: {lastHealedAt ? new Date(lastHealedAt.createdAt).toLocaleString() : "Never"}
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

      <section className="dc-card overflow-hidden">
        <div className="border-b border-[var(--line)] px-4 py-3">
          <p className="text-sm font-semibold text-[var(--ink)]">Dry-run Preview</p>
          <p className="text-xs text-[var(--ink-muted)]">Showing up to 25 rows that can be healed right now.</p>
        </div>
        {(preview.resyncedInvoiceNumbers ?? []).length > 0 ? (
          <div className="border-b border-[var(--line)] px-4 py-3">
            <p className="text-[0.75rem] font-bold uppercase tracking-wide text-emerald-600">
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
            <p className="text-[0.75rem] font-bold uppercase tracking-wide text-emerald-600">
              No-charge jobs without an invoice ({preview.noChargeJobsInvoiced.length})
            </p>
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">{preview.noChargeJobsInvoiced.join(", ")}</p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">Run Heal Now issues each a PAID zero invoice, as new no-charge jobs get. Nothing is sent to the client.</p>
          </div>
        ) : null}
        {(preview.paidJobsRecorded ?? []).length > 0 ? (
          <div className="border-b border-[var(--line)] px-4 py-3">
            <p className="text-[0.75rem] font-bold uppercase tracking-wide text-emerald-600">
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
                <Link href={`/jobs/${change.id}`} className="mono font-bold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">{change.jobNumber}</Link>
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
              <Link href={`/jobs/${change.id}`} className="mono font-bold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">{change.jobNumber}</Link>
              <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">{change.from.brand} / {change.from.model} / {change.from.deviceType}</p>
              <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink)]">→ {change.to.brand} / {change.to.model} / {change.to.deviceType}</p>
            </div>
          )}
        />
      </section>
    </div>
  );
}

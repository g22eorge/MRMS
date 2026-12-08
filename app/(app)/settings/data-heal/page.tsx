// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { pageAdmits } from "@/lib/nav/page-guards";
import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";

import { runDataHeal } from "@/lib/data-heal";
import { prisma } from "@/lib/prisma";
import { getCurrentUserRole } from "@/lib/session";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { checkCanRunOpsTools, checkIsPlatformAdmin } from "@/lib/platform-admin";
import { DataTable } from "@/components/ui/DataTable";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { JobInvoiceResolutionFailed, listJobsAwaitingInvoice, resolveJobAwaitingInvoice, type JobInvoiceDecision } from "@/lib/commercial/legacy-job-invoices";
import { PAYMENT_METHODS, formatPaymentMethodLabel, parsePaymentMethod } from "@/lib/constants/payment-methods";
import { formatMoney, normalizeCurrency } from "@/lib/currency";
import { flash, flashError } from "@/lib/flash";
import { formatEATDate, formatEATDateTime } from "@/lib/date-eat";
import { plainCode } from "@/lib/ui/plain-words";

// The words on this page quote these two numbers, so they are named once.
// The list at the bottom looks at fewer records than a run does, to keep the
// page quick to open.
const PREVIEW_LIMIT = 25;
const RUN_LIMIT = 250;

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const fieldLabel = "mb-1 block text-[0.75rem] text-[var(--ink-muted)]";

export default async function DataHealPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; fixed?: string; pending?: string; checked?: string; dry?: string; at?: string; resynced?: string }>;
}) {
  const { user } = await getCurrentUserRole();
  // Platform operators everywhere; org ADMINs additionally on the
  // single-tenant care deployment (no second tenant exists to leak into).
  if (!pageAdmits("/settings/data-heal", { ...user, opsTools: await checkCanRunOpsTools(user) })) {
    redirect("/dashboard");
  }
  // The device-details fix runs over every organisation in the database, and
  // care shares that database with the commercial product. So it is the
  // platform admin's alone, as /api/admin/data-heal is; an organisation's own
  // ADMIN sees only the jobs of their own business below.
  const isPlatformAdmin = user.role === "ADMIN" && checkIsPlatformAdmin(user.email ?? "");

  const feedback = await searchParams;

  // Jobs whose invoice was sent before sending issued one (issue #11): each
  // is marked by a person, in the signed-in user's own organisation.
  const orgId = user.orgId;
  const org = orgId ? await prisma.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } }) : null;
  const baseCurrency = normalizeCurrency(org?.baseCurrency, "UGX");
  const awaitingInvoice = orgId ? await listJobsAwaitingInvoice(prisma, orgId) : [];

  async function resolveAwaitingInvoice(formData: FormData) {
    "use server";
    const { user: actor, org: actorOrgRec } = await requireOrgSession();
    if (!(await checkCanRunOpsTools(actor)) || !actor.orgId) return;
    // It issues invoices and records payments: refused to a read-only account,
    // a suspended workspace and impersonation (finding 81).
    assertOrgCanMutate({ access: actorOrgRec.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "PAYMENT" });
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

  const [unresolved, lastHealedAt, preview] = isPlatformAdmin
    ? await Promise.all([
        prisma.job.count({
          where: { OR: [{ brand: "Unknown" }, { model: "Unknown" }, { deviceType: "OTHER" }] },
        }),
        prisma.auditLog.findFirst({
          where: { action: "DATA_HEAL_JOB_DEVICE_FIELDS" },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        }),
        runDataHeal(prisma, { dryRun: true, limit: PREVIEW_LIMIT }),
      ])
    : [0, null, null];

  async function runDry() {
    "use server";
    const { user: actor } = await getCurrentUserRole();
    if (actor.role !== "ADMIN" || !checkIsPlatformAdmin(actor.email ?? "")) return;
    const result = await runDataHeal(prisma, { dryRun: true, actorUserId: actor.id, limit: RUN_LIMIT });
    redirect(
      `/settings/data-heal?mode=dry&checked=${result.checked}&fixed=${result.fixed}&pending=${result.pending}&resynced=${result.invoicesResynced ?? 0}&at=${Date.now()}`,
    );
  }

  async function runApply() {
    "use server";
    const { user: actor } = await getCurrentUserRole();
    if (actor.role !== "ADMIN" || !checkIsPlatformAdmin(actor.email ?? "")) return;
    const result = await runDataHeal(prisma, { dryRun: false, actorUserId: actor.id, limit: RUN_LIMIT });
    redirect(
      `/settings/data-heal?mode=apply&checked=${result.checked}&fixed=${result.fixed}&pending=${result.pending}&resynced=${result.invoicesResynced ?? 0}&at=${Date.now()}`,
    );
  }

  type AwaitingJob = (typeof awaitingInvoice)[number];

  const jobLink = (job: { id: string; jobNumber: string }) => (
    <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="mono font-semibold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">{job.jobNumber}</Link>
  );
  const jobFacts = (job: AwaitingJob) =>
    `${job.clientName ?? "No client"}, ${job.invoiceNumber || "never invoiced"}, ${job.completedAt ? `finished ${formatEATDate(job.completedAt)}` : plainCode(job.status)}`;

  const decisionForm = (job: AwaitingJob, idPrefix: string) => {
    const id = (name: string) => `${idPrefix}-${name}-${job.id}`;
    return (
      <form action={resolveAwaitingInvoice} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="jobId" value={job.id} />
        <div className="min-w-0">
          <label htmlFor={id("decision")} className={fieldLabel}>What happened</label>
          <select id={id("decision")} name="decision" required defaultValue="" className={field}>
            <option value="" disabled>Choose</option>
            <option value="PAID">Paid</option>
            <option value="OWED">Owed</option>
            <option value="WRITE_OFF">Write off</option>
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor={id("paidOn")} className={fieldLabel}>Paid on</label>
          <input id={id("paidOn")} type="date" name="paidOn" className={field} />
        </div>
        <div className="min-w-0">
          <label htmlFor={id("method")} className={fieldLabel}>How it was paid</label>
          <select id={id("method")} name="method" defaultValue="CASH" className={field}>
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>{formatPaymentMethodLabel(method)}</option>
            ))}
          </select>
        </div>
        <SubmitButton size="sm" variant="secondary" pendingLabel="Saving">Save</SubmitButton>
      </form>
    );
  };

  const changeText = (side: { brand: string; model: string; deviceType: string }) =>
    `${side.brand} / ${side.model} / ${plainCode(side.deviceType)}`;

  return (
    <div className="space-y-4">
      {feedback.mode ? (
        <p role="status" className="rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] px-4 py-2.5 text-[0.8125rem] text-[var(--ink)]">
          {feedback.mode === "dry" ? "Check finished" : "Fix finished"}: {feedback.checked ?? "0"} jobs looked at,{" "}
          {feedback.fixed ?? "0"} {feedback.mode === "dry" ? "can be fixed" : "fixed"}, {feedback.pending ?? "0"} still to fix,{" "}
          {feedback.resynced ?? "0"} invoices marked paid
          {feedback.at ? ` (${formatEATDateTime(new Date(Number(feedback.at)))})` : ""}.
        </p>
      ) : null}

      {preview ? (
      <section className={cardClass}>
        <p className={cardHead}>Jobs with missing device details</p>
        <div className="space-y-3 px-4 py-3">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-[0.8125rem] text-[var(--ink-muted)]">Jobs still to fix</dt>
              <dd className={`mt-0.5 text-[0.9375rem] font-semibold tabular-nums ${unresolved > 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>{unresolved}</dd>
            </div>
            <div>
              <dt className="text-[0.8125rem] text-[var(--ink-muted)]">Last fixed</dt>
              <dd className="mt-0.5 text-[0.9375rem] font-semibold text-[var(--ink)]">{lastHealedAt ? formatEATDateTime(lastHealedAt.createdAt) : "Never"}</dd>
            </div>
          </dl>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            Check only shows what would change. Fix now makes the changes listed below.
          </p>
          <div className="flex flex-wrap gap-2">
            <form action={runApply}>
              <SubmitButton pendingLabel="Fixing">Fix now</SubmitButton>
            </form>
            <form action={runDry}>
              <SubmitButton variant="secondary" pendingLabel="Checking">Check only</SubmitButton>
            </form>
          </div>
        </div>
      </section>
      ) : null}

      {awaitingInvoice.length > 0 ? (
        <section className={cardClass}>
          <p className={cardHead}>Jobs waiting for an invoice ({awaitingInvoice.length})</p>
          <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
            Each has a bill but no invoice: it was finished without one, or given an invoice number that never became an invoice. So it is in no list of money owed and no client statement. Choose one for each:
            <strong> Paid</strong> issues the invoice and records the payment in full on the date given (the day the job was finished if left empty);
            <strong> Owed</strong> issues it unpaid, and payment reminders will then go to the client;
            <strong> Write off</strong> issues it and cancels it with a credit note.
          </p>
          <DataTable
            frameless
            rows={awaitingInvoice}
            getRowKey={(job) => job.id}
            columns={[
              {
                key: "job",
                header: "Job",
                className: "align-top",
                cell: (job) => (
                  <div className="min-w-0">
                    {jobLink(job)}
                    <p className="text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{jobFacts(job)}</p>
                  </div>
                ),
              },
              {
                key: "bill",
                header: "Bill",
                align: "right",
                className: "whitespace-nowrap align-top font-semibold tabular-nums text-[var(--ink)]",
                cell: (job) => formatMoney(job.clientBill, baseCurrency),
              },
              {
                key: "decide",
                header: "What to do",
                cell: (job) => decisionForm(job, "await"),
              },
            ]}
            renderMobileCard={(job) => (
              <div className="space-y-2 px-4 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0">{jobLink(job)}</div>
                  <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(job.clientBill, baseCurrency)}</p>
                </div>
                <p className="text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{jobFacts(job)}</p>
                {decisionForm(job, "await-phone")}
              </div>
            )}
          />
        </section>
      ) : null}

      {preview ? (
      <section className={cardClass}>
        <p className={cardHead}>What a fix would change</p>
        <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
          This list looks at the {PREVIEW_LIMIT} most recent records of each kind. Fix now and Check only go through up to {RUN_LIMIT} of each at a time. If some are still to fix afterwards, press Fix now again.
        </p>
        {(preview.resyncedInvoiceNumbers ?? []).length > 0 ? (
          <div className="border-t border-[var(--line)] px-4 py-3">
            <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">
              Invoices paid in full but still shown as owed ({preview.resyncedInvoiceNumbers.length})
            </p>
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)] [overflow-wrap:anywhere]">
              {(preview.resyncedInvoiceNumbers ?? []).join(", ")}
            </p>
            <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Fix now marks these paid and takes them off the list of money to collect.</p>
          </div>
        ) : null}
        {(preview.noChargeJobsInvoiced ?? []).length > 0 ? (
          <div className="border-t border-[var(--line)] px-4 py-3">
            <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">
              No-charge jobs without an invoice ({preview.noChargeJobsInvoiced.length})
            </p>
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)] [overflow-wrap:anywhere]">{preview.noChargeJobsInvoiced.join(", ")}</p>
            <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Fix now gives each a paid invoice for zero, as new no-charge jobs get. Nothing is sent to the client.</p>
          </div>
        ) : null}
        {(preview.paidJobsRecorded ?? []).length > 0 ? (
          <div className="border-t border-[var(--line)] px-4 py-3">
            <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">
              Jobs marked paid by hand, with no invoice ({preview.paidJobsRecorded.length})
            </p>
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)] [overflow-wrap:anywhere]">{preview.paidJobsRecorded.join(", ")}</p>
            <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Fix now issues each invoice and records the payment on the date it was marked paid, with its receipt and ledger entry.</p>
          </div>
        ) : null}
        <div className="border-t border-[var(--line)]">
          <DataTable
            frameless
            dense
            className="doc-list"
            rows={preview.changes}
            getRowKey={(change) => change.id}
            empty="No device details to fix right now."
            columns={[
              {
                key: "job",
                header: "Job",
                cell: (change) => jobLink(change),
              },
              {
                key: "from",
                header: "Now",
                className: "text-[var(--ink-muted)]",
                cell: (change) => changeText(change.from),
              },
              {
                key: "to",
                header: "After the fix",
                className: "text-[var(--ink)]",
                cell: (change) => changeText(change.to),
              },
            ]}
            renderMobileCard={(change) => (
              <div className="px-4 py-3">
                {jobLink(change)}
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">Now: {changeText(change.from)}</p>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink)] [overflow-wrap:anywhere]">After the fix: {changeText(change.to)}</p>
              </div>
            )}
          />
        </div>
      </section>
      ) : null}
    </div>
  );
}

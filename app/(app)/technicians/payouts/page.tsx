// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import { FilterDisclosure, filterCtrl } from "../../payout-followups/toolbar-parts";
import { pageAdmits } from "@/lib/nav/page-guards";
import Link from "next/link";
import { redirect } from "next/navigation";

import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { formatEATDate } from "@/lib/date-eat";
import { technicianAmountDue, TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { getJobPayoutsByIds, getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { DataTable } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { icontains } from "@/lib/db/search";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";

type SearchParams = {
  q?: string;
  paid?: string;
  month?: string;
  sort?: string;
};

const statusOptionLabel = {
  RECEIVED: "Received",
  DIAGNOSING: "Diagnosing",
  REFERRED: "Sent to another technician",
  AWAITING_APPROVAL: "Awaiting approval",
  IN_REPAIR: "In repair",
  READY_FOR_PICKUP: "Ready for pickup",
  COMPLETED: "Completed",
  CLOSED: "Closed",
} as const;

function parseMonth(monthParam?: string) {
  if (!monthParam) return null;
  const [yearRaw, monthRaw] = monthParam.split("-");
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null;
  }
  const start = new Date(year, month - 1, 1, 0, 0, 0, 0);
  const end = new Date(year, month, 0, 23, 59, 59, 999);
  return { start, end };
}

export default async function TechnicianPayoutsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { session, user, orgId, org } = await requireOrgSession();
  if (!pageAdmits("/technicians/payouts", user)) redirect("/dashboard");

  const filters = await searchParams;
  const month = parseMonth(filters.month);
  const paidFilter = filters.paid === "paid" ? "paid" : filters.paid === "unpaid" ? "unpaid" : "all";
  const sort = filters.sort === "oldest" ? "oldest" : filters.sort === "highest" ? "highest" : "newest";
  const q = (filters.q ?? "").trim();

  const jobs = await prisma.job.findMany({
    where: {
      orgId,
      ...branchWhere(user),
      assignedToId: session.user.id,
      repairPath: "EXTERNAL",
      ...(q
        ? {
            OR: [
              { jobNumber: icontains(q) },
              { brand: icontains(q) },
              { model: icontains(q) },
            ],
          }
        : {}),
      ...(paidFilter === "paid" ? { externalPaid: true } : {}),
      ...(paidFilter === "unpaid" ? { externalPaid: false } : {}),
      ...(month ? { completedAt: { gte: month.start, lte: month.end } } : {}),
    },
    select: {
      id: true,
      jobNumber: true,
      status: true,
      brand: true,
      model: true,
      completedAt: true,
      receivedAt: true,
      externalTechBill: true,
    },
    orderBy: sort === "oldest" ? { receivedAt: "asc" } : { receivedAt: "desc" },
  });

  const payouts = await getJobPayoutsByIds(jobs.map((job) => job.id), orgId);
  const payoutTotals = await getTechnicianPayoutTotalsByJobIds(jobs.map((job) => job.id), orgId);

  const currency = org.baseCurrency;

  function resolveJobFee(job: typeof jobs[number]) {
    const fee = payouts.get(job.id)?.externalTechFee;
    if (typeof fee === "number" && fee > 0) return fee;
    if (typeof job.externalTechBill === "number" && job.externalTechBill > 0) return job.externalTechBill;
    return 0;
  }
  // Highest-fee needs the JS-side fee resolution above, so it sorts in memory;
  // newest/oldest already come ordered from the database.
  if (sort === "highest") jobs.sort((a, b) => resolveJobFee(b) - resolveJobFee(a));

  // A job marked paid was paid in full, payout records or not (owner
  // 2026-12-08: the old jobs marked paid before payouts had records).
  function paidForJob(jobId: string, fee = 0) {
    const recorded = payoutTotals.get(jobId)?.paidAmount ?? 0;
    return payouts.get(jobId)?.externalPaid ? Math.max(recorded, fee) : recorded;
  }

  // Still owed by the Payables rule (lib/finance/payables.ts): due from Ready
  // for pickup on; a job still being worked on is not owed yet.
  const dueStatuses: readonly string[] = TECH_COST_DUE_STATUSES;
  function balanceForJob(job: typeof jobs[number]) {
    if (!dueStatuses.includes(job.status)) return 0;
    return technicianAmountDue(
      { externalPaid: Boolean(payouts.get(job.id)?.externalPaid), externalTechFee: resolveJobFee(job), externalTechBill: null },
      payoutTotals.get(job.id)?.paidAmount ?? 0,
    );
  }

  const total = jobs.reduce((sum, job) => sum + resolveJobFee(job), 0);
  const paid = jobs.reduce((sum, job) => sum + Math.min(resolveJobFee(job), paidForJob(job.id, resolveJobFee(job))), 0);
  const unpaid = jobs.reduce((sum, job) => sum + balanceForJob(job), 0);
  const controlClass =
    "h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
  const quietButton =
    "inline-flex h-9 items-center rounded-[10px] border border-[var(--line)] px-3 text-[0.8125rem] font-semibold text-[var(--ink-muted)] transition hover:text-[var(--ink)]";
  const quietLink = "px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]";
  const paidTabHref = (key: string) =>
    `/technicians/payouts?paid=${key}${q ? `&q=${encodeURIComponent(q)}` : ""}${filters.month ? `&month=${filters.month}` : ""}${sort !== "newest" ? `&sort=${sort}` : ""}`;
  const jobsWord = `${jobs.length} ${jobs.length === 1 ? "job" : "jobs"}`;

  // Month and order. The search box and the tabs ride along as hidden inputs,
  // so choosing a month does not drop them.
  const filterForm = (
    <form method="GET" action="/technicians/payouts" className="flex flex-wrap items-center gap-1.5">
      {q ? <input type="hidden" name="q" value={q} /> : null}
      <input type="hidden" name="paid" value={paidFilter} />
      <input type="month" name="month" aria-label="Month finished" title="Month finished" defaultValue={filters.month} className={controlClass} />
      <select name="sort" aria-label="Sort by" defaultValue={sort} className={controlClass}>
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
        <option value="highest">Highest fee first</option>
      </select>
      <button type="submit" className={`${quietButton} cursor-pointer`}>Apply</button>
      <Link href="/technicians/payouts" className={quietLink}>Reset</Link>
    </form>
  );
  const otherLinks = <Link href="/dashboard" className={quietLink}>Dashboard</Link>;
  // On a phone the month and order sit behind a Filters button, like
  // Collections; in one row they ran off both edges (AM2).
  const phoneFilters = (
    <FilterDisclosure active={Boolean(filters.month) || sort !== "newest"}>
      <form method="GET" action="/technicians/payouts" className="space-y-2">
        {q ? <input type="hidden" name="q" value={q} /> : null}
        <input type="hidden" name="paid" value={paidFilter} />
        <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
          Month finished
          <input type="month" name="month" defaultValue={filters.month} className={`mt-1 ${filterCtrl}`} />
        </label>
        <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
          Order
          <select name="sort" defaultValue={sort} className={`mt-1 ${filterCtrl}`}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="highest">Highest fee first</option>
          </select>
        </label>
        <div className="flex items-center gap-2 pt-1">
          <button type="submit" className="btn-premium-secondary cursor-pointer rounded-lg px-3 py-1.5 text-[0.8125rem]">Apply</button>
          <Link href="/technicians/payouts" className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
        </div>
      </form>
    </FilterDisclosure>
  );

  // Per-row payout status — computed once, reused in the table and mobile card.
  type PayoutRow = (typeof jobs)[number];
  function payoutStatus(job: PayoutRow) {
    const payout = payouts.get(job.id);
    const feeAmount = resolveJobFee(job);
    const paidAmount = paidForJob(job.id, feeAmount);
    const balance = Math.max(0, feeAmount - paidAmount);
    const isPaid = (payout?.externalPaid ?? false) || (feeAmount > 0 && balance <= 0);
    const isPartPaid = !isPaid && paidAmount > 0;
    return {
      payout, feeAmount, paidAmount, balance, isPaid, isPartPaid,
      label: isPaid ? "Paid" : isPartPaid ? "Partially paid" : "Unpaid",
      tone: (isPaid ? "success" : isPartPaid ? "info" : "warning") as "success" | "info" | "warning",
      device: shownDeviceName(job.brand, job.model) || "Device",
    };
  }

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      {/* Phone: the three figures in one strip (the cards show from a laptop up). */}
      <div className="grid grid-cols-3 divide-x divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] lg:hidden">
        {[
          { label: "Your fees", value: formatMoneyCompact(total, currency) },
          { label: "Paid to you", value: formatMoneyCompact(paid, currency) },
          { label: "Still owed", value: formatMoneyCompact(unpaid, currency) },
        ].map(({ label, value }) => (
          <div key={label} className="min-w-0 px-1 py-3 text-center">
            <p className="truncate text-[0.9375rem] font-bold leading-tight tabular-nums text-[var(--ink)]">{value}</p>
            <p className="mt-0.5 truncate text-[0.6875rem] text-[var(--ink-muted)]">{label}</p>
          </div>
        ))}
      </div>

      <StatCards
        cards={[
          { label: "Your fees", value: formatMoney(total, currency), sub: jobsWord },
          { label: "Paid to you", value: formatMoney(paid, currency), valueClass: paid > 0 ? "text-emerald-600 dark:text-emerald-400" : undefined, muted: paid === 0 },
          { label: "Still owed to you", value: formatMoney(unpaid, currency), valueClass: unpaid > 0 ? "text-amber-700 dark:text-amber-400" : undefined, muted: unpaid === 0 },
        ]}
      />

      <DocListToolbar
        action="/technicians/payouts"
        q={q}
        hidden={{
          paid: paidFilter,
          month: filters.month ?? "",
          sort: sort !== "newest" ? sort : "",
        }}
        clearHref={`/technicians/payouts?paid=${paidFilter}${filters.month ? `&month=${filters.month}` : ""}${sort !== "newest" ? `&sort=${sort}` : ""}`}
        label="Search"
        placeholder="Search job number or device"
        phonePlaceholder="Search payouts"
        navLabel="Filter by payment"
        tabs={[
          { key: "all", label: "All" },
          { key: "paid", label: "Paid" },
          { key: "unpaid", label: "Unpaid" },
        ].map((s) => ({ ...s, href: paidTabHref(s.key), active: paidFilter === s.key }))}
        extra={<>{filterForm}{otherLinks}</>}
        phoneExtra={phoneFilters}
      />

      <DataTable stickyHeader
        rows={jobs}
        getRowKey={(job) => job.id}
        empty="No payouts match. Try another tab, month or search."
        rowClassName={(job) => {
          const s = payoutStatus(job);
          return s.isPaid ? undefined : s.isPartPaid ? "bg-sky-500/5" : "bg-amber-500/5";
        }}
        columns={[
          {
            key: "job",
            header: "Job",
            className: "mono whitespace-nowrap font-semibold",
            cell: (job) => (
              <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}?returnTo=/technicians/payouts&returnLabel=Payouts`} className="text-[var(--ink)] hover:text-[var(--accent)]">
                {docNo(job.jobNumber)}
              </Link>
            ),
          },
          {
            key: "device",
            header: "Device",
            className: "text-[var(--ink)]",
            cell: (job) => payoutStatus(job).device,
          },
          {
            key: "stage",
            header: "Job status",
            className: "text-[var(--ink-muted)]",
            cell: (job) => (statusOptionLabel as Record<string, string>)[job.status] ?? job.status,
          },
          {
            key: "finished",
            header: "Finished",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
            cell: (job) => (job.completedAt ? formatEATDate(job.completedAt) : "—"),
          },
          {
            key: "status",
            header: "Payout",
            cell: (job) => {
              const s = payoutStatus(job);
              return <StatusBadge tone={s.tone}>{s.label}</StatusBadge>;
            },
          },
          {
            key: "amount",
            header: "Paid / fee",
            align: "right",
            className: "tabular-nums whitespace-nowrap font-semibold text-[var(--ink)]",
            cell: (job) => {
              const s = payoutStatus(job);
              return `${formatMoney(s.paidAmount, currency)} / ${formatMoney(s.feeAmount, currency)}`;
            },
          },
        ]}
        renderMobileCard={(job) => {
          const s = payoutStatus(job);
          return (
            <div className="px-4 py-3">
              {/* Line 1: the device and the money. Line 2: the quieter facts and the status. */}
              <div className="flex items-center justify-between gap-3">
                <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}?returnTo=/technicians/payouts&returnLabel=Payouts`} className="min-w-0 truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{s.device}</Link>
                <p className="shrink-0 text-[0.8125rem] font-semibold tabular-nums text-[var(--ink)]">{formatMoney(s.paidAmount, currency)} / {formatMoney(s.feeAmount, currency)}</p>
              </div>
              <div className="mt-0.5 flex items-start justify-between gap-3">
                <p className="flex min-w-0 flex-wrap gap-x-2 text-[0.75rem] text-[var(--ink-muted)]">
                  <span className="mono">{docNo(job.jobNumber)}</span>
                  <span>{(statusOptionLabel as Record<string, string>)[job.status] ?? job.status}</span>
                  {job.completedAt ? <span>{formatEATDate(job.completedAt)}</span> : null}
                  {s.payout?.externalPaymentRef ? <span>Ref {s.payout.externalPaymentRef}</span> : null}
                  {!s.isPaid && s.paidAmount > 0 ? <span className="font-semibold">Still owed {formatMoney(s.balance, currency)}</span> : null}
                </p>
                <span className="shrink-0"><StatusBadge tone={s.tone}>{s.label}</StatusBadge></span>
              </div>
            </div>
          );
        }}
      />
    </section>
  );
}

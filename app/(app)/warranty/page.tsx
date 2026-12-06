import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { formatEATDate } from "@/lib/date-eat";
import { enumLabel } from "@/lib/labels";
import { redirect } from "next/navigation";

import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { icontains } from "@/lib/db/search";
import { can } from "@/lib/permissions";
import { requireOrgSession } from "@/lib/org-context";
import { clientDisplayName } from "@/lib/client-name";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
// This list used to hard-code 25 rows. It now starts at the app-wide 20 like
// every other list and offers 50 or 100, which is a wider reach than it had.
import { PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { formatMoney } from "@/lib/currency";
import { warrantyCostSummary, WARRANTY_COST_PERIODS, type WarrantyCostPeriod } from "@/lib/warranty/cost";

export const dynamic = "force-dynamic";


const STATUS_TABS = [
  { key: "open", label: "Open", status: "OPEN" },
  { key: "resolved", label: "Resolved", status: "RESOLVED" },
  { key: "rejected", label: "Rejected", status: "REJECTED" },
  { key: "all", label: "All", status: null },
] as const;

function chipClass(status: string) {
  if (status === "RESOLVED") return "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400";
  if (status === "REJECTED") return "bg-red-500/12 text-red-600 dark:text-red-400";
  return "bg-amber-500/12 text-amber-700 dark:text-amber-400";
}

const fmt = (d: Date) => formatEATDate(d);

/** Days a claim has been open, for the ones nobody has settled. */
function ageDays(from: Date) {
  return Math.floor((Date.now() - from.getTime()) / 86_400_000);
}

/**
 * Warranty claims across the workspace.
 *
 * Claims were previously reachable only through the job they were raised
 * against, so "what is outstanding this month" had no answer. This is that
 * answer: open claims first, oldest at the top, since an unsettled warranty
 * claim is a customer waiting.
 */
export default async function WarrantyClaimsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; page?: string; size?: string; cost?: string; q?: string }>;
}) {
  const { user, orgId } = await requireOrgSession();

  // Settling is a manager's call, and this page exists to settle from.
  if (!can.approveWork(user)) redirect("/dashboard");

  const filters = await searchParams;
  const tab = STATUS_TABS.find((t) => t.key === filters.tab) ?? STATUS_TABS[0];
  const page = parsePage(filters.page);
  const pageSize = parsePageSize(filters.size);

  const q = (filters.q ?? "").trim();
  const where: Prisma.WarrantyClaimWhereInput = {
    orgId,
    ...(tab.status ? { status: tab.status } : {}),
    ...(q
      ? {
          OR: [
            { reason: icontains(q) },
            { originalJob: { is: { jobNumber: icontains(q) } } },
            { originalJob: { is: { brand: icontains(q) } } },
            { originalJob: { is: { model: icontains(q) } } },
            { originalJob: { is: { client: { is: { fullName: icontains(q) } } } } },
            { originalJob: { is: { client: { is: { organization: icontains(q) } } } } },
          ],
        }
      : {}),
  };

  const costPeriod: WarrantyCostPeriod =
    filters.cost && filters.cost in WARRANTY_COST_PERIODS
      ? (filters.cost as WarrantyCostPeriod)
      : "90d";

  const [cost, claims, total, counts] = await Promise.all([
    warrantyCostSummary(orgId, costPeriod),
    prisma.warrantyClaim.findMany({
      where,
      // Oldest first while open — the one waiting longest needs attention
      // first. Closed lists read newest first, as history normally does.
      orderBy: tab.status === "OPEN" ? { openedAt: "asc" } : { openedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true, status: true, reason: true, resolution: true,
        openedAt: true, closedAt: true,
        originalJob: {
          select: {
            id: true, jobNumber: true, brand: true, model: true,
            warrantyExpiresAt: true,
            client: { select: { fullName: true, organization: true } },
          },
        },
        warrantyJob: { select: { id: true, jobNumber: true } },
      },
    }),
    prisma.warrantyClaim.count({ where }),
    prisma.warrantyClaim.groupBy({ by: ["status"], where: { orgId }, _count: true }),
  ]);

  const countFor = (status: string | null) =>
    status === null
      ? counts.reduce((s, c) => s + c._count, 0)
      : (counts.find((c) => c.status === status)?._count ?? 0);

  const view = paginationView(page, total, pageSize);
  const hrefForFilters = { tab: tab.key,
    q,
    cost: filters.cost ?? "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  // Tab and period links keep whatever else the reader has chosen.
  const linkWith = (next: { tab?: string; cost?: string }) => {
    const params = new URLSearchParams();
    params.set("tab", next.tab ?? tab.key);
    const c = next.cost ?? filters.cost;
    if (c) params.set("cost", c);
    if (q) params.set("q", q);
    if (pageSize !== PAGE_SIZE) params.set("size", String(pageSize));
    return `/warranty?${params.toString()}`;
  };
  const hrefFor = pageHrefBuilder("/warranty", hrefForFilters);
  const hrefForSize = sizeHrefBuilder("/warranty", hrefForFilters);

  return (
    <ListPageLayout>
      <section aria-label="Cost of honouring claims" className="dc-card p-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">
            Cost of honouring claims
          </p>
          <div className="flex flex-wrap gap-1">
            {(Object.keys(WARRANTY_COST_PERIODS) as WarrantyCostPeriod[]).map((k) => (
              <Link
                key={k}
                href={linkWith({ cost: k })}
                className={`rounded px-2 py-1 text-[0.6875rem] font-semibold transition ${
                  k === costPeriod
                    ? "bg-[var(--panel-strong)] text-[var(--ink)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {WARRANTY_COST_PERIODS[k].label}
              </Link>
            ))}
          </div>
        </div>

        {cost.claimsHonoured === 0 ? (
          <p className="mt-2 text-[0.8125rem] text-[var(--ink-muted)]">
            No warranty claims honoured in this period.
          </p>
        ) : (
          <>
            <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
              <div className="min-w-0">
                <dt className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">Total cost</dt>
                <dd className="mt-0.5 truncate text-sm font-bold tabular-nums text-[var(--ink)]">{formatMoney(cost.totalCost)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">Parts</dt>
                <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums text-[var(--ink)]">{formatMoney(cost.partsCost)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">Labour</dt>
                <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums text-[var(--ink)]">{formatMoney(cost.payoutCost + cost.externalCost)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[0.6875rem] font-bold text-[var(--ink-muted)]">Per claim</dt>
                <dd className="mt-0.5 truncate text-sm font-semibold tabular-nums text-[var(--ink)]">{formatMoney(cost.averagePerClaim)}</dd>
              </div>
            </dl>
            <p className="mt-2.5 text-[0.75rem] text-[var(--ink-muted)]">
              Across {cost.claimsHonoured} claim{cost.claimsHonoured === 1 ? "" : "s"} honoured, dated by when each was settled.
              {cost.billedAnyway.count > 0
                ? ` ${cost.billedAnyway.count} of those warranty repairs still billed the customer ${formatMoney(cost.billedAnyway.amount)}, which is not counted above.`
                : ""}
            </p>
          </>
        )}
      </section>

      {/* Toolbar: search, then underline status tabs. Claims are raised from a repair, so there is no New button here. */}
      <div className="dc-card">
        <div className="flex items-center gap-2 px-3 pt-3">
          <form method="GET" action="/warranty" className="relative w-full max-w-sm">
            <input type="hidden" name="tab" value={tab.key} />
            {filters.cost ? <input type="hidden" name="cost" value={filters.cost} /> : null}
            {pageSize !== PAGE_SIZE ? <input type="hidden" name="size" value={String(pageSize)} /> : null}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              name="q"
              defaultValue={q}
              aria-label="Search claims"
              placeholder="Search client, device or job #"
              className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
            />
          </form>
          {q ? (
            <Link href={`/warranty?tab=${tab.key}${filters.cost ? `&cost=${filters.cost}` : ""}`} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
          ) : null}
        </div>
        <nav aria-label="Filter claims" className="mt-2 flex items-center gap-x-0.5 overflow-x-auto border-b border-[var(--line)] px-2 [scrollbar-width:none]">
          {STATUS_TABS.map((t) => {
            const n = countFor(t.status);
            const active = t.key === tab.key;
            return (
              <Link
                key={t.key}
                href={linkWith({ tab: t.key })}
                className={`relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
                  active
                    ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {t.label}
                {n > 0 ? (
                  <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>{n}</span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      </div>

      <DataTable
        rows={claims}
        getRowKey={(claim) => claim.id}
        empty={
          <>
            {q ? "No claims match that search." : tab.status === "OPEN" ? "No open warranty claims." : "Nothing here yet."}{" "}
            Raise a claim from the repair&apos;s Assessment tab.
          </>
        }
        columns={[
          {
            key: "client",
            header: "Client and device",
            cell: (claim) => {
              const job = claim.originalJob;
              const device = [job?.brand, job?.model].filter((v) => v && v !== "Unknown").join(" ");
              return (
                <div className="min-w-0 max-w-[18rem]">
                  <p className="truncate font-semibold text-[var(--ink)]">{job?.client ? clientDisplayName(job.client, "No client") : "No client"}</p>
                  <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">
                    {device || "Device not recorded"}
                    {job ? (
                      <>
                        {", "}
                        <Link href={`/jobs/${linkRef(job.jobNumber, job.id)}`} className="mono hover:text-[var(--ink)] hover:underline">{job.jobNumber}</Link>
                      </>
                    ) : null}
                  </p>
                </div>
              );
            },
          },
          {
            key: "reason",
            header: "What went wrong",
            cell: (claim) => (
              <div className="max-w-[26rem]">
                <p className="text-[var(--ink)]">{claim.reason}</p>
                {claim.resolution ? (
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]"><span className="font-semibold">Outcome:</span> {claim.resolution}</p>
                ) : null}
                {claim.warrantyJob ? (
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                    Repaired under warranty on{" "}
                    <Link href={`/jobs/${linkRef(claim.warrantyJob.jobNumber, claim.warrantyJob.id)}`} className="mono font-semibold text-[var(--accent)] hover:underline">
                      {claim.warrantyJob.jobNumber}
                    </Link>
                  </p>
                ) : null}
              </div>
            ),
          },
          {
            key: "opened",
            header: "Opened",
            className: "whitespace-nowrap",
            cell: (claim) => {
              const job = claim.originalJob;
              const lapsed = job?.warrantyExpiresAt ? job.warrantyExpiresAt < claim.openedAt : false;
              const age = ageDays(claim.openedAt);
              return (
                <>
                  <p className="text-[var(--ink)]">{fmt(claim.openedAt)}</p>
                  <p className="text-[0.75rem] text-[var(--ink-muted)]">
                    {claim.closedAt ? `Closed ${fmt(claim.closedAt)}` : claim.status === "OPEN" && age > 0 ? (
                      <span className={`tabular-nums ${age >= 7 ? "font-semibold text-red-600 dark:text-red-400" : ""}`}>{age}d open</span>
                    ) : null}
                    {lapsed ? <span className="block text-amber-700 dark:text-amber-400">Raised after cover ended</span> : null}
                  </p>
                </>
              );
            },
          },
          {
            key: "status",
            header: "Status",
            className: "whitespace-nowrap",
            cell: (claim) => (
              <span className={`rounded-full px-2 py-0.5 text-[0.75rem] font-medium ${chipClass(claim.status)}`}>{enumLabel(claim.status)}</span>
            ),
          },
        ]}
      />

      {view.totalPages > 1 ? (
        <div className="mt-3">
          <TablePagination
            page={view.page}
            totalPages={view.totalPages}
            rangeStart={view.rangeStart}
            rangeEnd={view.rangeEnd}
            total={total}
            hrefForPage={hrefFor}
          pageSize={pageSize}
          hrefForSize={hrefForSize}
            unit="claims"
          />
        </div>
      ) : null}
    </ListPageLayout>
  );
}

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
import { tradeHidesRoute } from "@/lib/trades/modules";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { clientDisplayName } from "@/lib/client-name";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
// This list used to hard-code 25 rows. It now starts at the app-wide 20 like
// every other list and offers 50 or 100, which is a wider reach than it had.
import { PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { RowActionsMenu, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { formatMoney } from "@/lib/currency";
import { warrantyCostSummary, WARRANTY_COST_PERIODS, type WarrantyCostPeriod } from "@/lib/warranty/cost";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";

export const dynamic = "force-dynamic";


const STATUS_TABS = [
  { key: "open", label: "Open", status: "OPEN" },
  { key: "resolved", label: "Resolved", status: "RESOLVED" },
  { key: "rejected", label: "Rejected", status: "REJECTED" },
  { key: "all", label: "All", status: null },
] as const;

const STATUS_TONES: Record<string, BadgeTone> = {
  OPEN: "warning",
  RESOLVED: "success",
  REJECTED: "danger",
};

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";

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
  searchParams: Promise<{ tab?: string; page?: string; size?: string; cost?: string; q?: string; branch?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  const tradeBusiness = org.tradeKey !== "repair";
  // The business's own currency, not a fixed one.
  const homeCurrency = org.baseCurrency;

  // Settling is a manager's call, and this page exists to settle from.
  if (!can.approveWork(user)) redirect("/dashboard");
  // A trade that gives no warranty has no warranty page (lib/trades/modules).
  if (tradeHidesRoute("/warranty", org.tradeKey)) redirect("/dashboard");

  const filters = await searchParams;
  const tab = STATUS_TABS.find((t) => t.key === filters.tab) ?? STATUS_TABS[0];
  const page = parsePage(filters.page);
  const pageSize = parsePageSize(filters.size);

  const q = (filters.q ?? "").trim();
  // Someone limited to a branch sees that branch's claims only (ADR-012);
  // anyone else may narrow the list to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(orgId, user, filters.branch);
  const where: Prisma.WarrantyClaimWhereInput = {
    orgId,
    ...branchView.where,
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
    can.viewTotals(user) ? warrantyCostSummary(orgId, costPeriod, undefined, branchView.where.branchId) : Promise.resolve(null),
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
    prisma.warrantyClaim.groupBy({ by: ["status"], where: { orgId, ...branchView.where }, _count: true }),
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
    branch: branchView.picked ?? "",
  };
  // Tab and period links keep whatever else the reader has chosen.
  const linkWith = (next: { tab?: string; cost?: string }) => {
    const params = new URLSearchParams();
    params.set("tab", next.tab ?? tab.key);
    const c = next.cost ?? filters.cost;
    if (c) params.set("cost", c);
    if (q) params.set("q", q);
    if (pageSize !== PAGE_SIZE) params.set("size", String(pageSize));
    if (branchView.picked) params.set("branch", branchView.picked);
    return `/warranty?${params.toString()}`;
  };
  const hrefFor = pageHrefBuilder("/warranty", hrefForFilters);
  const hrefForSize = sizeHrefBuilder("/warranty", hrefForFilters);

  const periodKeys = Object.keys(WARRANTY_COST_PERIODS) as WarrantyCostPeriod[];
  const jobHref = (job: { id: string; jobNumber: string }) => `/jobs/${linkRef(job.jobNumber, job.id)}`;
  type ClaimRow = (typeof claims)[number];
  const deviceOf = (claim: ClaimRow) =>
    shownDeviceName(claim.originalJob?.brand, claim.originalJob?.model) || "Device not recorded";
  const clientOf = (claim: ClaimRow) =>
    claim.originalJob?.client ? clientDisplayName(claim.originalJob.client, "No client") : "No client";
  const statusBadge = (claim: ClaimRow) => (
    <StatusBadge tone={toneFor(STATUS_TONES, claim.status, "warning")}>{enumLabel(claim.status)}</StatusBadge>
  );
  // The same menu in the table row and in the phone card.
  const renderClaimActions = (claim: ClaimRow) =>
    claim.originalJob || claim.warrantyJob ? (
      <RowActionsMenu label="Claim actions">
        {claim.originalJob ? <MenuActionLink href={jobHref(claim.originalJob)} icon="open">Open job</MenuActionLink> : null}
        {claim.warrantyJob ? <MenuActionLink href={jobHref(claim.warrantyJob)} icon="open">Open warranty repair</MenuActionLink> : null}
      </RowActionsMenu>
    ) : null;

  return (
    <ListPageLayout>
      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}
      {cost ? <section aria-label="Cost of honouring claims" className={cardClass}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-[var(--line)] px-4">
          <p className="py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Cost of honouring claims</p>
          <nav aria-label="Period" className="flex items-center gap-x-0.5 overflow-x-auto [scrollbar-width:none]">
            {periodKeys.map((k) => {
              const active = k === costPeriod;
              return (
                <Link
                  key={k}
                  href={linkWith({ cost: k })}
                  aria-current={active ? "page" : undefined}
                  className={`relative whitespace-nowrap px-2.5 py-2.5 text-[0.75rem] font-medium transition-colors ${
                    active
                      ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  {WARRANTY_COST_PERIODS[k].label}
                </Link>
              );
            })}
          </nav>
        </div>

        {cost.claimsHonoured === 0 ? (
          <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
            No warranty claims honoured in this period.
          </p>
        ) : (
          <div className="px-4 py-3">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
              <div className="min-w-0">
                <dt className="text-[0.75rem] text-[var(--ink-muted)]">Total cost</dt>
                <dd className="mt-0.5 truncate text-lg font-bold tabular-nums text-[var(--ink)]">{formatMoney(cost.totalCost, homeCurrency)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[0.75rem] text-[var(--ink-muted)]">Parts</dt>
                <dd className="mt-0.5 truncate text-lg font-semibold tabular-nums text-[var(--ink)]">{formatMoney(cost.partsCost, homeCurrency)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[0.75rem] text-[var(--ink-muted)]">Labour</dt>
                <dd className="mt-0.5 truncate text-lg font-semibold tabular-nums text-[var(--ink)]">{formatMoney(cost.payoutCost + cost.externalCost, homeCurrency)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[0.75rem] text-[var(--ink-muted)]">Average for each claim</dt>
                <dd className="mt-0.5 truncate text-lg font-semibold tabular-nums text-[var(--ink)]">{formatMoney(cost.averagePerClaim, homeCurrency)}</dd>
              </div>
            </dl>
            <p className="mt-2.5 text-[0.75rem] text-[var(--ink-muted)]">
              Across {cost.claimsHonoured} claim{cost.claimsHonoured === 1 ? "" : "s"} honoured, dated by when each was settled.
              {cost.billedAnyway.count > 0
                ? ` ${cost.billedAnyway.count} of those warranty repairs still billed the customer ${formatMoney(cost.billedAnyway.amount, homeCurrency)}, which is not counted above.`
                : ""}
            </p>
          </div>
        )}
      </section> : null}

      {/* Claims are raised from a repair, so there is no New button here. */}
      <DocListToolbar
        action="/warranty"
        q={q}
        hidden={{
          tab: tab.key,
          cost: filters.cost ?? "",
          size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
          branch: branchView.picked ?? "",
        }}
        clearHref={`/warranty?tab=${tab.key}${filters.cost ? `&cost=${filters.cost}` : ""}${branchQuery(branchView)}`}
        label="Search claims"
        placeholder={tradeBusiness ? "Search client, item or job number" : "Search client, device or job number"}
        phonePlaceholder="Search claims"
        navLabel="Filter claims"
        tabs={STATUS_TABS.map((t) => ({
          key: t.key,
          label: t.label,
          href: linkWith({ tab: t.key }),
          count: countFor(t.status),
          active: t.key === tab.key,
        }))}
      />

      <DataTable
        rows={claims}
        getRowKey={(claim) => claim.id}
        empty={
          <>
            {q ? "No claims match that search." : tab.status === "OPEN" ? "No open warranty claims." : "Nothing here yet."}{" "}
            {tradeBusiness ? "Raise a claim from the job's Warranty tab." : "Raise a claim from the repair\u2019s Assessment tab."}
          </>
        }
        renderMobileCard={(claim) => (
          <div className="flex items-start gap-2 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate font-semibold text-[var(--ink)]">{clientOf(claim)}</p>
                <span className="shrink-0">{statusBadge(claim)}</span>
              </div>
              <p className="mt-0.5 flex flex-wrap gap-x-2 text-[0.8125rem] text-[var(--ink-muted)]">
                <span className="min-w-0 truncate">{deviceOf(claim)}</span>
                {claim.originalJob ? <span className="mono">{docNo(claim.originalJob.jobNumber)}</span> : null}
                <span>Opened {fmt(claim.openedAt)}</span>
              </p>
              <p className="mt-0.5 line-clamp-2 text-[0.8125rem] text-[var(--ink)]">{claim.reason}</p>
            </div>
            <div className="shrink-0">{renderClaimActions(claim)}</div>
          </div>
        )}
        actions={renderClaimActions}
        columns={[
          {
            key: "client",
            header: "Client and device",
            cell: (claim) => {
              const job = claim.originalJob;
              return (
                <div className="min-w-0 max-w-[18rem]">
                  <p className="truncate font-semibold text-[var(--ink)]">{clientOf(claim)}</p>
                  <p className="flex flex-wrap gap-x-2 text-[0.75rem] text-[var(--ink-muted)]">
                    <span className="min-w-0 truncate">{deviceOf(claim)}</span>
                    {job ? (
                      <Link href={jobHref(job)} className="mono hover:text-[var(--ink)] hover:underline">{docNo(job.jobNumber)}</Link>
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
                    <Link href={jobHref(claim.warrantyJob)} className="mono font-semibold text-[var(--accent)] hover:underline">
                      {docNo(claim.warrantyJob.jobNumber)}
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
                      <span className={`tabular-nums ${age >= 7 ? "font-semibold text-red-600 dark:text-red-400" : ""}`}>Waiting {age} {age === 1 ? "day" : "days"}</span>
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
            cell: (claim) => statusBadge(claim),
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

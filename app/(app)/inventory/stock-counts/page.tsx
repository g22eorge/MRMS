import { linkRef } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import { startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUserRole } from "@/lib/session";
import type { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { can } from "@/lib/permissions";
import { icontains } from "@/lib/db/search";
import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { HubTabs } from "@/components/shared/HubTabs";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";
import { StatCards } from "@/components/ui/StatCards";
import { RowActionsMenu, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";

export const dynamic = "force-dynamic";

const STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  SUBMITTED: "sky",
  APPROVED: "success",
  REJECTED: "danger",
  CANCELLED: "neutral",
};

// Stored codes never reach the screen.
const STATUS_WORDS: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Waiting for approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};
const statusWords = (status: string) => STATUS_WORDS[status] ?? status.charAt(0) + status.slice(1).toLowerCase().replaceAll("_", " ");

export default async function StockCountsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await getCurrentUserRole();
  if (!can.manageInventory(user)) redirect("/inventory");
  if (!user.orgId) redirect("/inventory");
  const db = orgDb(user.orgId);

  const params = (((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>);
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const q = String(params.q ?? "").trim();
  const statusFilter = String(params.status ?? "all").trim().toLowerCase();
  const sort = params.sort === "oldest" ? "oldest" : "newest";

  const now = new Date();
  const tz = await loadOrgZone(user.orgId);
  const monthStart = startOfMonthIn(now, tz);

  // A staff member with a branch sees that branch's counts only (ADR-012);
  // anyone else may narrow the list to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(user.orgId, user, typeof params.branch === "string" ? params.branch : null);
  const branch = branchView.where;
  const where: Prisma.StockCountWhereInput = {
    ...branch,
    ...(statusFilter === "open"
      ? { status: { in: ["DRAFT", "SUBMITTED"] } }
      : statusFilter !== "all" && ["draft", "submitted", "approved", "rejected", "cancelled"].includes(statusFilter)
        ? { status: statusFilter.toUpperCase() as never }
        : {}),
    ...(q
      ? {
          OR: [
            { countNumber: icontains(q) },
            { location: { name: icontains(q) } },
          ],
        }
      : {}),
  };
  const orderBy = sort === "oldest" ? { countedAt: "asc" as const } : { countedAt: "desc" as const };

  const [counts, countsTotal, inProgressCount, completedThisMonth, varianceItems, allCount, approvedCount, cancelledCount] = await Promise.all([
    db.stockCount.findMany({
      where,
      include: { location: { select: { name: true, code: true } }, createdBy: { select: { name: true, email: true } }, _count: { select: { items: true } } },
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }).catch(() => []),
    db.stockCount.count({ where }).catch(() => 0),
    db.stockCount.count({ where: { ...branch, status: { in: ["DRAFT", "SUBMITTED"] } } }).catch(() => 0),
    db.stockCount.count({ where: { ...branch, status: "APPROVED", countedAt: { gte: monthStart } } }).catch(() => 0),
    // StockCountItem has no orgId of its own — scope through its parent count.
    prisma.stockCountItem.count({ where: { varianceQty: { not: 0 }, stockCount: { orgId: user.orgId, ...branch } } }).catch(() => 0),
    // The figures on the status tabs.
    db.stockCount.count({ where: { ...branch } }).catch(() => 0),
    db.stockCount.count({ where: { ...branch, status: "APPROVED" } }).catch(() => 0),
    db.stockCount.count({ where: { ...branch, status: "CANCELLED" } }).catch(() => 0),
  ]);

  const varianceCount = varianceItems;
  const pageView = paginationView(page, countsTotal, pageSize);
  const hrefForPageFilters = { q: q || "", status: statusFilter !== "all" ? statusFilter : "", sort: sort !== "newest" ? sort : "", size: pageSize !== PAGE_SIZE ? pageSize : "", branch: branchView.picked ?? "" };
  const hrefForPage = pageHrefBuilder("/inventory/stock-counts", hrefForPageFilters);
  const hrefForPageSize = sizeHrefBuilder("/inventory/stock-counts", hrefForPageFilters);

  const fmt = (d: Date) => d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" });

  const keep: Record<string, string> = {
    sort: sort !== "newest" ? sort : "",
    size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
    branch: branchView.picked ?? "",
  };
  const tabHref = (status: string, query: string) => {
    const p = new URLSearchParams(Object.entries(keep).filter(([, v]) => v));
    if (query) p.set("q", query);
    if (status !== "all") p.set("status", status);
    const qs = p.toString();
    return qs ? `/inventory/stock-counts?${qs}` : "/inventory/stock-counts";
  };
  const TABS = [
    { key: "all", label: "All", count: allCount },
    { key: "open", label: "In progress", count: inProgressCount },
    { key: "approved", label: "Approved", count: approvedCount },
    { key: "cancelled", label: "Cancelled", count: cancelledCount },
  ];
  const countHref = (count: (typeof counts)[number]) => `/inventory/stock-counts/${linkRef(count.countNumber, count.id)}`;
  const locationLabel = (count: (typeof counts)[number]) => `${count.location.name}${count.location.code ? ` (${count.location.code})` : ""}`;

  // Named so the same menu renders in the table and in the phone card.
  const renderCountActions = (count: (typeof counts)[number]) => (
    <RowActionsMenu label={`Actions for ${count.countNumber}`} size="compact">
      <div className="py-1 text-left">
        <MenuActionLink href={countHref(count)} icon="open">Open</MenuActionLink>
      </div>
    </RowActionsMenu>
  );

  // One sort form: beside the search on a laptop, under the toolbar on a phone.
  const sortForm = (
    <form method="GET" action="/inventory/stock-counts" className="flex items-center gap-1.5">
      {q ? <input type="hidden" name="q" value={q} /> : null}
      <input type="hidden" name="status" value={statusFilter} />
      {pageSize !== PAGE_SIZE ? <input type="hidden" name="size" value={pageSize} /> : null}
      {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
      <select name="sort" aria-label="Sort by" defaultValue={sort} className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink-muted)] outline-none focus:border-[var(--accent)]/50">
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
      </select>
      <button type="submit" className="btn-premium-secondary h-9 rounded-[10px] px-3 text-[0.8125rem] font-medium">Apply</button>
    </form>
  );

  return (
    <ListPageLayout
      topBar={<HubTabs items={INVENTORY_TABS} />}
      filters={
        <>
          {branchView.showPicker ? (
            <div className="flex justify-end max-sm:justify-stretch">
              <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
            </div>
          ) : branchView.showLimitNote && branchView.branchName ? (
            <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
          ) : null}
          <StatCards
            cards={[
              { label: "Counts", value: allCount, muted: allCount === 0 },
              { label: "In progress", value: inProgressCount, sub: "not approved yet", muted: inProgressCount === 0 },
              { label: "Finished this month", value: completedThisMonth, muted: completedThisMonth === 0 },
              // Stock the books cannot account for. It is the one figure on
              // this page that asks for someone's attention.
              { label: "Items that did not match", value: varianceCount, sub: "counted differently from expected", tone: varianceCount > 0 ? "warn" as const : "good" as const, muted: varianceCount === 0 },
            ]}
          />
          <DocListToolbar
            action="/inventory/stock-counts"
            q={q}
            hidden={{ ...keep, status: statusFilter !== "all" ? statusFilter : "" }}
            clearHref={tabHref(statusFilter, "")}
            label="Search counts"
            placeholder="Search count number or location"
            phonePlaceholder="Search counts"
            tabs={TABS.map((t) => ({ ...t, href: tabHref(t.key, q), active: statusFilter === t.key }))}
            extra={sortForm}
            primary={<Link href="/inventory/stock-counts/new" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">New count</Link>}
            phonePrimary={<Link href="/inventory/stock-counts/new" className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold">New count</Link>}
          />
          <div className="lg:hidden">{sortForm}</div>
        </>
      }
    >
      <DataTable stickyHeader
        rows={counts}
        getRowKey={(count) => count.id}
        pagination={{ page: pageView.page, pageSize, total: countsTotal, hrefForPage, hrefForSize: hrefForPageSize, unit: "counts" }}
        empty={
          q || statusFilter !== "all" ? (
            <>No counts match. <Link href={`/inventory/stock-counts${branchQuery(branchView, "?")}`} className="text-[var(--accent)] hover:underline">Show all counts</Link></>
          ) : (
            "No stock counts yet. Start one with New count."
          )
        }
        columns={[
          {
            key: "count",
            header: "Count",
            cell: (count) => (
              <Link href={countHref(count)} className="mono font-semibold text-[var(--ink)] hover:text-[var(--accent)]">{count.countNumber}</Link>
            ),
          },
          {
            key: "location",
            header: "Location",
            className: "text-[var(--ink-muted)]",
            cell: (count) => locationLabel(count),
          },
          {
            key: "by",
            header: "Counted by",
            headerClassName: "hidden xl:table-cell",
            className: "hidden text-[var(--ink-muted)] xl:table-cell",
            cell: (count) => count.createdBy.name || count.createdBy.email,
          },
          {
            key: "items",
            header: "Items",
            align: "right",
            className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
            cell: (count) => count._count.items,
          },
          {
            key: "date",
            header: "Date",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (count) => fmt(count.countedAt),
          },
          {
            key: "status",
            header: "Status",
            cell: (count) => (
              <StatusBadge tone={toneFor(STATUS_TONES, count.status)}>{statusWords(count.status)}</StatusBadge>
            ),
          },
        ]}
        renderMobileCard={(count) => (
          <div className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={countHref(count)} className="mono min-w-0 font-bold text-[var(--ink)] [overflow-wrap:anywhere]">{count.countNumber}</Link>
                <span className="shrink-0 tabular-nums text-[var(--ink)]">{count._count.items} item{count._count.items === 1 ? "" : "s"}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-[0.75rem] text-[var(--ink-muted)]">{locationLabel(count)}, {fmt(count.countedAt)}</p>
                <StatusBadge tone={toneFor(STATUS_TONES, count.status)}>{statusWords(count.status)}</StatusBadge>
              </div>
            </div>
            <div className="shrink-0">{renderCountActions(count)}</div>
          </div>
        )}
        actions={renderCountActions}
      />
    </ListPageLayout>
  );
}

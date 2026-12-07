import { linkRef, shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { can } from "@/lib/permissions";
import { icontains } from "@/lib/db/search";
import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { HubTabs } from "@/components/shared/HubTabs";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import { RowActionsMenu, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { formatMoney } from "@/lib/currency";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";

export const dynamic = "force-dynamic";

// What staff call each state. "Posted" is the books' word for a delivery that
// has been taken into stock.
const STATUS_WORDS: Record<string, { label: string; tone: BadgeTone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  POSTED: { label: "Received", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "danger" },
};

export default async function GoodsReceivedPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  // The business's own currency, not a fixed one.
  const homeCurrency = org.baseCurrency;
  if (!can.manageInventory(user)) redirect("/inventory");

  const params = (((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>);
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const q = String(params.q ?? "").trim();
  const statusFilter = String(params.status ?? "all").trim().toLowerCase();
  const sort = params.sort === "oldest" ? "oldest" : "newest";

  // A staff member with a branch sees that branch's receipts only (ADR-012);
  // anyone else may narrow the list to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(orgId, user, typeof params.branch === "string" ? params.branch : null);
  const branch = branchView.where;
  const where = {
    orgId,
    ...branch,
    ...(statusFilter !== "all" && ["posted", "cancelled"].includes(statusFilter)
      ? { status: statusFilter.toUpperCase() as never }
      : {}),
    ...(q
      ? {
          OR: [
            { grnNumber: icontains(q) },
            { supplier: { name: icontains(q) } },
            { po: { reference: icontains(q) } },
          ],
        }
      : {}),
  };
  const orderBy = sort === "oldest" ? { receivedAt: "asc" as const } : { receivedAt: "desc" as const };

  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const [notes, notesTotal, receivedThisMonth, statusGroups] = await Promise.all([
    prisma.goodsReceived.findMany({
      where,
      include: {
        supplier: { select: { name: true } },
        po: { select: { id: true, reference: true } },
        location: { select: { name: true, code: true } },
        items: { select: { quantity: true, unitCost: true } },
      },
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }).catch(() => []),
    prisma.goodsReceived.count({ where }).catch(() => 0),
    prisma.goodsReceived.count({ where: { orgId, ...branch, receivedAt: { gte: monthStart } } }).catch(() => 0),
    // Counts for the tabs, across the whole org rather than the current search.
    prisma.goodsReceived.groupBy({ by: ["status"], where: { orgId, ...branch }, _count: { _all: true } }).catch(() => [] as Array<{ status: string; _count: { _all: number } }>),
  ]);
  const statusCount = (code: string) => statusGroups.find((g) => g.status === code)?._count._all ?? 0;
  const allCount = statusGroups.reduce((sum, g) => sum + g._count._all, 0);

  const pageView = paginationView(page, notesTotal, pageSize);
  const hrefForPageFilters = { q: q || "", status: statusFilter !== "all" ? statusFilter : "", sort: sort !== "newest" ? sort : "", size: pageSize !== PAGE_SIZE ? pageSize : "", branch: branchView.picked ?? "" };
  const hrefForPage = pageHrefBuilder("/inventory/goods-received", hrefForPageFilters);
  const hrefForPageSize = sizeHrefBuilder("/inventory/goods-received", hrefForPageFilters);

  const fmt = (d: Date) => d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" });
  const valueOf = (grn: (typeof notes)[number]) => grn.items.reduce((sum, item) => sum + item.quantity * item.unitCost, 0);
  const tabHref = (key: string, query: string) =>
    `/inventory/goods-received?status=${key}${query ? `&q=${encodeURIComponent(query)}` : ""}${sort !== "newest" ? `&sort=${sort}` : ""}${branchQuery(branchView)}`;
  const quietButton = "inline-flex h-9 items-center rounded-[10px] border border-[var(--line)] px-3 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";

  const rowMenu = (grn: (typeof notes)[number]) => (
    <RowActionsMenu label={`Goods received ${grn.grnNumber}`}>
      <MenuActionLink href={`/inventory/goods-received/${linkRef(grn.grnNumber, grn.id)}`} icon="open">Open</MenuActionLink>
      <MenuActionLink href={`/api/procurement/documents/goods-received/${grn.id}`} external icon="download">Print</MenuActionLink>
    </RowActionsMenu>
  );

  return (
    <ListPageLayout
      topBar={<HubTabs items={INVENTORY_TABS} />}
      headerNode={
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
              { label: "Deliveries", value: allCount, sub: "received so far" },
              { label: "This month", value: receivedThisMonth, sub: "received", tone: receivedThisMonth > 0 ? "good" : "neutral", muted: receivedThisMonth === 0 },
            ]}
          />
        </>
      }
      filters={
        <DocListToolbar
          action="/inventory/goods-received"
          q={q}
          hidden={{ status: statusFilter, sort: sort !== "newest" ? sort : "", branch: branchView.picked ?? "" }}
          clearHref={tabHref(statusFilter, "")}
          label="Search goods received"
          placeholder="Search number, supplier or order"
          phonePlaceholder="Search goods received"
          tabs={[
            { key: "all", label: "All", count: allCount },
            { key: "posted", label: "Received", count: statusCount("POSTED") },
            { key: "cancelled", label: "Cancelled", count: statusCount("CANCELLED") },
          ].map((t) => ({ ...t, href: tabHref(t.key, q), active: statusFilter === t.key }))}
          extra={
            <>
              <form method="GET" action="/inventory/goods-received" className="flex items-center gap-1.5">
                <input type="hidden" name="status" value={statusFilter} />
                {q ? <input type="hidden" name="q" value={q} /> : null}
                {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
                <select name="sort" aria-label="Sort by" defaultValue={sort} className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50">
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                </select>
                <button type="submit" className={quietButton}>Apply</button>
              </form>
              <Link prefetch={false} href={`/api/procurement/export?${new URLSearchParams({ type: "goods-received", ...(q ? { q } : {}), ...(statusFilter !== "all" ? { status: statusFilter } : {}), ...(branchView.picked ? { branch: branchView.picked } : {}) }).toString()}`} className={quietButton}>Export</Link>
            </>
          }
          primary={<Link href="/inventory/purchase-orders" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">Receive stock</Link>}
          phonePrimary={<Link href="/inventory/purchase-orders" className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold">Receive stock</Link>}
        />
      }
    >
      <DataTable stickyHeader
        rows={notes}
        getRowKey={(grn) => grn.id}
        pagination={{ page: pageView.page, pageSize, total: notesTotal, hrefForPage, hrefForSize: hrefForPageSize, unit: "deliveries" }}
        empty={
          q || statusFilter !== "all" ? (
            <>Nothing matches. <Link href={`/inventory/goods-received${branchQuery(branchView, "?")}`} className="text-[var(--accent)] hover:underline">Show everything</Link></>
          ) : (
            "Nothing received yet. Open an order to receive its stock."
          )
        }
        columns={[
          {
            key: "grn",
            header: "Goods received",
            cell: (grn) => (
              <Link href={`/inventory/goods-received/${linkRef(grn.grnNumber, grn.id)}`} className="mono font-semibold text-[var(--ink)] hover:text-[var(--accent)]">
                {grn.grnNumber}
              </Link>
            ),
          },
          {
            key: "supplier",
            header: "Supplier",
            className: "max-w-[16rem] truncate text-[var(--ink)]",
            cell: (grn) => grn.supplier.name,
          },
          {
            key: "po",
            header: "Order",
            className: "text-[var(--ink-muted)]",
            cell: (grn) => grn.po ? (
              <Link href={`/inventory/purchase-orders/${shortId(grn.po.id)}`} className="mono hover:text-[var(--accent)]">
                {grn.po.reference ?? `PO-${grn.po.id.slice(-6).toUpperCase()}`}
              </Link>
            ) : "—",
          },
          {
            key: "location",
            header: "Received into",
            headerClassName: "hidden xl:table-cell",
            className: "hidden text-[var(--ink-muted)] xl:table-cell",
            cell: (grn) => `${grn.location.name}${grn.location.code ? ` (${grn.location.code})` : ""}`,
          },
          {
            key: "status",
            header: "Status",
            cell: (grn) => <StatusBadge tone={STATUS_WORDS[grn.status]?.tone ?? "neutral"}>{STATUS_WORDS[grn.status]?.label ?? grn.status}</StatusBadge>,
          },
          {
            key: "received",
            header: "Received on",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (grn) => fmt(grn.receivedAt),
          },
          {
            key: "value",
            header: "Value",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (grn) => formatMoney(valueOf(grn), homeCurrency),
          },
        ]}
        actions={rowMenu}
        renderMobileCard={(grn) => (
          <div className="relative">
            <Link href={`/inventory/goods-received/${linkRef(grn.grnNumber, grn.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{grn.supplier.name}</p>
                <p className="shrink-0 font-bold tabular-nums text-[var(--ink)]">{formatMoney(valueOf(grn), homeCurrency)}</p>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                <p className="min-w-0 text-[var(--ink-muted)] [overflow-wrap:anywhere]">{grn.grnNumber}, {fmt(grn.receivedAt)}</p>
                <StatusBadge tone={STATUS_WORDS[grn.status]?.tone ?? "neutral"}>{STATUS_WORDS[grn.status]?.label ?? grn.status}</StatusBadge>
              </div>
            </Link>
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{rowMenu(grn)}</div>
          </div>
        )}
      />
    </ListPageLayout>
  );
}

import { shortId } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import { startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { getCurrentUserRole } from "@/lib/session";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/permissions";
import { icontains } from "@/lib/db/search";
import { formatMoney, toBaseAmount } from "@/lib/currency";
import { loadOrgBaseCurrency } from "@/app/(app)/dashboard/sections/data";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { HubTabs } from "@/components/shared/HubTabs";
import { isUnknownSupplier, needsDetailsWhere } from "@/lib/inventory/purchase-details";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { RowActionsMenu, MenuActionLink, MenuActionButton, MenuSection, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { deletePurchaseOrderAction, setPurchaseOrderStatusAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  ORDERED: "sky",
  PARTIAL: "warning",
  RECEIVED: "success",
  CANCELLED: "danger",
};

// What the stored status reads as on the screen.
const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  ORDERED: "Ordered",
  PARTIAL: "Part received",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
};

function fmtDate(d: Date | null) {
  return d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "-";
}

function poNumber(po: { reference: string | null; id: string }) {
  return po.reference ?? `PO-${po.id.slice(-6).toUpperCase()}`;
}

export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; size?: string; q?: string; status?: string; sort?: string; branch?: string }>;
}) {
  const { user } = await getCurrentUserRole();
  const orgId = user.orgId;
  if (!orgId) redirect("/login");
  if (!can.manageInventory(user)) redirect("/inventory");

  const params = await searchParams;
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const q = (params.q ?? "").trim();
  const statusFilter = (params.status ?? "all").trim().toLowerCase();
  const sort = params.sort === "expected" ? "expected" : "newest";

  const now = new Date();
  const tz = await loadOrgZone(orgId);
  const monthStart = startOfMonthIn(now, tz);

  // A staff member with a branch sees that branch's orders only (ADR-012);
  // anyone else may narrow the list to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(orgId, user, params.branch);
  const branch = branchView.where;
  const where = {
    orgId,
    ...branch,
    ...(statusFilter === "overdue"
      ? { status: { in: ["ORDERED", "PARTIAL"] as never }, expectedAt: { lt: now } }
      : statusFilter === "needs-cost"
        ? { AND: [needsDetailsWhere] }
      : statusFilter !== "all" && ["draft", "ordered", "partial", "received", "cancelled"].includes(statusFilter)
        ? { status: statusFilter.toUpperCase() as never }
        : {}),
    ...(q
      ? {
          OR: [
            { reference: icontains(q) },
            { supplier: { name: icontains(q) } },
            { items: { some: { description: icontains(q) } } },
          ],
        }
      : {}),
  };
  const orderBy =
    sort === "expected" ? { expectedAt: "asc" as const } : { createdAt: "desc" as const };
  const [total, orders, pendingItems, openCount, receivingCount, overdueCount, thisMonthCount, statusCounts, needsCostCount] = await Promise.all([
    prisma.purchaseOrder.count({ where }),
    prisma.purchaseOrder.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        supplier: { select: { id: true, name: true, isActive: true } },
        supplierBills: { where: { status: { not: "CANCELLED" } }, select: { id: true }, take: 1 },
        items: { select: { description: true, qtyOrdered: true, qtyReceived: true, unitCost: true }, orderBy: { createdAt: "asc" } },
        _count: { select: { goodsReceivedNotes: true, supplierBills: true, purchaseRequests: true } },
      },
    }),
    prisma.purchaseOrderItem.findMany({
      where: { po: { orgId, ...branch, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } } },
      select: { qtyOrdered: true, unitCost: true, po: { select: { currency: true, exchangeRateToBase: true } } },
    }).catch(() => [] as { qtyOrdered: number; unitCost: number; po: { currency: string; exchangeRateToBase: number | null } }[]),
    prisma.purchaseOrder.count({ where: { orgId, ...branch, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } } }),
    prisma.purchaseOrder.count({ where: { orgId, ...branch, status: { in: ["ORDERED", "PARTIAL"] } } }),
    prisma.purchaseOrder.count({ where: { orgId, ...branch, status: { in: ["ORDERED", "PARTIAL"] }, expectedAt: { lt: now } } }),
    prisma.purchaseOrder.count({ where: { orgId, ...branch, createdAt: { gte: monthStart } } }),
    // For the counts on the status tabs.
    prisma.purchaseOrder.groupBy({ by: ["status"], where: { orgId, ...branch }, _count: { _all: true } }),
    prisma.purchaseOrder.count({ where: { orgId, ...branch, AND: [needsDetailsWhere] } }),
  ]);

  // KPIs stay whole-dataset: counts come from count({ where }); pendingValue is
  // the full open-item set, each order converted to base currency at the rate
  // snapshotted on it, so orders in different currencies can be added up.
  const baseCurrency = await loadOrgBaseCurrency(orgId);
  const pendingValue = pendingItems.reduce(
    (sum, item) => sum + toBaseAmount({ amount: item.qtyOrdered * item.unitCost, currency: item.po.currency, baseCurrency, exchangeRateToBase: item.po.exchangeRateToBase }),
    0,
  );
  const pageView = paginationView(page, total, pageSize);
  const poHrefFilters = {
    q: q || "",
    status: statusFilter !== "all" ? statusFilter : "",
    sort: sort !== "newest" ? sort : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const poHref = pageHrefBuilder("/inventory/purchase-orders", poHrefFilters);
  const poHrefSize = sizeHrefBuilder("/inventory/purchase-orders", poHrefFilters);

  // Named so the same actions render in the desktop table AND the mobile card.
  const renderPoActions = (po: (typeof orders)[number]) => {
    const receivable = ["ORDERED", "PARTIAL"].includes(po.status);
    return (
      <RowActionsMenu label={`Order ${poNumber(po)}`}>
        <MenuActionLink href={`/inventory/purchase-orders/${shortId(po.id)}`} icon="open">Open</MenuActionLink>
        <MenuActionLink href={`/api/procurement/documents/purchase-order/${po.id}`} external icon="download">Print</MenuActionLink>
        {po.status === "DRAFT" ? (
          <form action={setPurchaseOrderStatusAction}>
            <input type="hidden" name="id" value={po.id} />
            <input type="hidden" name="status" value="ORDERED" />
            <MenuActionButton icon="delivery" tone="accent">Send to supplier</MenuActionButton>
          </form>
        ) : receivable ? (
          <MenuActionLink href={`/inventory/purchase-orders/${shortId(po.id)}#receive`} icon="delivery" tone="accent">Receive stock</MenuActionLink>
        ) : null}
        {needsCost(po) ? <MenuActionLink href={`/inventory/purchase-orders/${shortId(po.id)}#cost`} icon="edit" tone="accent">Add cost</MenuActionLink> : null}
        <MenuSection label="Danger zone" />
        <MenuDestructiveRow>
          <form action={deletePurchaseOrderAction}>
            <input type="hidden" name="id" value={po.id} />
            <MenuActionButton icon="delete" tone="danger">Delete</MenuActionButton>
          </form>
        </MenuDestructiveRow>
      </RowActionsMenu>
    );
  };

  // The other filters a tab, a search or a sort has to carry along.
  const listHref = (status: string, query: string) => {
    const p = new URLSearchParams();
    if (status !== "all") p.set("status", status);
    if (query) p.set("q", query);
    if (sort !== "newest") p.set("sort", sort);
    if (pageSize !== PAGE_SIZE) p.set("size", String(pageSize));
    if (branchView.picked) p.set("branch", branchView.picked);
    const qs = p.toString();
    return qs ? `/inventory/purchase-orders?${qs}` : "/inventory/purchase-orders";
  };
  const countFor = (status: string) => statusCounts.find((row) => row.status === status)?._count._all ?? 0;
  const tabCounts: Record<string, number> = {
    all: statusCounts.reduce((sum, row) => sum + row._count._all, 0),
    draft: countFor("DRAFT"),
    ordered: countFor("ORDERED"),
    partial: countFor("PARTIAL"),
    received: countFor("RECEIVED"),
    overdue: overdueCount,
    "needs-cost": needsCostCount,
  };
  // The same rule as needsDetailsWhere, for a row already loaded.
  const needsCost = (po: (typeof orders)[number]) =>
    ["RECEIVED", "PARTIAL"].includes(po.status) && !po.supplierBills.length &&
    (isUnknownSupplier(po.supplier) || po.items.some((i) => i.qtyReceived > 0 && i.unitCost <= 0));
  const orderTotal = (po: (typeof orders)[number]) =>
    formatMoney(po.items.reduce((sum, item) => sum + item.qtyOrdered * item.unitCost, 0), po.currency);
  const receivedOf = (po: (typeof orders)[number]) =>
    `${po.items.reduce((sum, item) => sum + item.qtyReceived, 0)} of ${po.items.reduce((sum, item) => sum + item.qtyOrdered, 0)}`;
  // Orders waiting for a cost often share one stand-in supplier and a total of
  // nothing, so those rows name the goods.
  const goodsOf = (po: (typeof orders)[number]) =>
    needsCost(po) && po.items.length
      ? `${po.items[0].description}${po.items.length > 1 ? ` and ${po.items.length - 1} more` : ""}`
      : null;
  const isLate = (po: (typeof orders)[number]) =>
    Boolean(["ORDERED", "PARTIAL"].includes(po.status) && po.expectedAt && po.expectedAt < now);
  const statusBadges = (po: (typeof orders)[number]) => (
    <span className="inline-flex shrink-0 items-center gap-1">
      <StatusBadge tone={toneFor(STATUS_TONES, po.status)}>{STATUS_LABELS[po.status] ?? po.status}</StatusBadge>
      {needsCost(po) ? <StatusBadge tone="warning">Needs cost</StatusBadge> : null}
      {isLate(po) ? <StatusBadge tone="danger">Late</StatusBadge> : null}
    </span>
  );

  const quietButton =
    "rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  const sortForm = (
    <form method="GET" action="/inventory/purchase-orders" className="flex items-center gap-1.5">
      {q ? <input type="hidden" name="q" value={q} /> : null}
      <input type="hidden" name="status" value={statusFilter} />
      {pageSize !== PAGE_SIZE ? <input type="hidden" name="size" value={pageSize} /> : null}
      {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
      <select name="sort" aria-label="Sort by" defaultValue={sort} className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50">
        <option value="newest">Newest first</option>
        <option value="expected">Expected soonest first</option>
      </select>
      <button type="submit" className={quietButton}>Apply</button>
      {sort !== "newest" ? (
        <Link href={`/inventory/purchase-orders${branchQuery(branchView, "?")}`} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
      ) : null}
    </form>
  );
  // The second way to start: goods bought and already in hand.
  const otherLinks = (
    <>
      <Link prefetch={false} href={`/api/procurement/export?${new URLSearchParams({ type: "purchase-orders", ...(q ? { q } : {}), ...(statusFilter !== "all" ? { status: statusFilter } : {}), ...(branchView.picked ? { branch: branchView.picked } : {}) }).toString()}`} className={quietButton}>Export</Link>
      <Link href="/inventory/purchase-orders/new?fast=1" className={quietButton}>Record a purchase already received</Link>
    </>
  );

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <HubTabs items={INVENTORY_TABS} />

      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}

      <StatCards
        cards={[
          { label: "Open orders", value: openCount, sub: `${thisMonthCount} made this month`, muted: openCount === 0 },
          { label: "Waiting to arrive", value: receivingCount, muted: receivingCount === 0, href: `/inventory/goods-received${branchQuery(branchView, "?")}` },
          { label: "Late", value: overdueCount, sub: "past the day expected", tone: overdueCount > 0 ? "crit" : "neutral", muted: overdueCount === 0, href: `/inventory/purchase-orders?status=overdue${branchQuery(branchView)}` },
          { label: "Still to arrive", value: formatMoney(pendingValue, baseCurrency), sub: "value of open orders", muted: pendingValue === 0 },
        ]}
      />

      <DocListToolbar
        action="/inventory/purchase-orders"
        q={q}
        hidden={{
          status: statusFilter !== "all" ? statusFilter : "",
          sort: sort !== "newest" ? sort : "",
          size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
          branch: branchView.picked ?? "",
        }}
        clearHref={listHref(statusFilter, "")}
        label="Search orders"
        placeholder="Search order number, supplier or item"
        phonePlaceholder="Search orders"
        tabs={[
          { key: "all", label: "All" },
          { key: "draft", label: "Draft" },
          { key: "ordered", label: "Ordered" },
          { key: "partial", label: "Part received" },
          { key: "received", label: "Received" },
          { key: "needs-cost", label: "Needs cost" },
          { key: "overdue", label: "Late" },
        ].map((t) => ({
          ...t,
          href: listHref(t.key, q),
          active: statusFilter === t.key,
          count: tabCounts[t.key] ?? 0,
          danger: t.key === "overdue" || t.key === "needs-cost",
        }))}
        extra={<>{sortForm}{otherLinks}</>}
        primary={<Link href="/inventory/purchase-orders/new" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">New order</Link>}
        phonePrimary={<Link href="/inventory/purchase-orders/new" className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold">New order</Link>}
      />
      {/* The toolbar shows these on a laptop only; a phone gets them here. */}
      <div className="flex flex-wrap items-center gap-2 lg:hidden">{sortForm}{otherLinks}</div>

      <DataTable stickyHeader
        rows={orders}
        getRowKey={(po) => po.id}
        empty={
          q || statusFilter !== "all" ? (
            <>No orders match. <Link href={`/inventory/purchase-orders${branchQuery(branchView, "?")}`} className="text-[var(--accent)] hover:underline">Show all orders</Link></>
          ) : (
            <>No orders yet. <Link href="/inventory/purchase-orders/new" className="text-[var(--accent)] hover:underline">New order</Link></>
          )
        }
        columns={[
          {
            key: "po",
            header: "Order",
            cell: (po) => (
              <Link href={`/inventory/purchase-orders/${shortId(po.id)}`} className="mono font-semibold text-[var(--ink)] hover:underline">{poNumber(po)}</Link>
            ),
          },
          {
            key: "supplier",
            header: "Supplier",
            className: "font-medium text-[var(--ink)]",
            cell: (po) => (
              <>
                {po.supplier.name}
                {goodsOf(po) ? <span className="block text-[0.75rem] font-normal text-[var(--ink-muted)]">{goodsOf(po)}</span> : null}
              </>
            ),
          },
          {
            key: "status",
            header: "Status",
            cell: (po) => statusBadges(po),
          },
          {
            key: "lines",
            header: "Items",
            align: "right",
            headerClassName: "hidden xl:table-cell",
            className: "hidden tabular-nums text-[var(--ink-muted)] xl:table-cell",
            cell: (po) => po.items.length,
          },
          {
            key: "received",
            header: "Received",
            align: "right",
            className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
            cell: (po) => receivedOf(po),
          },
          {
            key: "value",
            header: "Total",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (po) => orderTotal(po),
          },
          {
            key: "ordered",
            header: "Ordered on",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
            cell: (po) => fmtDate(po.orderedAt),
          },
          {
            key: "expected",
            header: "Expected",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (po) => fmtDate(po.expectedAt),
          },
        ]}
        renderMobileCard={(po) => (
          <div className="relative">
            <Link href={`/inventory/purchase-orders/${shortId(po.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
              <div className="flex items-baseline justify-between gap-3">
                <p className="mono text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{poNumber(po)}</p>
                <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{orderTotal(po)}</p>
              </div>
              {goodsOf(po) ? <p className="mt-0.5 text-[0.8125rem] text-[var(--ink)] [overflow-wrap:anywhere]">{goodsOf(po)}</p> : null}
              <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                <p className="text-[var(--ink-muted)] [overflow-wrap:anywhere]">{po.supplier.name}, {receivedOf(po)} received</p>
                {statusBadges(po)}
              </div>
            </Link>
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderPoActions(po)}</div>
          </div>
        )}
        actions={renderPoActions}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="orders"
        hrefForPage={poHref}
        pageSize={pageSize}
        hrefForSize={poHrefSize}
      />
    </section>
  );
}

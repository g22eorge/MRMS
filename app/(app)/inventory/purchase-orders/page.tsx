import { loadOrgZone } from "@/lib/org-zone";
import { startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { getCurrentUserRole } from "@/lib/session";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { can } from "@/lib/permissions";
import { icontains } from "@/lib/db/search";
import { formatMoney, toBaseAmount } from "@/lib/currency";
import { loadOrgBaseCurrency } from "@/app/(app)/dashboard/sections/data";
import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { HubTabs } from "@/components/shared/HubTabs";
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

function fmtDate(d: Date | null) {
  return d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "-";
}

function poNumber(po: { reference: string | null; id: string }) {
  return po.reference ?? `PO-${po.id.slice(-6).toUpperCase()}`;
}

export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; size?: string; q?: string; status?: string; sort?: string }>;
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

  const where = {
    orgId,
    ...(statusFilter === "overdue"
      ? { status: { in: ["ORDERED", "PARTIAL"] as never }, expectedAt: { lt: now } }
      : statusFilter !== "all" && ["draft", "ordered", "partial", "received", "cancelled"].includes(statusFilter)
        ? { status: statusFilter.toUpperCase() as never }
        : {}),
    ...(q
      ? {
          OR: [
            { reference: icontains(q) },
            { supplier: { name: icontains(q) } },
          ],
        }
      : {}),
  };
  const orderBy =
    sort === "expected" ? { expectedAt: "asc" as const } : { createdAt: "desc" as const };
  const [total, orders, pendingItems, openCount, receivingCount, overdueCount, thisMonthCount] = await Promise.all([
    prisma.purchaseOrder.count({ where }),
    prisma.purchaseOrder.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        supplier: { select: { id: true, name: true } },
        items: { select: { qtyOrdered: true, qtyReceived: true, unitCost: true } },
        _count: { select: { goodsReceivedNotes: true, supplierBills: true, purchaseRequests: true } },
      },
    }),
    prisma.purchaseOrderItem.findMany({
      where: { po: { orgId, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } } },
      select: { qtyOrdered: true, unitCost: true, po: { select: { currency: true, exchangeRateToBase: true } } },
    }).catch(() => [] as { qtyOrdered: number; unitCost: number; po: { currency: string; exchangeRateToBase: number | null } }[]),
    prisma.purchaseOrder.count({ where: { orgId, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } } }),
    prisma.purchaseOrder.count({ where: { orgId, status: { in: ["ORDERED", "PARTIAL"] } } }),
    prisma.purchaseOrder.count({ where: { orgId, status: { in: ["ORDERED", "PARTIAL"] }, expectedAt: { lt: now } } }),
    prisma.purchaseOrder.count({ where: { orgId, createdAt: { gte: monthStart } } }),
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
  };
  const poHref = pageHrefBuilder("/inventory/purchase-orders", poHrefFilters);
  const poHrefSize = sizeHrefBuilder("/inventory/purchase-orders", poHrefFilters);

  // Named so the same actions render in the desktop table AND the mobile card.
  const renderPoActions = (po: (typeof orders)[number]) => {
    const receivable = ["ORDERED", "PARTIAL"].includes(po.status);
    return (
      <RowActionsMenu label={`PO ${poNumber(po)}`}>
        <MenuActionLink href={`/inventory/purchase-orders/${po.id}`} icon="open">View</MenuActionLink>
        <MenuActionLink href={`/api/procurement/documents/purchase-order/${po.id}`} external icon="download">Print / PDF</MenuActionLink>
        {po.status === "DRAFT" ? (
          <form action={setPurchaseOrderStatusAction}>
            <input type="hidden" name="id" value={po.id} />
            <input type="hidden" name="status" value="ORDERED" />
            <MenuActionButton icon="delivery" tone="accent">Issue</MenuActionButton>
          </form>
        ) : receivable ? (
          <MenuActionLink href={`/inventory/purchase-orders/${po.id}#receive`} icon="delivery" tone="accent">Receive stock</MenuActionLink>
        ) : null}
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

  return (
    <ListPageLayout
      topBar={<HubTabs items={INVENTORY_TABS} />}
      header={{
        title: "Purchase Orders",
        actions: (
          <>
            <Link href="/inventory" className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">Inventory</Link>
            <Link href="/api/procurement/export?type=purchase-orders" className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">Export CSV</Link>
            <Link href="/inventory/purchase-orders/new" className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">New PO</Link>
            <Link href="/inventory/purchase-orders/new?fast=1" className="btn-premium rounded-lg px-3 py-1.5 text-xs font-semibold">Buy & Receive</Link>
          </>
        ),
        // Tones and destinations, where before every figure looked the same and
        // went nowhere. Overdue is the only one that means something is wrong;
        // total and open are the normal state of a buying desk, and colouring
        // the normal state is how a reader learns to ignore the colours.
        kpis: [
          { label: "Total", value: total, href: "/inventory/purchase-orders" },
          { label: "Open", value: openCount, muted: openCount === 0 },
          { label: "Receiving", value: receivingCount, muted: receivingCount === 0, href: "/inventory/goods-received" },
          { label: "Overdue", value: overdueCount, tone: overdueCount > 0 ? "crit" as const : "good" as const, muted: overdueCount === 0, href: "/inventory/purchase-orders?status=overdue" },
          { label: "Pending", value: formatMoney(pendingValue, baseCurrency), sub: "awaiting receipt", muted: pendingValue === 0 },
        ],
      }}
      filters={
        <>
          {overdueCount > 0 && statusFilter !== "overdue" ? (
            <Link href="/inventory/purchase-orders?status=overdue" className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-4 py-2.5 text-[0.8125rem] text-[var(--ink-muted)] transition hover:text-[var(--ink)]">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden />
              <span><span className="font-semibold text-[var(--ink)]">{overdueCount} overdue order{overdueCount === 1 ? "" : "s"}</span> past expected delivery — review →</span>
            </Link>
          ) : null}
          <form method="GET" action="/inventory/purchase-orders" className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2">
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: "all", label: "All" },
                { key: "draft", label: "Draft" },
                { key: "ordered", label: "Ordered" },
                { key: "partial", label: "Partial" },
                { key: "received", label: "Received" },
                { key: "overdue", label: "Overdue" },
              ].map((s) => (
                <Link
                  key={s.key}
                  href={`/inventory/purchase-orders?status=${s.key}${q ? `&q=${encodeURIComponent(q)}` : ""}${sort !== "newest" ? `&sort=${sort}` : ""}`}
                  className={`rounded-full px-3 py-1 text-[0.75rem] font-semibold transition ${
                    statusFilter === s.key
                      ? "border border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]"
                      : "border border-transparent text-[var(--ink-muted)] hover:border-[var(--line)] hover:text-[var(--ink)]"
                  }`}
                >
                  {s.label}
                </Link>
              ))}
            </div>
            <input type="hidden" name="status" value={statusFilter} />
            <label className="sr-only" htmlFor="po-search">Search purchase orders</label>
            <input
              id="po-search"
              name="q"
              defaultValue={q}
              placeholder="PO #, supplier…"
              className="ml-auto h-8 w-52 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50"
            />
            <select name="sort" defaultValue={sort} className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink-muted)] outline-none focus:border-[var(--accent)]/50">
              <option value="newest">Newest</option>
              <option value="expected">Expected first</option>
            </select>
            <button type="submit" className="h-8 rounded-lg border border-[var(--line)] px-3 text-[0.8125rem] font-semibold text-[var(--ink-muted)] transition hover:text-[var(--ink)]">
              Filter
            </button>
            {q || statusFilter !== "all" || sort !== "newest" ? (
              <Link href="/inventory/purchase-orders" className="h-8 rounded-lg border border-[var(--line)] px-3 py-1.5 text-[0.8125rem] font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink)]">Reset</Link>
            ) : null}
          </form>
        </>
      }
      footer={total > 0 ? (
        <p className="px-1 text-right text-xs font-semibold text-[var(--ink-muted)]">Raised this month: {thisMonthCount}</p>
      ) : null}
    >
      <DataTable
        rows={orders}
        getRowKey={(po) => po.id}
        pagination={{ page: pageView.page, pageSize: PAGE_SIZE, total, hrefForPage: poHref,
            hrefForSize: poHrefSize, unit: "purchase orders" }}
        empty={
          q || statusFilter !== "all" ? (
            <div className="space-y-3">
              <p>No purchase orders match these filters.</p>
              <Link href="/inventory/purchase-orders" className="inline-flex rounded-md border border-[var(--accent)]/35 bg-[var(--accent)]/10 px-2.5 py-1.5 font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/15">
                Clear filters
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              <p>No purchase orders yet.</p>
              <Link href="/inventory/purchase-orders/new" className="inline-flex rounded-md border border-[var(--accent)]/35 bg-[var(--accent)]/10 px-2.5 py-1.5 font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/15">
                Create PO
              </Link>
            </div>
          )
        }
        columns={[
          {
            key: "po",
            header: "PO",
            cell: (po) => (
              <Link href={`/inventory/purchase-orders/${po.id}`} className="mono font-bold text-[var(--ink)] hover:text-[var(--accent)]">{poNumber(po)}</Link>
            ),
          },
          {
            key: "supplier",
            header: "Supplier",
            className: "font-medium text-[var(--ink)]",
            cell: (po) => po.supplier.name,
          },
          {
            key: "status",
            header: "Status",
            cell: (po) => {
              const isOverdue = ["ORDERED", "PARTIAL"].includes(po.status) && po.expectedAt && po.expectedAt < now;
              return (
                <span className="inline-flex items-center gap-1">
                  <StatusBadge tone={toneFor(STATUS_TONES, po.status)}>{po.status}</StatusBadge>
                  {isOverdue ? <StatusBadge tone="danger">Late</StatusBadge> : null}
                </span>
              );
            },
          },
          {
            key: "lines",
            header: "Lines",
            align: "right",
            className: "tabular-nums text-[var(--ink-muted)]",
            cell: (po) => po.items.length,
          },
          {
            key: "received",
            header: "Received",
            align: "right",
            className: "tabular-nums text-[var(--ink-muted)]",
            cell: (po) => {
              const orderedQty = po.items.reduce((sum, item) => sum + item.qtyOrdered, 0);
              const receivedQty = po.items.reduce((sum, item) => sum + item.qtyReceived, 0);
              return `${receivedQty}/${orderedQty}`;
            },
          },
          {
            key: "value",
            header: "Value",
            align: "right",
            className: "font-semibold tabular-nums text-[var(--ink)]",
            cell: (po) => formatMoney(po.items.reduce((sum, item) => sum + item.qtyOrdered * item.unitCost, 0), po.currency),
          },
          {
            key: "ordered",
            header: "Ordered",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (po) => fmtDate(po.orderedAt),
          },
          {
            key: "expected",
            header: "Expected",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (po) => fmtDate(po.expectedAt),
          },
        ]}
        renderMobileCard={(po) => {
          const orderedQty = po.items.reduce((sum, item) => sum + item.qtyOrdered, 0);
          const receivedQty = po.items.reduce((sum, item) => sum + item.qtyReceived, 0);
          const isOverdue = ["ORDERED", "PARTIAL"].includes(po.status) && po.expectedAt && po.expectedAt < now;
          return (
            <div className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <Link href={`/inventory/purchase-orders/${po.id}`} className="min-w-0 active:opacity-70">
                  <p className="mono font-bold text-[var(--ink)] [overflow-wrap:anywhere]">{poNumber(po)}</p>
                  <p className="mt-0.5 text-[var(--ink-muted)] [overflow-wrap:anywhere]">{po.supplier.name} · {receivedQty}/{orderedQty} received · {formatMoney(po.items.reduce((sum, item) => sum + item.qtyOrdered * item.unitCost, 0), po.currency)}</p>
                </Link>
                <span className="flex shrink-0 items-center gap-1">
                  <StatusBadge tone={toneFor(STATUS_TONES, po.status)}>{po.status}</StatusBadge>
                  {isOverdue ? <StatusBadge tone="danger">Late</StatusBadge> : null}
                </span>
              </div>
              {/* Actions reachable on mobile (were desktop-table-only). */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[0.75rem]">{renderPoActions(po)}</div>
            </div>
          );
        }}
        actions={renderPoActions}
      />
    </ListPageLayout>
  );
}

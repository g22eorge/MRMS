// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import { Button } from "@/components/ui/Button";
import { NewProductModal } from "@/components/inventory/NewProductModal";
import { StatCards } from "@/components/ui/StatCards";
import { HubTabs } from "@/components/shared/HubTabs";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Prisma } from "@prisma/client";

import { DataTable, TablePagination, type DataTableColumn } from "@/components/ui/DataTable";
import { PAGE_SIZE, parsePage, parsePageSize, paginationView, pageHrefBuilder, sizeHrefBuilder } from "@/lib/pagination";
import { formatMoney } from "@/lib/currency";
import { partShortView } from "@/lib/part-display";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { requireModule, OrgModule } from "@/lib/module-access";
import { can } from "@/lib/permissions";
import { createPartAction } from "./actions";

type StockStatusFilter = "active" | "inactive" | "all";

type InventoryRow = {
  id: string;
  sku: string;
  name: string;
  manufacturer: string | null;
  shortDescription: string | null;
  description: string | null;
  qtyOnHand: number;
  qtyReserved: number;
  reorderLevel: number;
  unitCost: number | null;
  isActive: boolean;
};

export default async function InventoryPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule(OrgModule.INVENTORY);
  const { user, orgId } = await requireOrgSession();
  if (!["ADMIN", "MANAGER", "TECH_MANAGER", "OPS", "TECHNICIAN_INTERNAL"].includes(user.role)) {
    redirect("/dashboard");
  }

  const params = (((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>);
  const created = String(params.created ?? "") === "1";
  const error = typeof params.error === "string" ? params.error : "";
  const stockFilter = (params.stock ?? "all") as "all" | "low" | "out";
  const requestedStatus = String(params.status ?? "active");
  const statusFilter: StockStatusFilter = requestedStatus === "inactive" || requestedStatus === "all" ? requestedStatus : "active";
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);

  const canManage = can.manageInventory(user);
  // Costs and stock value are buying information. Technicians who only look
  // stock up see quantities; the procurement tabs redirect them anyway.
  const canSeeCost = canManage || can.viewFinancials(user);
  const tabs = canManage ? INVENTORY_TABS : INVENTORY_TABS.filter((t) => t.href === "/inventory");

  // The stock filter (low = qtyOnHand <= reorderLevel) is a column-to-column
  // comparison Prisma's `where` can't express, and the KPI row previously loaded
  // the WHOLE catalog to reduce in JS. Run the list as parameterised SQL so we
  // paginate in the DB and return aggregates, not every row.
  const baseConds: Prisma.Sql[] = [Prisma.sql`"orgId" = ${orgId}`];
  if (statusFilter !== "all") baseConds.push(Prisma.sql`"isActive" = ${statusFilter === "active"}`);
  if (q) {
    const like = `%${q}%`;
    baseConds.push(Prisma.sql`("name" ILIKE ${like} OR "sku" ILIKE ${like} OR "manufacturer" ILIKE ${like})`);
  }
  const stockConds: Prisma.Sql[] = [...baseConds];
  if (statusFilter === "active" && stockFilter === "low") stockConds.push(Prisma.sql`("qtyOnHand" <= "reorderLevel" AND "reorderLevel" > 0)`);
  if (statusFilter === "active" && stockFilter === "out") stockConds.push(Prisma.sql`"qtyOnHand" = 0`);
  const rowWhere = Prisma.sql`WHERE ${Prisma.join(stockConds, " AND ")}`;

  const coerceRow = (r: Record<string, unknown>): InventoryRow => ({
    id: String(r.id),
    sku: String(r.sku),
    name: String(r.name),
    manufacturer: r.manufacturer == null ? null : String(r.manufacturer),
    shortDescription: r.shortDescription == null ? null : String(r.shortDescription),
    description: r.description == null ? null : String(r.description),
    qtyOnHand: Number(r.qtyOnHand),
    qtyReserved: Number(r.qtyReserved),
    reorderLevel: Number(r.reorderLevel),
    unitCost: r.unitCost == null ? null : Number(r.unitCost),
    isActive: Boolean(r.isActive),
  });

  const [kpiRows, filteredCountRows, partStatusCounts, locationCount] = await Promise.all([
    prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT
        SUM(CASE WHEN "qtyOnHand" <= "reorderLevel" AND "reorderLevel" > 0 THEN 1 ELSE 0 END) AS "lowStock",
        SUM(CASE WHEN "qtyOnHand" = 0 THEN 1 ELSE 0 END) AS "outOfStock",
        COALESCE(SUM(COALESCE("unitCost", 0) * "qtyOnHand"), 0) AS "totalValue",
        COALESCE(SUM("qtyReserved"), 0) AS "totalReserved",
        COALESCE(SUM("qtyOnHand"), 0) AS "totalOnHand",
        COALESCE(SUM(CASE WHEN "qtyOnHand" - "qtyReserved" > 0 THEN "qtyOnHand" - "qtyReserved" ELSE 0 END), 0) AS "totalAvailable",
        SUM(CASE WHEN "qtyOnHand" > 0 AND ("unitCost" IS NULL OR "unitCost" <= 0) THEN 1 ELSE 0 END) AS "noCostItems",
        SUM(CASE WHEN "reorderLevel" <= 0 THEN 1 ELSE 0 END) AS "noReorderItems",
        SUM(CASE WHEN "qtyReserved" > "qtyOnHand" THEN 1 ELSE 0 END) AS "overReserved",
        COALESCE(SUM(CASE WHEN "qtyOnHand" <= "reorderLevel" AND "reorderLevel" > 0 THEN ("reorderLevel" - "qtyOnHand") * COALESCE("unitCost", 0) ELSE 0 END), 0) AS "workingCapitalAtRisk"
      FROM "Part" WHERE "orgId" = ${orgId} AND "isActive" = TRUE
    `,
    prisma.$queryRaw<Array<{ c: number | bigint }>>`SELECT COUNT(*) AS c FROM "Part" ${rowWhere}`,
    prisma.part
      .groupBy({ by: ["isActive"], where: { orgId }, _count: { _all: true } })
      .catch(() => [] as Array<{ isActive: boolean; _count: { _all: number } }>),
    prisma.stockLocation.count({ where: { orgId, isActive: true } }).catch(() => 0),
  ]);

  const kpi = kpiRows[0] ?? {};
  const num = (v: unknown) => Number(v ?? 0) || 0;
  const lowStockCount = num(kpi.lowStock);
  const outOfStockCount = num(kpi.outOfStock);
  const totalValue = num(kpi.totalValue);
  const totalReserved = num(kpi.totalReserved);
  const totalOnHand = num(kpi.totalOnHand);
  const totalAvailable = num(kpi.totalAvailable);
  const stockAccuracyRisk = num(kpi.noCostItems) + num(kpi.noReorderItems) + num(kpi.overReserved);
  const workingCapitalAtRisk = num(kpi.workingCapitalAtRisk);

  const activePartCount = partStatusCounts.find((r) => r.isActive)?._count._all ?? 0;
  const inactivePartCount = partStatusCounts.find((r) => !r.isActive)?._count._all ?? 0;
  const totalPartCount = activePartCount + inactivePartCount;

  const filteredTotal = Number(filteredCountRows[0]?.c ?? 0);
  const pageView = paginationView(page, filteredTotal, pageSize);
  const pageRowsRaw = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT id, sku, name, manufacturer, "shortDescription", description, "qtyOnHand", "qtyReserved", "reorderLevel", "unitCost", "isActive"
    FROM "Part" ${rowWhere}
    ORDER BY "qtyOnHand" ASC, name ASC
    LIMIT ${pageView.take} OFFSET ${pageView.skip}
  `;
  const pageRows = pageRowsRaw.map(coerceRow);
  const inventoryFilters = {
    status: statusFilter,
    stock: stockFilter !== "all" ? stockFilter : "",
    q,
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const hrefForPage = pageHrefBuilder("/inventory", inventoryFilters);
  const hrefForSize = sizeHrefBuilder("/inventory", inventoryFilters);

  const categoryRows = await prisma.part.findMany({
    where: { orgId, category: { not: null } },
    distinct: ["category"],
    select: { category: true },
    orderBy: { category: "asc" },
  });
  const categories = categoryRows.map((r) => r.category).filter((c): c is string => Boolean(c));

  const hasFilters = Boolean(q) || stockFilter !== "all" || statusFilter !== "active";
  function tabHref(status: StockStatusFilter, stock: "all" | "low" | "out") {
    const p = new URLSearchParams();
    p.set("status", status);
    if (status === "active" && stock !== "all") p.set("stock", stock);
    if (q) p.set("q", q);
    return `/inventory?${p.toString()}`;
  }
  const tabClass = (active: boolean) =>
    `relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
      active
        ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
    }`;
  const tabCount = (n: number, active: boolean) =>
    n > 0 ? <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>{n}</span> : null;

  return (
    <div className="space-y-4">

      {tabs.length > 1 ? <HubTabs items={tabs} /> : null}

      <StatCards
        cards={[
          {
            key: "items",
            label: "Active items",
            value: activePartCount,
            sub: `${locationCount} active location${locationCount === 1 ? "" : "s"}`,
            muted: activePartCount === 0,
          },
          {
            key: "low",
            label: "Low stock",
            value: lowStockCount,
            sub: canSeeCost ? `${outOfStockCount} out · ${formatMoney(workingCapitalAtRisk)} reorder gap` : `${outOfStockCount} out of stock`,
            tone: "warn",
            muted: lowStockCount === 0,
            active: statusFilter === "active" && stockFilter === "low",
            href: tabHref("active", "low"),
          },
          {
            key: "reserved",
            label: "Reserved",
            value: totalReserved,
            sub: `${totalAvailable} available of ${totalOnHand}`,
            muted: totalReserved === 0,
          },
          ...(canSeeCost ? [{
            key: "value",
            label: "Stock value",
            value: formatMoney(totalValue),
            sub: `${stockAccuracyRisk} policy issue${stockAccuracyRisk === 1 ? "" : "s"}`,
            muted: totalValue === 0,
          }] : []),
        ]}
      />

      {/* Toolbar: search, export and Add Item, then stock tabs; inactive/all items under More. */}
      <div className="dc-card">
        <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
          <form method="GET" action="/inventory" className="relative w-full sm:max-w-sm">
            <input type="hidden" name="status" value={statusFilter} />
            {stockFilter !== "all" ? <input type="hidden" name="stock" value={stockFilter} /> : null}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              name="q"
              defaultValue={q}
              aria-label="Search items"
              placeholder="Search item, SKU or maker"
              className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
            />
          </form>
          {hasFilters ? (
            <Link href="/inventory" className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
          ) : null}
          {canManage ? (
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <Button href="/api/reports/export?type=inventory-stock" external variant="secondary" size="sm">Export</Button>
              <NewProductModal action={createPartAction} categories={categories} />
            </div>
          ) : null}
        </div>
        <nav aria-label="Filter items" className="mt-2 flex flex-wrap items-center gap-x-0.5 border-b border-[var(--line)] px-2">
          <Link href={tabHref("active", "all")} className={tabClass(statusFilter === "active" && stockFilter === "all")}>
            All stock {tabCount(activePartCount, statusFilter === "active" && stockFilter === "all")}
          </Link>
          <Link href={tabHref("active", "low")} className={tabClass(statusFilter === "active" && stockFilter === "low")}>
            Low {lowStockCount > 0 ? <span className="rounded-full bg-amber-500/10 px-1.5 text-[0.6875rem] tabular-nums text-amber-600 dark:text-amber-400">{lowStockCount}</span> : null}
          </Link>
          <Link href={tabHref("active", "out")} className={tabClass(statusFilter === "active" && stockFilter === "out")}>
            Out of stock {outOfStockCount > 0 ? <span className="rounded-full bg-red-600 px-1.5 text-[0.6875rem] tabular-nums text-white">{outOfStockCount}</span> : null}
          </Link>
          <details className="group relative">
            <summary className={`${tabClass(statusFilter !== "active")} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
              {statusFilter === "inactive" ? "Inactive" : statusFilter === "all" ? "All items" : "More"}
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="transition group-open:rotate-180"><path d="M5 7 1.5 3h7z" fill="currentColor" /></svg>
            </summary>
            <div className="absolute left-0 top-full z-20 mt-1 min-w-[11rem] rounded-xl border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg">
              {([
                { label: "Inactive items", value: "inactive", count: inactivePartCount },
                { label: "All items", value: "all", count: totalPartCount },
              ] as const).map((o) => (
                <Link key={o.value} href={tabHref(o.value, "all")} className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-[0.8125rem] hover:bg-[var(--panel-strong)] ${statusFilter === o.value ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                  {o.label}
                  <span className="tabular-nums">{o.count}</span>
                </Link>
              ))}
            </div>
          </details>
        </nav>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-1.5 text-[0.8125rem] text-red-600 dark:text-red-400">{error}</p>
      ) : null}
      {created ? (
        <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-1.5 text-[0.8125rem] text-emerald-700 dark:text-emerald-400">Item added.</p>
      ) : null}


      {/* Items table */}
      <div className="dc-card overflow-hidden xl:overflow-clip">

        <DataTable stickyHeader
          frameless
          rows={pageRows}
          getRowKey={(part) => part.id}
          rowClassName={(part) =>
            part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel ? "bg-amber-500/5" : undefined
          }
          empty={
            q
              ? <>No items match &ldquo;{q}&rdquo;. <Link href={`/inventory?status=${statusFilter}`} className="text-[var(--accent)] hover:underline">Clear search</Link></>
              : statusFilter === "inactive" ? "No inactive items."
              : stockFilter === "low" ? "No items at or below reorder level."
              : stockFilter === "out" ? "No items out of stock."
              : "No inventory items yet."
          }
          // Phone: one two-line row per item. The automatic card stacked all
          // nine columns as "LABEL: value" lines, so a screen held two items.
          renderMobileCard={(part) => {
            const isOut = part.qtyOnHand === 0;
            const isLow = part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel;
            const available = part.qtyOnHand - part.qtyReserved;
            const stockText = !part.isActive ? "Inactive" : isOut ? "Out of stock" : isLow ? "Low stock" : `${available} available`;
            return (
              <Link href={`/inventory/${linkRef(part.sku, part.id)}`} className="block px-4 py-3 active:bg-[var(--panel-strong)]/60">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="line-clamp-2 min-w-0 text-[0.9375rem] font-semibold leading-snug text-[var(--ink)]">{part.name}</p>
                  <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{part.qtyOnHand} <span className="text-[0.75rem] font-normal text-[var(--ink-muted)]">on hand</span></p>
                </div>
                <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem]">
                  <p className="min-w-0 text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                    {[part.manufacturer, canSeeCost && part.unitCost != null ? formatMoney(part.unitCost) : null].filter(Boolean).join(" · ") || "—"}
                  </p>
                  <p className={`shrink-0 font-semibold ${!part.isActive ? "text-[var(--ink-muted)]" : isOut ? "text-red-500" : isLow ? "text-amber-600 dark:text-amber-400" : "text-[var(--ink-muted)]"}`}>{stockText}</p>
                </div>
              </Link>
            );
          }}
          columns={[
            {
              key: "item",
              header: "Item",
              cell: (part) => {
                const isLow = part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel;
                const isOut = part.qtyOnHand === 0;
                const short = partShortView(part);
                return (
                  // Capped so a long spec sheet in the description cannot push the
                  // stock columns out of view.
                  <Link href={`/inventory/${linkRef(part.sku, part.id)}`} className="group flex max-w-[16rem] flex-col gap-0.5 xl:max-w-[20rem] 2xl:max-w-[26rem]">
                    <span className="truncate font-semibold text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors" title={part.name}>{part.name}</span>
                    {short ? (
                      <span className="truncate text-[0.6875rem] text-[var(--ink-muted)]">{short}</span>
                    ) : null}
                    <span className="text-[0.6875rem] text-[var(--ink-muted)] md:hidden">{part.manufacturer ?? ""}</span>
                    {!part.isActive && <span className="text-[0.6875rem] font-semibold text-amber-600">Inactive</span>}
                    {isOut && part.isActive && <span className="text-[0.6875rem] font-semibold text-red-600">Out of stock</span>}
                    {isLow && !isOut && <span className="text-[0.6875rem] font-semibold text-amber-600">Low stock</span>}
                  </Link>
                );
              },
            },
            {
              key: "maker",
              header: "Maker",
              className: "hidden text-[0.75rem] text-[var(--ink-muted)] md:table-cell",
              headerClassName: "hidden md:table-cell",
              cell: (part) => part.manufacturer ?? "—",
            },
            ...(canSeeCost ? [{
              key: "unitCost",
              header: "Unit Cost",
              align: "right",
              className: "hidden whitespace-nowrap tabular-nums text-[0.75rem] text-[var(--ink-muted)] lg:table-cell",
              headerClassName: "hidden lg:table-cell",
              cell: (part) => (part.unitCost != null ? formatMoney(part.unitCost) : "—"),
            }] as DataTableColumn<InventoryRow>[] : []),
            {
              key: "onHand",
              header: "On Hand",
              align: "right",
              className: "font-semibold tabular-nums whitespace-nowrap",
              cell: (part) => {
                const isLow = part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel;
                const isOut = part.qtyOnHand === 0;
                return (
                  <span className={isOut ? "text-red-500" : isLow ? "text-amber-600" : "text-[var(--ink)]"}>
                    {part.qtyOnHand}
                  </span>
                );
              },
            },
            {
              key: "reserved",
              header: "Reserved",
              align: "right",
              className: "hidden whitespace-nowrap tabular-nums text-[0.75rem] text-[var(--ink-muted)] sm:table-cell",
              headerClassName: "hidden sm:table-cell",
              cell: (part) => part.qtyReserved,
            },
            {
              key: "available",
              header: "Available",
              align: "right",
              className: "font-semibold tabular-nums whitespace-nowrap",
              cell: (part) => {
                const available = part.qtyOnHand - part.qtyReserved;
                return <span className={available <= 0 ? "text-red-500" : "text-[var(--ink)]"}>{available}</span>;
              },
            },
            ...(canSeeCost ? [{
              key: "value",
              header: "Value",
              align: "right",
              className: "hidden whitespace-nowrap tabular-nums text-[0.75rem] text-[var(--ink)] xl:table-cell",
              headerClassName: "hidden xl:table-cell",
              cell: (part) => formatMoney((part.unitCost ?? 0) * part.qtyOnHand),
            }] as DataTableColumn<InventoryRow>[] : []),
            {
              key: "reorder",
              header: "Reorder",
              align: "right",
              className: "hidden whitespace-nowrap tabular-nums text-[0.75rem] text-[var(--ink-muted)] sm:table-cell",
              headerClassName: "hidden sm:table-cell",
              cell: (part) => part.reorderLevel || "—",
            },
          ]}
        />
      </div>

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="items"
        hrefForPage={hrefForPage}
        pageSize={pageSize}
        hrefForSize={hrefForSize}
      />
    </div>
  );
}

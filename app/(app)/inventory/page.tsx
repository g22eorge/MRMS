// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import { Button } from "@/components/ui/Button";
import { NewProductModal } from "@/components/inventory/NewProductModal";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { HubTabs } from "@/components/shared/HubTabs";
import { INVENTORY_TABS, inventoryTabs } from "@/lib/inventory/routes";
import Link from "next/link";
import { redirect } from "next/navigation";
import { pageAdmits } from "@/lib/nav/page-guards";

import { Prisma } from "@prisma/client";

import { DataTable, TablePagination, type DataTableColumn } from "@/components/ui/DataTable";
import { PAGE_SIZE, parsePage, parsePageSize, paginationView, pageHrefBuilder, sizeHrefBuilder } from "@/lib/pagination";
import { formatMoney } from "@/lib/currency";
import { partShortView } from "@/lib/part-display";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { requireModule, OrgModule } from "@/lib/module-access";
import { can } from "@/lib/permissions";
import { createPartAction, deletePartsAction, setPartsActiveAction, togglePartActiveAction } from "./actions";
import { RowActionsMenu, MenuActionLink, MenuActionButton } from "@/components/shared/RowActionsMenu";
import { BulkSelectionProvider } from "@/app/(app)/documents/quotations/BulkSelectionProvider";
import { InventoryBulkBar, RowTick } from "./InventoryBulk";
import { STALE_DAYS, staleCutoff, staleSql } from "@/lib/inventory/retire";

type StockStatusFilter = "active" | "inactive" | "all";
type StockFilter = "all" | "low" | "out" | "stale";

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
  const { user, orgId, org } = await requireOrgSession();
  // The business's own currency, not a fixed one.
  const homeCurrency = org.baseCurrency;
  if (!pageAdmits("/inventory", user)) {
    redirect("/dashboard");
  }

  const params = (((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>);
  const created = String(params.created ?? "") === "1";
  const error = typeof params.error === "string" ? params.error : "";
  const requestedStock = String(params.stock ?? "all");
  const stockFilter: StockFilter = requestedStock === "low" || requestedStock === "out" || requestedStock === "stale" ? requestedStock : "all";
  const requestedStatus = String(params.status ?? "active");
  const statusFilter: StockStatusFilter = requestedStatus === "inactive" || requestedStatus === "all" ? requestedStatus : "active";
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);

  const canManage = can.manageInventory(user);
  // Administrators also switch many items off or on at once, and delete never-used ones.
  const canRetire = can.retireInventory(user);
  const cutoff = staleCutoff();
  // Costs and stock value are buying information. Technicians who only look
  // stock up see quantities; the procurement tabs redirect them anyway.
  const canSeeCost = can.viewCosts(user) && (canManage || can.viewFinancials(user));
  const tabs = canManage ? inventoryTabs(user) : INVENTORY_TABS.filter((t) => t.href === "/inventory");

  // The stock filter (low = qtyOnHand <= reorderLevel) is a column-to-column
  // comparison Prisma's `where` can't express, and the KPI row previously loaded
  // the WHOLE catalog to reduce in JS. Run the list as parameterised SQL so we
  // paginate in the DB and return aggregates, not every row.
  const baseConds: Prisma.Sql[] = [Prisma.sql`"orgId" = ${orgId}`];
  if (statusFilter !== "all") baseConds.push(Prisma.sql`"isActive" = ${statusFilter === "active"}`);
  if (q) {
    const like = `%${q}%`;
    baseConds.push(Prisma.sql`("name" ILIKE ${like} OR "sku" ILIKE ${like} OR "manufacturer" ILIKE ${like} OR "barcode" ILIKE ${like} OR "packBarcode" ILIKE ${like}
      OR EXISTS (SELECT 1 FROM "ItemSerial" s WHERE s."partId" = "Part".id AND s."orgId" = ${orgId} AND s."serial" ILIKE ${like}))`);
  }
  const stockConds: Prisma.Sql[] = [...baseConds];
  if (statusFilter === "active" && stockFilter === "low") stockConds.push(Prisma.sql`("qtyOnHand" <= "reorderLevel" AND "reorderLevel" > 0)`);
  if (statusFilter === "active" && stockFilter === "out") stockConds.push(Prisma.sql`"qtyOnHand" = 0`);
  if (statusFilter === "active" && stockFilter === "stale") stockConds.push(staleSql(cutoff));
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

  const [kpiRows, filteredCountRows, partStatusCounts, staleCountRows] = await Promise.all([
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
    prisma.$queryRaw<Array<{ c: number | bigint }>>`SELECT COUNT(*) AS c FROM "Part" WHERE "orgId" = ${orgId} AND ${staleSql(cutoff)}`,
  ]);
  const staleCount = Number(staleCountRows[0]?.c ?? 0);

  const kpi = kpiRows[0] ?? {};
  const num = (v: unknown) => Number(v ?? 0) || 0;
  const lowStockCount = num(kpi.lowStock);
  const outOfStockCount = num(kpi.outOfStock);
  const totalValue = num(kpi.totalValue);
  const noCostItems = num(kpi.noCostItems);

  const activePartCount = partStatusCounts.find((r) => r.isActive)?._count._all ?? 0;
  const inactivePartCount = partStatusCounts.find((r) => !r.isActive)?._count._all ?? 0;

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

  function tabHref(status: StockStatusFilter, stock: StockFilter) {
    const p = new URLSearchParams();
    p.set("status", status);
    if (status === "active" && stock !== "all") p.set("stock", stock);
    if (q) p.set("q", q);
    return `/inventory?${p.toString()}`;
  }
  // What a storekeeper does to one item from the list: look at it, correct
  // its count, order more, or switch it off. The table and the phone row share it.
  // Order more comes first once the item is out or running low: that is the next step.
  const renderPartActions = (part: InventoryRow) => {
    const orderFirst = part.isActive && (part.qtyOnHand <= 0 || (part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel));
    const orderMore = part.isActive ? (
      <MenuActionLink href={`/inventory/purchase-requests/new?item=${part.id}`} icon="delivery" tone="accent">Order more</MenuActionLink>
    ) : null;
    return (
            <RowActionsMenu label={`Actions for ${part.name}`} size="compact">
              <div className="py-1 text-left">
                {orderFirst ? orderMore : null}
                <MenuActionLink href={`/inventory/${linkRef(part.sku, part.id)}`} icon="open">Open item</MenuActionLink>
                <MenuActionLink href={`/inventory/${linkRef(part.sku, part.id)}?adjust=1`} icon="edit">Adjust stock</MenuActionLink>
                {orderFirst ? null : orderMore}
              </div>
              {/* No longer stocked: off the pickers, history kept. The list stays where it was. */}
              <form action={togglePartActiveAction} className="border-t border-[var(--line)] py-1">
                <input type="hidden" name="partId" value={part.id} />
                <input type="hidden" name="next" value={part.isActive ? "0" : "1"} />
                <input type="hidden" name="back" value={hrefForPage(pageView.page)} />
                <MenuActionButton icon={part.isActive ? "close" : "save"}>{part.isActive ? "Switch off" : "Switch back on"}</MenuActionButton>
              </form>
            </RowActionsMenu>
    );
  };

  return (
    <div className="space-y-4">

      {tabs.length > 1 ? <HubTabs items={tabs} /> : null}

      <StatCards
        cards={[
          { key: "items", label: "Items", value: activePartCount, muted: activePartCount === 0 },
          {
            key: "low",
            label: "Running low",
            value: lowStockCount,
            tone: "warn",
            muted: lowStockCount === 0,
            active: statusFilter === "active" && stockFilter === "low",
            href: tabHref("active", "low"),
          },
          {
            key: "out",
            label: "Out of stock",
            value: outOfStockCount,
            tone: "warn",
            muted: outOfStockCount === 0,
            active: statusFilter === "active" && stockFilter === "out",
            href: tabHref("active", "out"),
          },
          ...(canSeeCost ? [{
            key: "value",
            label: "Stock value",
            value: formatMoney(totalValue, homeCurrency),
            ...(noCostItems > 0 ? { sub: `${noCostItems} ${noCostItems === 1 ? "item has" : "items have"} no cost yet` } : {}),
            muted: totalValue === 0,
          }] : []),
        ]}
      />

      <DocListToolbar
        action="/inventory"
        q={q}
        hidden={{ status: statusFilter, stock: stockFilter !== "all" ? stockFilter : "" }}
        clearHref={tabHref(statusFilter, stockFilter).replace(/[?&]q=[^&]*/, "")}
        label="Search items"
        placeholder="Search by name, code, barcode or serial number"
        phonePlaceholder="Search items"
        navLabel="Filter items"
        tabs={[
          { key: "all", label: "All", href: tabHref("active", "all"), active: statusFilter === "active" && stockFilter === "all", count: activePartCount },
          { key: "low", label: "Running low", href: tabHref("active", "low"), active: statusFilter === "active" && stockFilter === "low", count: lowStockCount },
          { key: "out", label: "Out of stock", href: tabHref("active", "out"), active: statusFilter === "active" && stockFilter === "out", count: outOfStockCount, danger: true },
          { key: "stale", label: "Not stocked lately", href: tabHref("active", "stale"), active: statusFilter === "active" && stockFilter === "stale", count: staleCount },
          { key: "inactive", label: "Switched off", href: tabHref("inactive", "all"), active: statusFilter === "inactive", count: inactivePartCount },
        ]}
        extra={canManage ? (
          <>
            {canSeeCost && can.exportData(user) ? <a href="/api/lists/export?type=stock-movements" className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]" title="Download this month's stock movements as a spreadsheet file">Export movements</a> : null}
            {canSeeCost && can.exportData(user) ? <Button href="/api/reports/export?type=inventory-stock" external variant="secondary" size="sm">Export</Button> : null}
          </>
        ) : null}
        primary={canManage ? <NewProductModal action={createPartAction} categories={categories} currency={homeCurrency} /> : null}
        phonePrimary={canManage ? <NewProductModal action={createPartAction} categories={categories} currency={homeCurrency} /> : null}
      />

      {error ? (
        <p role="alert" className="rounded-lg bg-red-500/10 px-3 py-1.5 text-[0.8125rem] text-red-600 dark:text-red-400">{error}</p>
      ) : null}
      {created ? (
        <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-1.5 text-[0.8125rem] text-emerald-700 dark:text-emerald-400">Item added.</p>
      ) : null}


      {statusFilter === "active" && stockFilter === "stale" ? (
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          None on hand and no movement in the last {STALE_DAYS} days.
          {canRetire ? "  Switch off the ones you no longer stock." : ""}
        </p>
      ) : null}

      {/* Items table */}
      <BulkSelectionProvider pageIds={canRetire ? pageRows.map((p) => p.id) : []}>
      <div>
        {canRetire ? (
          <InventoryBulkBar
            showing={statusFilter === "inactive" ? "off" : "on"}
            offerWholePage={statusFilter === "inactive" || stockFilter === "stale"}
            setActive={setPartsActiveAction}
            deleteParts={deletePartsAction}
          />
        ) : null}

        <DataTable stickyHeader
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
              : stockFilter === "stale" ? `Nothing here: every item has stock or moved in the last ${STALE_DAYS} days.`
              : "No inventory items yet."
          }
          // Phone: one two-line row per item. The automatic card stacked all
          // nine columns as "LABEL: value" lines, so a screen held two items.
          renderMobileCard={(part) => {
            const isOut = part.qtyOnHand === 0;
            const isLow = part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel;
            const available = part.qtyOnHand - part.qtyReserved;
            const stockText = !part.isActive ? "Switched off" : isOut ? "Out of stock" : isLow ? "Running low" : available < part.qtyOnHand ? `${part.qtyReserved} kept for jobs` : "";
            return (
              <div className="relative flex items-start">
              {canRetire && statusFilter !== "all" ? <div className="py-3.5 pl-3"><RowTick id={part.id} name={part.name} /></div> : null}
              <Link href={`/inventory/${linkRef(part.sku, part.id)}`} className={`block min-w-0 flex-1 px-4 py-3 active:bg-[var(--panel-strong)]/60 ${canManage ? "pr-14" : ""}`}>
                <div className="flex items-baseline justify-between gap-3">
                  <p className="line-clamp-2 min-w-0 text-[0.9375rem] font-semibold leading-snug text-[var(--ink)]">{part.name}</p>
                  <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{part.qtyOnHand} <span className="text-[0.75rem] font-normal text-[var(--ink-muted)]">in stock</span></p>
                </div>
                <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem]">
                  <p className="min-w-0 text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                    {[part.manufacturer, canSeeCost && part.unitCost != null ? formatMoney(part.unitCost, homeCurrency) : null].filter(Boolean).join(" · ") || "—"}
                  </p>
                  <p className={`shrink-0 font-semibold ${!part.isActive ? "text-[var(--ink-muted)]" : isOut ? "text-red-500" : isLow ? "text-amber-600 dark:text-amber-400" : "text-[var(--ink-muted)]"}`}>{stockText}</p>
                </div>
              </Link>
              {canManage ? <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderPartActions(part)}</div> : null}
              </div>
            );
          }}
          columns={[
            ...(canRetire && statusFilter !== "all" ? [{
              key: "tick",
              header: "",
              className: "w-8",
              cell: (part: InventoryRow) => <RowTick id={part.id} name={part.name} />,
            }] : []),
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
                    {isLow && !isOut && <span className="text-[0.6875rem] font-semibold text-amber-600 dark:text-amber-400">Low, order at {part.reorderLevel}</span>}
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
            {
              key: "onHand",
              header: "In stock",
              align: "right",
              className: "whitespace-nowrap tabular-nums",
              cell: (part) => {
                const isLow = part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel;
                const isOut = part.qtyOnHand === 0;
                return (
                  <>
                    <span className={`text-[0.9375rem] font-semibold ${isOut ? "text-[var(--dc-crit)]" : isLow ? "text-amber-600 dark:text-amber-400" : "text-[var(--ink)]"}`}>
                      {part.qtyOnHand}
                    </span>
                    {/* Said only when it matters: most items have nothing held back. */}
                    {part.qtyReserved > 0 ? (
                      <span className="block text-[0.6875rem] text-[var(--ink-muted)]">{part.qtyReserved} kept for jobs</span>
                    ) : null}
                  </>
                );
              },
            },
            ...(canSeeCost ? [{
              key: "unitCost",
              header: "Cost each",
              align: "right",
              className: "hidden whitespace-nowrap tabular-nums text-[var(--ink-muted)] lg:table-cell",
              headerClassName: "hidden lg:table-cell",
              cell: (part) => (part.unitCost != null ? formatMoney(part.unitCost, homeCurrency) : "—"),
            }, {
              key: "value",
              header: "Worth",
              align: "right",
              className: "hidden whitespace-nowrap tabular-nums text-[var(--ink)] xl:table-cell",
              headerClassName: "hidden xl:table-cell",
              cell: (part) => (part.qtyOnHand > 0 && part.unitCost ? formatMoney(part.unitCost * part.qtyOnHand, homeCurrency) : "—"),
            }] as DataTableColumn<InventoryRow>[] : []),
          ]}
          // What a storekeeper does to one item from the list: look at it,
          // correct its count, or ask for more of it.
          actions={canManage ? renderPartActions : undefined}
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
      </BulkSelectionProvider>
    </div>
  );
}

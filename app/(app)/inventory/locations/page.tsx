import { redirect } from "next/navigation";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchLimit, branchWhere } from "@/lib/branches/scope";
import { requireModule, OrgModule } from "@/lib/module-access";
import { can } from "@/lib/permissions";
import { RowActionsMenu, MenuActionLink, MenuActionButton } from "@/components/shared/RowActionsMenu";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { HubTabs } from "@/components/shared/HubTabs";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";
import { icontains } from "@/lib/db/search";
import { createStockLocationAction, setDefaultStockLocationAction, toggleStockLocationAction, updateStockLocationAction } from "./actions";
import { EditDialog } from "@/components/ui/EditDialog";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { NewLocationModal } from "./NewLocationModal";
export const dynamic = "force-dynamic";

export default async function StockLocationsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule(OrgModule.INVENTORY);
  const { user, orgId } = await requireOrgSession();
  if (!can.manageInventory(user)) redirect("/inventory");

  const params = (((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>);
  const created = String(params.created ?? "") === "1";
  const saved = String(params.saved ?? "") === "1";
  const error = typeof params.error === "string" ? params.error : "";
  const editId = typeof params.edit === "string" ? params.edit.trim() : "";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const q = String(params.q ?? "").trim();
  const statusFilter = String(params.status ?? "all").trim().toLowerCase();
  const sort = params.sort === "newest" ? "newest" : "name";

  // A staff member with a branch sees that branch's locations only (ADR-012).
  const branch = branchWhere(user);
  const where = {
    orgId,
    ...branch,
    ...(statusFilter === "active" ? { isActive: true } : statusFilter === "inactive" ? { isActive: false } : {}),
    ...(q
      ? {
          OR: [
            { name: icontains(q) },
            { code: icontains(q) },
          ],
        }
      : {}),
  };

  const [locations, locationsTotal, branches, stockRows] = await Promise.all([
    prisma.stockLocation.findMany({
      where,
      orderBy: sort === "newest" ? { createdAt: "desc" as const } : [{ isActive: "desc" as const }, { name: "asc" as const }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }).catch(() => []),
    prisma.stockLocation.count({ where }).catch(() => 0),
    prisma.branch.findMany({
      // Someone limited to a branch is offered only their own (ADR-012).
      where: { orgId, isActive: true, ...(branchLimit(user) ? { id: branchLimit(user)! } : {}) },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }).catch(() => []),
    prisma.partLocationStock.groupBy({
      by: ["locationId"],
      where: { orgId },
      _sum: { qtyOnHand: true, qtyReserved: true },
      _count: { partId: true },
    }).catch(() => []),
  ]);
  const activeLocations = await prisma.stockLocation.count({ where: { orgId, ...branch, isActive: true } }).catch(() => 0);
  // The figure on the "All" tab and the first card.
  const allLocations = await prisma.stockLocation.count({ where: { orgId, ...branch } }).catch(() => 0);

  const stats = new Map(stockRows.map((row) => [row.locationId, row]));
  const totalOnHand = stockRows.reduce((sum, row) => sum + (row._sum.qtyOnHand ?? 0), 0);
  const branchName = new Map(branches.map((branch) => [branch.id, branch.name]));

  // Edit-dialog target: loaded only when ?edit= is set.
  const editLocation = editId
    ? await prisma.stockLocation.findFirst({
        where: { id: editId, orgId, ...branch },
        select: { id: true, name: true, code: true, branchId: true, isActive: true },
      }).catch(() => null)
    : null;
  const pageView = paginationView(page, locationsTotal, pageSize);
  const hrefForPageFilters = { q: q || "", status: statusFilter !== "all" ? statusFilter : "", sort: sort !== "name" ? sort : "", size: pageSize !== PAGE_SIZE ? pageSize : "" };
  const hrefForPage = pageHrefBuilder("/inventory/locations", hrefForPageFilters);
  const hrefForPageSize = sizeHrefBuilder("/inventory/locations", hrefForPageFilters);

  const keep: Record<string, string> = {
    sort: sort !== "name" ? sort : "",
    size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
  };
  const tabHref = (status: string, query: string) => {
    const p = new URLSearchParams(Object.entries(keep).filter(([, v]) => v));
    if (query) p.set("q", query);
    if (status !== "all") p.set("status", status);
    const qs = p.toString();
    return qs ? `/inventory/locations?${qs}` : "/inventory/locations";
  };
  const TABS = [
    { key: "all", label: "All", count: allLocations },
    { key: "active", label: "In use", count: activeLocations },
    { key: "inactive", label: "Not in use", count: Math.max(0, allLocations - activeLocations) },
  ];
  const editHref = (location: (typeof locations)[number]) => `/inventory/locations?edit=${location.id}`;
  const branchLabel = (location: (typeof locations)[number]) =>
    location.branchId ? branchName.get(location.branchId) ?? "Linked branch" : null;

  // Text editing lives in the ?edit= dialog below, not in this menu.
  const renderLocationActions = (location: (typeof locations)[number]) => (
    <RowActionsMenu label={`Actions for ${location.name}`} size="compact">
      <div className="py-1 text-left">
        <MenuActionLink href={editHref(location)} icon="edit">Edit details</MenuActionLink>
        {location.isActive && !location.isDefault ? (
          <form action={setDefaultStockLocationAction}>
            <input type="hidden" name="id" value={location.id} />
            <MenuActionButton icon="save">Make default</MenuActionButton>
          </form>
        ) : null}
        {location.isDefault ? (
          <p className="border-t border-[var(--line)] px-4 py-2 text-left text-[0.75rem] text-[var(--ink-muted)]">Default location: sales and stock changes use it.</p>
        ) : (
          <form action={toggleStockLocationAction}>
            <input type="hidden" name="id" value={location.id} />
            <input type="hidden" name="isActive" value={location.isActive ? "0" : "1"} />
            <MenuActionButton icon={location.isActive ? "close" : "save"} tone={location.isActive ? "danger" : "default"}>
              {location.isActive ? "Stop using" : "Use again"}
            </MenuActionButton>
          </form>
        )}
      </div>
    </RowActionsMenu>
  );

  // One sort form: beside the search on a laptop, under the toolbar on a phone.
  const sortForm = (
    <form method="GET" action="/inventory/locations" className="flex items-center gap-1.5">
      {q ? <input type="hidden" name="q" value={q} /> : null}
      <input type="hidden" name="status" value={statusFilter} />
      {pageSize !== PAGE_SIZE ? <input type="hidden" name="size" value={pageSize} /> : null}
      <select name="sort" aria-label="Sort by" defaultValue={sort} className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink-muted)] outline-none focus:border-[var(--accent)]/50">
        <option value="name">Name A to Z</option>
        <option value="newest">Newest first</option>
      </select>
      <button type="submit" className="btn-premium-secondary h-9 rounded-[10px] px-3 text-[0.8125rem] font-medium">Apply</button>
    </form>
  );

  const field = "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]/50";

  return (
    <ListPageLayout
      topBar={<HubTabs items={INVENTORY_TABS} />}
      filters={
        <>
          {created ? <div role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">Location added.</div> : null}
          {saved ? <div role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">Location saved.</div> : null}
          {error ? <div role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-red-700 dark:text-red-400">{error}</div> : null}

          <StatCards
            cards={[
              { label: "Locations", value: allLocations, muted: allLocations === 0 },
              { label: "In use", value: activeLocations, muted: activeLocations === 0 },
              { label: "Units held", value: totalOnHand.toLocaleString(), sub: "across all locations", muted: totalOnHand === 0 },
            ]}
          />
          <DocListToolbar
            action="/inventory/locations"
            q={q}
            hidden={{ ...keep, status: statusFilter !== "all" ? statusFilter : "" }}
            clearHref={tabHref(statusFilter, "")}
            label="Search locations"
            placeholder="Search name or code"
            phonePlaceholder="Search locations"
            tabs={TABS.map((t) => ({ ...t, href: tabHref(t.key, q), active: statusFilter === t.key }))}
            extra={sortForm}
            primary={<NewLocationModal action={createStockLocationAction} branches={branches} triggerClassName="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold" />}
            phonePrimary={<NewLocationModal action={createStockLocationAction} branches={branches} triggerClassName="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold" />}
          />
          <div className="lg:hidden">{sortForm}</div>
        </>
      }
    >
      <DataTable stickyHeader
        rows={locations}
        getRowKey={(location) => location.id}
        pagination={{ page: pageView.page, pageSize, total: locationsTotal, hrefForPage, hrefForSize: hrefForPageSize, unit: "locations" }}
        empty={
          q || statusFilter !== "all" ? (
            <>No locations match. <Link href="/inventory/locations" className="text-[var(--accent)] hover:underline">Show all locations</Link></>
          ) : (
            "No locations yet. Add one for each place you keep stock: the shop, a store room, a van."
          )
        }
        columns={[
          {
            key: "location",
            header: "Location",
            cell: (location) => (
              <>
                <Link href={editHref(location)} className="font-semibold text-[var(--ink)] hover:text-[var(--accent)]">{location.name}</Link>
                {location.isDefault ? <span className="ml-1.5 text-[0.75rem] text-[var(--ink-muted)]">(default)</span> : null}
              </>
            ),
          },
          {
            key: "code",
            header: "Short code",
            headerClassName: "hidden xl:table-cell",
            className: "mono hidden text-[var(--ink-muted)] xl:table-cell",
            cell: (location) => location.code ?? "—",
          },
          {
            key: "branch",
            header: "Branch",
            className: "text-[var(--ink-muted)]",
            cell: (location) => branchLabel(location) ?? "—",
          },
          {
            key: "items",
            header: "Different items",
            align: "right",
            className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
            cell: (location) => stats.get(location.id)?._count.partId ?? 0,
          },
          {
            key: "onHand",
            header: "Units held",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (location) => stats.get(location.id)?._sum.qtyOnHand ?? 0,
          },
          {
            key: "reserved",
            header: "Set aside",
            align: "right",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap tabular-nums text-[var(--ink-muted)] xl:table-cell",
            cell: (location) => stats.get(location.id)?._sum.qtyReserved ?? 0,
          },
          {
            key: "status",
            header: "Status",
            cell: (location) => (
              <StatusBadge tone={location.isActive ? "success" : "neutral"}>
                {location.isActive ? "In use" : "Not in use"}
              </StatusBadge>
            ),
          },
        ]}
        actions={renderLocationActions}
        renderMobileCard={(location) => (
          <div className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <Link href={editHref(location)} className="min-w-0 truncate font-bold text-[var(--ink)]">{location.name}{location.isDefault ? " (default)" : ""}</Link>
                <span className="shrink-0 tabular-nums text-[var(--ink)]">{stats.get(location.id)?._sum.qtyOnHand ?? 0} units</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-[0.75rem] text-[var(--ink-muted)]">{[location.code, branchLabel(location) ?? "No branch"].filter(Boolean).join(", ")}</p>
                <StatusBadge tone={location.isActive ? "success" : "neutral"}>{location.isActive ? "In use" : "Not in use"}</StatusBadge>
              </div>
            </div>
            <div className="shrink-0">{renderLocationActions(location)}</div>
          </div>
        )}
      />

      {editLocation ? (
        <EditDialog title={`Edit ${editLocation.name}`} closeHref="/inventory/locations">
          <form action={updateStockLocationAction} className="space-y-3">
            <input type="hidden" name="id" value={editLocation.id} />
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Name<span className="text-red-600 dark:text-red-400" aria-hidden="true"> *</span>
              <input name="name" defaultValue={editLocation.name} required className={field} />
            </label>
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Short code
              <input name="code" defaultValue={editLocation.code ?? ""} className={field} />
            </label>
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Branch
              <select name="branchId" defaultValue={editLocation.branchId ?? ""} className={field}>
                <option value="">No branch</option>
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
              <input type="checkbox" name="isActive" value="1" defaultChecked={editLocation.isActive} className="h-4 w-4 rounded border-[var(--line)] accent-[var(--accent)]" /> In use
            </label>
            <SubmitButton bare className="btn-premium w-full rounded-lg px-3 py-2 text-sm font-bold">Save location</SubmitButton>
          </form>
        </EditDialog>
      ) : null}
    </ListPageLayout>
  );
}

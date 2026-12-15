import { realSuppliers } from "@/lib/inventory/purchase-details";
import { shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";
import { orgDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getCurrentUserRole } from "@/lib/session";
import { branchWhere } from "@/lib/branches/scope";
import { DataTable } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { HubTabs } from "@/components/shared/HubTabs";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RowActionsMenu, MenuActionLink, MenuSection } from "@/components/shared/RowActionsMenu";
import { PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";
import { icontains } from "@/lib/db/search";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { NameTidySection } from "@/components/shared/NameTidySection";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { planSupplierTidy } from "@/lib/names/tidy";
import { tidySupplierNamesAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await getCurrentUserRole();
  const db = orgDb(user.orgId);
  if (!can.manageInventory(user)) redirect("/inventory");

  const params = (((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>);
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const q = String(params.q ?? "").trim();
  const statusFilter = String(params.status ?? "all").trim().toLowerCase();
  const sort = params.sort === "newest" ? "newest" : "name";

  const now = new Date();

  const where = {
    ...(statusFilter === "active" ? { isActive: true } : statusFilter === "inactive" ? { isActive: false } : {}),
    ...realSuppliers,
    ...(q
      ? {
          OR: [
            { name: icontains(q) },
            { contactName: icontains(q) },
            { phone: icontains(q) },
          ],
        }
      : {}),
  };

  // The tab counts follow the search but not the chosen tab.
  const searchWhere = q
    ? { ...realSuppliers, OR: [{ name: icontains(q) }, { contactName: icontains(q) }, { phone: icontains(q) }] }
    : realSuppliers;

  // Suppliers are one list for the business; the order and bill figures
  // beside them are branch records (ADR-012).
  const branch = branchWhere(user);
  const [suppliers, suppliersTotal, totalActive, outstandingBills, overdueBills, matchingAll, matchingActive] = await Promise.all([
    db.supplier.findMany({
      where,
      orderBy: sort === "newest" ? { createdAt: "desc" as const } : { name: "asc" as const },
      include: { _count: { select: { purchaseOrders: { where: branch } } } },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.supplier.count({ where }).catch(() => 0),
    db.supplier.count({ where: { isActive: true } }).catch(() => 0),
    db.supplierBill.count({ where: { ...branch, status: { in: ["POSTED", "PART_PAID"] } } }).catch(() => 0),
    db.supplierBill.count({ where: { ...branch, dueAt: { lt: now }, status: { notIn: ["PAID", "CANCELLED"] } } }).catch(() => 0),
    db.supplier.count({ where: searchWhere }).catch(() => 0),
    db.supplier.count({ where: { ...searchWhere, isActive: true } }).catch(() => 0),
  ]);
  type SupplierRow = (typeof suppliers)[number];
  // Suppliers saved before names were tidied on save.
  const nameTidies = planSupplierTidy(
    await db.supplier.findMany({ where: realSuppliers, select: { id: true, name: true, contactName: true }, orderBy: { name: "asc" }, take: 5000 }),
  );

  const pageView = paginationView(page, suppliersTotal, pageSize);
  const hrefForPageFilters = { q: q || "", status: statusFilter !== "all" ? statusFilter : "", sort: sort !== "name" ? sort : "", size: pageSize !== PAGE_SIZE ? pageSize : "" };
  const hrefForPage = pageHrefBuilder("/inventory/suppliers", hrefForPageFilters);
  const hrefForPageSize = sizeHrefBuilder("/inventory/suppliers", hrefForPageFilters);

  const listHref = (status: string, query: string) => {
    const sp = new URLSearchParams();
    if (status !== "all") sp.set("status", status);
    if (query) sp.set("q", query);
    if (sort !== "name") sp.set("sort", sort);
    const text = sp.toString();
    return text ? `/inventory/suppliers?${text}` : "/inventory/suppliers";
  };
  const tabCounts: Record<string, number> = {
    all: matchingAll,
    active: matchingActive,
    inactive: Math.max(0, matchingAll - matchingActive),
  };
  const statusBadge = (s: SupplierRow) => (
    <StatusBadge tone={s.isActive ? "success" : "neutral"}>{s.isActive ? "Active" : "Inactive"}</StatusBadge>
  );
  const orderCount = (s: SupplierRow) => `${s._count.purchaseOrders} ${s._count.purchaseOrders === 1 ? "order" : "orders"}`;

  const renderSupplierActions = (s: SupplierRow) => (
    <RowActionsMenu label={`Supplier ${s.name}`}>
      <ContactMenuItems phone={s.phone} email={s.email} />
      <MenuSection label="Next step" />
      <MenuActionLink href={`/inventory/suppliers/${shortId(s.id)}`} icon="open">Open</MenuActionLink>
      <MenuSection label="Create" />
      <MenuActionLink href={`/inventory/purchase-orders/new?supplierId=${s.id}`} icon="invoice" tone="accent">
        New order
      </MenuActionLink>
      <MenuActionLink href={`/inventory/supplier-bills/new?supplierId=${s.id}`} icon="receipt">
        New bill
      </MenuActionLink>
    </RowActionsMenu>
  );

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <HubTabs items={INVENTORY_TABS} />

      <StatCards
        cards={[
          { label: "Suppliers", value: suppliersTotal, sub: q || statusFilter !== "all" ? "in this view" : "on your list" },
          { label: "Active", value: totalActive, sub: "you buy from them now", tone: totalActive > 0 ? "good" : "neutral", muted: totalActive === 0 },
          { label: "Bills to pay", value: outstandingBills, sub: "not fully paid yet", tone: outstandingBills > 0 ? "warn" : "neutral", muted: outstandingBills === 0 },
          { label: "Bills overdue", value: overdueBills, sub: "past the day they were due", tone: overdueBills > 0 ? "crit" : "neutral", muted: overdueBills === 0 },
        ]}
      />

      <DocListToolbar
        action="/inventory/suppliers"
        q={q}
        hidden={{ status: statusFilter !== "all" ? statusFilter : "", sort: sort !== "name" ? sort : "" }}
        clearHref={listHref(statusFilter, "")}
        label="Search suppliers"
        placeholder="Search name, contact person or phone"
        phonePlaceholder="Search suppliers"
        navLabel="Show suppliers"
        tabs={[
          { key: "all", label: "All" },
          { key: "active", label: "Active" },
          { key: "inactive", label: "Inactive" },
        ].map((t) => ({
          ...t,
          href: listHref(t.key, q),
          active: statusFilter === t.key,
          count: tabCounts[t.key] ?? 0,
        }))}
        extra={
          <>
          <a
            href={`/api/lists/export?${new URLSearchParams({ type: "suppliers", ...(q ? { q } : {}), ...(statusFilter !== "all" ? { status: statusFilter } : {}) }).toString()}`}
            className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            title="Download the suppliers in this list as a spreadsheet file"
          >
            Export
          </a>
          <form method="GET" action="/inventory/suppliers" className="flex items-center gap-1.5">
            {statusFilter !== "all" ? <input type="hidden" name="status" value={statusFilter} /> : null}
            {q ? <input type="hidden" name="q" value={q} /> : null}
            <select
              name="sort"
              aria-label="Sort by"
              defaultValue={sort}
              className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50"
            >
              <option value="name">Name A to Z</option>
              <option value="newest">Newest first</option>
            </select>
            <button type="submit" className="btn-premium-secondary h-9 rounded-[10px] px-3 text-[0.8125rem] font-medium">
              Apply
            </button>
          </form>
          </>
        }
        primary={
          <Link href="/inventory/suppliers/new" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">
            Add supplier
          </Link>
        }
        phonePrimary={
          <Link href="/inventory/suppliers/new" className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold">
            Add supplier
          </Link>
        }
      />

      <DataTable stickyHeader
        rows={suppliers}
        getRowKey={(s) => s.id}
        pagination={{ page: pageView.page, pageSize, total: suppliersTotal, hrefForPage, hrefForSize: hrefForPageSize, unit: "suppliers" }}
        empty={
          q || statusFilter !== "all" ? (
            <>No suppliers match this search. <Link href="/inventory/suppliers" className="text-[var(--accent)] hover:underline">Show all suppliers</Link></>
          ) : (
            "No suppliers yet. Add the first one to start ordering from them."
          )
        }
        columns={[
          {
            key: "name",
            header: "Supplier",
            className: "min-w-[200px]",
            cell: (s) => (
              <div className="min-w-0">
                <Link href={`/inventory/suppliers/${shortId(s.id)}`} className="block min-w-0 truncate font-semibold text-[var(--ink)] hover:underline">
                  {s.name}
                </Link>
                {s.contactName ? <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">{s.contactName}</p> : null}
              </div>
            ),
          },
          {
            key: "phone",
            header: "Phone",
            className: "whitespace-nowrap",
            cell: (s) => <PhoneLinks phone={s.phone} />,
          },
          {
            key: "email",
            header: "Email",
            headerClassName: "hidden xl:table-cell",
            className: "hidden max-w-[220px] truncate text-[var(--ink-muted)] xl:table-cell",
            cell: (s) => s.email ?? "—",
          },
          {
            key: "pos",
            header: "Orders",
            align: "right",
            className: "whitespace-nowrap tabular-nums",
            cell: (s) => s._count.purchaseOrders,
          },
          {
            key: "status",
            header: "Status",
            className: "w-[100px]",
            cell: statusBadge,
          },
        ]}
        actions={renderSupplierActions}
        // Phone row: who it is and how many orders, then how to reach them.
        renderMobileCard={(s) => (
          <div className="relative">
            <Link href={`/inventory/suppliers/${shortId(s.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
              <div className="flex items-baseline justify-between gap-3">
                <p className="line-clamp-2 text-[0.9375rem] font-semibold text-[var(--ink)]">{s.name}</p>
                <p className="shrink-0 text-[0.8125rem] font-semibold tabular-nums text-[var(--ink)]">{orderCount(s)}</p>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                <p className="min-w-0 truncate text-[var(--ink-muted)]">
                  {s.contactName || (s.phone ? "" : "No contact details")}
                </p>
                <span className="shrink-0">{statusBadge(s)}</span>
              </div>
            </Link>
            {s.phone ? (
              <div className="-mt-1 px-4 pb-2 pr-14">
                <PhoneLinks phone={s.phone} />
              </div>
            ) : null}
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderSupplierActions(s)}</div>
          </div>
        )}
      />

      <NameTidySection changes={nameTidies} action={tidySupplierNamesAction} noun="suppliers" secondLine="No contact" />
    </section>
  );
}

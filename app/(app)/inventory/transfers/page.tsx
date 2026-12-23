import { redirect } from "next/navigation";
import Link from "next/link";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { transferVisibleWhere } from "@/lib/inventory/transfer-access";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { requireModule, OrgModule } from "@/lib/module-access";
import { can } from "@/lib/permissions";
import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { HubTabs } from "@/components/shared/HubTabs";
import { inventoryTabs } from "@/lib/inventory/routes";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { StatCards } from "@/components/ui/StatCards";
import { RowActionsMenu, MenuSection, MenuActionButton } from "@/components/shared/RowActionsMenu";
import { DocListToolbar, sortChoice } from "@/app/(app)/documents/invoices/DocListToolbar";
import { PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";
import { icontains } from "@/lib/db/search";
import { SerialsBox } from "@/components/inventory/SerialsBox";
import { NewTransferModal } from "./NewTransferModal";
import {
  approveStockTransferAction,
  cancelStockTransferAction,
  createLocationForTransferAction,
  createStockTransferAction,
  dispatchStockTransferAction,
  receiveStockTransferAction,
  returnStockTransferAction,
} from "./actions";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

const STATUS_TONES: Record<string, BadgeTone> = {
  REQUESTED: "sky",
  APPROVED: "warning",
  DISPATCHED: "sky",
  RECEIVED: "success",
  CANCELLED: "neutral",
};

// Stored codes never reach the screen.
const STATUS_WORDS: Record<string, string> = {
  REQUESTED: "Waiting for approval",
  APPROVED: "Approved",
  DISPATCHED: "On the way",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
};
const statusWords = (status: string) => STATUS_WORDS[status] ?? status.charAt(0) + status.slice(1).toLowerCase().replaceAll("_", " ");

function fmt(d: Date | null) {
  return d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";
}

export default async function StockTransfersPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModule(OrgModule.INVENTORY);
  const { user, orgId } = await requireOrgSession();
  if (!can.manageInventory(user)) redirect("/inventory");

  const params = (((await searchParams?.catch(() => ({}))) ?? {}) as Record<string, string | string[] | undefined>);
  const createdFlag = String(params.created ?? "");
  const created = createdFlag === "1";
  const locationCreated = createdFlag === "location";
  const error = typeof params.error === "string" ? params.error : "";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const q = String(params.q ?? "").trim();
  const statusFilter = String(params.status ?? "all").trim().toLowerCase();
  const sort = params.sort === "oldest" ? "oldest" : "newest";

  // A staff member with a branch sees transfers sent from their branch or to
  // one of its locations (ADR-012, lib/inventory/transfer-access). The location
  // list below stays whole-business: it names both ends of a transfer and
  // offers destinations at other branches. Anyone else may narrow the list to
  // one branch with ?branch=<id>: the transfers that branch sends or receives.
  const branchView = await resolveBranchView(orgId, user, typeof params.branch === "string" ? params.branch : null);
  const branch = await transferVisibleWhere(prisma, orgId, user, branchView.picked);
  const where = {
    orgId,
    AND: [branch],
    ...(statusFilter === "open"
      ? { status: { in: ["REQUESTED", "APPROVED", "DISPATCHED"] as never } }
      : statusFilter !== "all" && ["requested", "approved", "dispatched", "received", "cancelled"].includes(statusFilter)
        ? { status: statusFilter.toUpperCase() as never }
        : {}),
    ...(q
      ? {
          OR: [
            { transferNumber: icontains(q) },
            { note: icontains(q) },
          ],
        }
      : {}),
  };
  const orderBy = sort === "oldest" ? { createdAt: "asc" as const } : { createdAt: "desc" as const };

  const [transfers, transfersTotal, locations, parts] = await Promise.all([
    prisma.stockTransfer.findMany({
      where,
      orderBy,
      include: { items: { include: { part: { select: { sku: true, name: true, trackSerials: true } } } } },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }).catch(readFailed("(app)/inventory/transfers/page.tsx", [])),
    prisma.stockTransfer.count({ where }).catch(readFailed("(app)/inventory/transfers/page.tsx", 0)),
    prisma.stockLocation.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" } }).catch(readFailed("(app)/inventory/transfers/page.tsx", [])),
    prisma.part.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, sku: true, name: true } }),
  ]);
  const [pendingTransfers, inTransitTransfers, allTransfers, receivedTransfers, cancelledTransfers] = await Promise.all([
    prisma.stockTransfer.count({ where: { orgId, ...branch, status: { in: ["REQUESTED", "APPROVED"] } } }).catch(readFailed("(app)/inventory/transfers/page.tsx", 0)),
    prisma.stockTransfer.count({ where: { orgId, ...branch, status: "DISPATCHED" } }).catch(readFailed("(app)/inventory/transfers/page.tsx", 0)),
    // The figures on the status tabs.
    prisma.stockTransfer.count({ where: { orgId, ...branch } }).catch(readFailed("(app)/inventory/transfers/page.tsx", 0)),
    prisma.stockTransfer.count({ where: { orgId, ...branch, status: "RECEIVED" } }).catch(readFailed("(app)/inventory/transfers/page.tsx", 0)),
    prisma.stockTransfer.count({ where: { orgId, ...branch, status: "CANCELLED" } }).catch(readFailed("(app)/inventory/transfers/page.tsx", 0)),
  ]);
  const locationName = new Map(locations.map((location) => [location.id, location.name]));
  const pageView = paginationView(page, transfersTotal, pageSize);
  const hrefForPageFilters = { q: q || "", status: statusFilter !== "all" ? statusFilter : "", sort: sort !== "newest" ? sort : "", size: pageSize !== PAGE_SIZE ? pageSize : "", branch: branchView.picked ?? "" };
  const hrefForPage = pageHrefBuilder("/inventory/transfers", hrefForPageFilters);
  const hrefForPageSize = sizeHrefBuilder("/inventory/transfers", hrefForPageFilters);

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
    return qs ? `/inventory/transfers?${qs}` : "/inventory/transfers";
  };
  const TABS = [
    { key: "all", label: "All", count: allTransfers },
    { key: "open", label: "Not finished", count: pendingTransfers + inTransitTransfers },
    { key: "dispatched", label: "On the way", count: inTransitTransfers },
    { key: "received", label: "Received", count: receivedTransfers },
    { key: "cancelled", label: "Cancelled", count: cancelledTransfers },
  ];
  const routeLabel = (transfer: (typeof transfers)[number]) =>
    `${locationName.get(transfer.fromLocationId) ?? "From"} to ${locationName.get(transfer.toLocationId) ?? "To"}`;
  const modalLocations = locations.map((location) => ({ id: location.id, name: location.name }));
  const modalParts = parts.map((part) => ({ id: part.id, name: part.name }));

  // Named so the same status actions render in the desktop table AND mobile card.
  const branchField = branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null;
  const renderTransferActions = (transfer: (typeof transfers)[number]) => {
    const canCancel = transfer.status === "REQUESTED" || transfer.status === "APPROVED";
    const hasAction = transfer.status === "REQUESTED" || transfer.status === "APPROVED" || transfer.status === "DISPATCHED";
    if (!hasAction) return null;
    return (
      <RowActionsMenu label={`Actions for ${transfer.transferNumber}`} size={transfer.status === "APPROVED" && transfer.items.some((item) => item.part.trackSerials) ? "default" : "compact"}>
        {transfer.status === "REQUESTED" ? (
          <form action={approveStockTransferAction}>
            <input type="hidden" name="id" value={transfer.id} />{branchField}
            <MenuActionButton icon="save" tone="accent">Approve</MenuActionButton>
          </form>
        ) : null}
        {transfer.status === "APPROVED" ? (
          <form action={dispatchStockTransferAction}>
            <input type="hidden" name="id" value={transfer.id} />{branchField}
            {transfer.items.filter((item) => item.part.trackSerials).map((item) => (
              <div key={item.id} className="px-2 pb-2 pt-1">
                <SerialsBox
                  name={`serials_${item.id}`}
                  units={item.quantity}
                  from={{ partId: item.partId, locationId: transfer.fromLocationId }}
                  label={`Serial numbers, ${item.part.name}`}
                  inputClass="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15"
                />
              </div>
            ))}
            <MenuActionButton icon="delivery">Send it out</MenuActionButton>
          </form>
        ) : null}
        {transfer.status === "DISPATCHED" ? (
          <form action={receiveStockTransferAction}>
            <input type="hidden" name="id" value={transfer.id} />{branchField}
            <MenuActionButton icon="receipt" tone="success">Mark as received</MenuActionButton>
          </form>
        ) : null}
        {transfer.status === "DISPATCHED" ? (
          <>
            <MenuSection label="Did not arrive" />
            <form action={returnStockTransferAction}>
              <input type="hidden" name="id" value={transfer.id} />{branchField}
              <MenuActionButton icon="close" tone="danger">Put it back where it came from</MenuActionButton>
            </form>
          </>
        ) : null}
        {canCancel ? (
          <>
            <MenuSection label="No longer needed" />
            <form action={cancelStockTransferAction}>
              <input type="hidden" name="id" value={transfer.id} />{branchField}
              <MenuActionButton icon="close" tone="danger">Cancel transfer</MenuActionButton>
            </form>
          </>
        ) : null}
      </RowActionsMenu>
    );
  };

  // One sort form: beside the search on a laptop, under the toolbar on a phone.

  return (
    <ListPageLayout
      topBar={<HubTabs items={inventoryTabs(user)} />}
      filters={
        <>
          {created ? <div role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">Transfer saved. It is waiting for approval.</div> : null}
          {locationCreated ? <div role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-emerald-700 dark:text-emerald-400">Location added. You need two locations to move stock between them.</div> : null}
          {error ? <div role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-red-700 dark:text-red-400">{error}</div> : null}
          {branchView.showPicker ? (
            <div className="flex justify-end max-sm:justify-stretch">
              <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
            </div>
          ) : branchView.showLimitNote && branchView.branchName ? (
            <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
          ) : null}

          <StatCards
            cards={[
              { label: "Transfers", value: allTransfers, muted: allTransfers === 0 },
              { label: "Waiting", value: pendingTransfers, tone: pendingTransfers > 0 ? "warn" as const : "neutral" as const, muted: pendingTransfers === 0 },
              { label: "On the way", value: inTransitTransfers, muted: inTransitTransfers === 0 },
            ]}
          />
          <DocListToolbar
            action="/inventory/transfers"
            q={q}
            hidden={{ ...keep, status: statusFilter !== "all" ? statusFilter : "" }}
            clearHref={tabHref(statusFilter, "")}
            label="Search transfers"
            placeholder="Search transfer number or note"
            phonePlaceholder="Search transfers"
            tabs={TABS.map((t) => ({ ...t, href: tabHref(t.key, q), active: statusFilter === t.key }))}
            filters={[sortChoice({
          path: "/inventory/transfers",
          keep: { ...keep, q, status: statusFilter !== "all" ? statusFilter : "" },
          active: sort,
          defaultKey: "newest",
          options: [{ key: "newest", label: "Newest first" }, { key: "oldest", label: "Oldest first" }],
        })]}
        
            primary={
              <NewTransferModal
                action={createStockTransferAction}
                locationAction={createLocationForTransferAction}
                locations={modalLocations}
                parts={modalParts}
                triggerClassName="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold"
              />
            }
            phonePrimary={
              <NewTransferModal
                action={createStockTransferAction}
                locationAction={createLocationForTransferAction}
                locations={modalLocations}
                parts={modalParts}
                triggerClassName="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold"
              />
            }
          />
          
        </>
      }
    >
      <DataTable stickyHeader
        rows={transfers}
        getRowKey={(transfer) => transfer.id}
        pagination={{ page: pageView.page, pageSize, total: transfersTotal, hrefForPage, hrefForSize: hrefForPageSize, unit: "transfers" }}
        empty={
          q || statusFilter !== "all" ? (
            <>No transfers match. <Link href={`/inventory/transfers${branchQuery(branchView, "?")}`} className="text-[var(--accent)] hover:underline">Show all transfers</Link></>
          ) : locations.length < 2 ? (
            "No transfers yet. You need two locations first."
          ) : (
            "No transfers yet. Use Move stock to send items from one location to another."
          )
        }
        columns={[
          {
            key: "transfer",
            header: "Transfer",
            className: "mono whitespace-nowrap font-semibold text-[var(--ink)]",
            cell: (transfer) => transfer.transferNumber,
          },
          {
            key: "route",
            header: "From and to",
            className: "text-[var(--ink-muted)]",
            cell: (transfer) => routeLabel(transfer),
          },
          {
            key: "item",
            header: "Item",
            className: "text-[var(--ink)]",
            cell: (transfer) => transfer.items[0]?.part.name ?? "No items",
          },
          {
            key: "quantity",
            header: "How many",
            align: "right",
            className: "whitespace-nowrap tabular-nums text-[var(--ink)]",
            cell: (transfer) => transfer.items[0]?.quantity ?? "—",
          },
          {
            key: "date",
            header: "Date",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
            cell: (transfer) => fmt(transfer.createdAt),
          },
          {
            key: "status",
            header: "Status",
            cell: (transfer) => (
              <StatusBadge tone={toneFor(STATUS_TONES, transfer.status, "sky")}>{statusWords(transfer.status)}</StatusBadge>
            ),
          },
        ]}
        actions={renderTransferActions}
        renderMobileCard={(transfer) => (
          <div className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-3">
                <p className="mono min-w-0 truncate font-bold text-[var(--ink)]">{docNo(transfer.transferNumber)}</p>
                <span className="min-w-0 truncate tabular-nums text-[var(--ink)]">{transfer.items[0] ? `${transfer.items[0].quantity} x ${transfer.items[0].part.name}` : "No items"}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-[0.75rem] text-[var(--ink-muted)]">{routeLabel(transfer)}, {fmt(transfer.createdAt)}</p>
                <StatusBadge tone={toneFor(STATUS_TONES, transfer.status, "sky")}>{statusWords(transfer.status)}</StatusBadge>
              </div>
            </div>
            <div className="shrink-0">{renderTransferActions(transfer)}</div>
          </div>
        )}
      />
    </ListPageLayout>
  );
}

import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { can } from "@/lib/permissions";
import { icontains } from "@/lib/db/search";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { HubTabs } from "@/components/shared/HubTabs";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { RowActionsMenu, MenuSection, MenuActionLink, MenuActionButton } from "@/components/shared/RowActionsMenu";
import { convertPurchaseRequestToPoAction, deletePurchaseRequestAction, reviewPurchaseRequestAction } from "./actions";

export const dynamic = "force-dynamic";

const STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  SUBMITTED: "sky",
  APPROVED: "success",
  REJECTED: "danger",
  CONVERTED: "violet",
  CANCELLED: "neutral",
};

// What the stored status reads as on the screen.
const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Waiting",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CONVERTED: "Ordered",
  CANCELLED: "Cancelled",
};

const URGENCY_LABELS: Record<string, string> = { LOW: "Low", NORMAL: "Normal", HIGH: "High", URGENT: "Urgent" };

export default async function PurchaseRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; size?: string; q?: string; status?: string; sort?: string; branch?: string }>;
}) {
  const { user, orgId } = await requireOrgSession();
  if (!can.manageInventory(user)) redirect("/inventory");

  const params = await searchParams;
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const q = (params.q ?? "").trim();
  const statusFilter = (params.status ?? "all").trim().toLowerCase();
  const sort = params.sort === "needed" ? "needed" : "newest";

  // A staff member with a branch sees that branch's requests only (ADR-012);
  // anyone else may narrow the list to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(orgId, user, params.branch);
  const branch = branchView.where;
  const withBranch = branchQuery(branchView);
  const where = {
    orgId,
    ...branch,
    ...(statusFilter !== "all" && ["draft", "submitted", "approved", "rejected", "converted", "cancelled"].includes(statusFilter)
      ? { status: statusFilter.toUpperCase() as never }
      : {}),
    ...(q
      ? {
          OR: [
            { requestNumber: icontains(q) },
            { reason: icontains(q) },
            { supplier: { name: icontains(q) } },
          ],
        }
      : {}),
  };
  const orderBy =
    sort === "needed" ? [{ neededBy: "asc" as const }, { createdAt: "desc" as const }] : { createdAt: "desc" as const };

  const [total, requests, needsReview, approvedCount, convertedCount, allCount, rejectedCount] = await Promise.all([
    prisma.purchaseRequest.count({ where }).catch(() => 0),
    prisma.purchaseRequest.findMany({
      where,
      include: {
        supplier: { select: { name: true } },
        requestedBy: { select: { name: true, email: true } },
        convertedPo: { select: { id: true, reference: true } },
        _count: { select: { items: true } },
      },
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }).catch(() => []),
    prisma.purchaseRequest.count({ where: { orgId, ...branch, status: "SUBMITTED" } }).catch(() => 0),
    prisma.purchaseRequest.count({ where: { orgId, ...branch, status: "APPROVED" } }).catch(() => 0),
    prisma.purchaseRequest.count({ where: { orgId, ...branch, status: "CONVERTED" } }).catch(() => 0),
    // For the counts on the status tabs.
    prisma.purchaseRequest.count({ where: { orgId, ...branch } }).catch(() => 0),
    prisma.purchaseRequest.count({ where: { orgId, ...branch, status: "REJECTED" } }).catch(() => 0),
  ]);

  const pageView = paginationView(page, total, pageSize);
  const requestsHrefFilters = {
    q: q || "",
    status: statusFilter !== "all" ? statusFilter : "",
    sort: sort !== "newest" ? sort : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const requestsHref = pageHrefBuilder("/inventory/purchase-requests", requestsHrefFilters);
  const requestsHrefSize = sizeHrefBuilder("/inventory/purchase-requests", requestsHrefFilters);

  const fmt = (d: Date | null) => d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "-";

  // Named so the same actions render in the desktop table AND the mobile card.
  const renderRequestActions = (request: (typeof requests)[number]) => (
    <RowActionsMenu label={`Request ${request.requestNumber}`}>
      <MenuActionLink href={`/inventory/purchase-requests/${linkRef(request.requestNumber, request.id)}`} icon="open">Open</MenuActionLink>

      {request.status === "SUBMITTED" || request.status === "DRAFT" ? (
        <form action={reviewPurchaseRequestAction}>
          <input type="hidden" name="id" value={request.id} />
          <input type="hidden" name="action" value="APPROVED" />
          <MenuActionButton icon="save" tone="success">Approve</MenuActionButton>
        </form>
      ) : null}

      {request.status === "APPROVED" && !request.convertedPo ? (
        request.supplierId ? (
          <form action={convertPurchaseRequestToPoAction}>
            <input type="hidden" name="id" value={request.id} />
            <input type="hidden" name="supplierId" value={request.supplierId} />
            <MenuActionButton icon="invoice" tone="accent">Make an order</MenuActionButton>
          </form>
        ) : (
          <MenuActionLink href={`/inventory/purchase-requests/${linkRef(request.requestNumber, request.id)}`} icon="invoice" tone="accent">Make an order</MenuActionLink>
        )
      ) : null}

      <MenuSection label="Danger zone" />
      {request.status === "SUBMITTED" || request.status === "DRAFT" ? (
        <form action={reviewPurchaseRequestAction}>
          <input type="hidden" name="id" value={request.id} />
          <input type="hidden" name="action" value="REJECTED" />
          <MenuActionButton icon="delete" tone="danger">Reject</MenuActionButton>
        </form>
      ) : null}
      <form action={deletePurchaseRequestAction}>
        <input type="hidden" name="id" value={request.id} />
        {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
        <MenuActionButton icon="delete" tone="danger">Delete</MenuActionButton>
      </form>
    </RowActionsMenu>
  );

  // The other filters a tab, a search or a sort has to carry along.
  const listHref = (status: string, query: string) => {
    const p = new URLSearchParams();
    if (status !== "all") p.set("status", status);
    if (query) p.set("q", query);
    if (sort !== "newest") p.set("sort", sort);
    if (pageSize !== PAGE_SIZE) p.set("size", String(pageSize));
    if (branchView.picked) p.set("branch", branchView.picked);
    const qs = p.toString();
    return qs ? `/inventory/purchase-requests?${qs}` : "/inventory/purchase-requests";
  };
  const tabCounts: Record<string, number> = {
    all: allCount,
    submitted: needsReview,
    approved: approvedCount,
    converted: convertedCount,
    rejected: rejectedCount,
  };
  const quietButton =
    "rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  const sortForm = (
    <form method="GET" action="/inventory/purchase-requests" className="flex items-center gap-1.5">
      {q ? <input type="hidden" name="q" value={q} /> : null}
      <input type="hidden" name="status" value={statusFilter} />
      {pageSize !== PAGE_SIZE ? <input type="hidden" name="size" value={pageSize} /> : null}
      {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
      <select name="sort" aria-label="Sort by" defaultValue={sort} className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50">
        <option value="newest">Newest first</option>
        <option value="needed">Needed soonest first</option>
      </select>
      <button type="submit" className={quietButton}>Apply</button>
      {sort !== "newest" ? (
        <Link href={`/inventory/purchase-requests${branchQuery(branchView, "?")}`} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
      ) : null}
    </form>
  );
  const exportLink = (
    <Link prefetch={false} href={`/api/procurement/export?${new URLSearchParams({ type: "purchase-requests", ...(q ? { q } : {}), ...(statusFilter !== "all" ? { status: statusFilter } : {}), ...(branchView.picked ? { branch: branchView.picked } : {}) }).toString()}`} className={quietButton}>Export</Link>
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
          { label: "Waiting for a decision", value: needsReview, tone: needsReview > 0 ? "warn" : "neutral", muted: needsReview === 0, href: `/inventory/purchase-requests?status=submitted${withBranch}` },
          { label: "Approved", value: approvedCount, sub: "ready to order", muted: approvedCount === 0, href: `/inventory/purchase-requests?status=approved${withBranch}` },
          { label: "Made into orders", value: convertedCount, muted: convertedCount === 0, href: `/inventory/purchase-requests?status=converted${withBranch}` },
          { label: "All requests", value: allCount, muted: allCount === 0 },
        ]}
      />

      <DocListToolbar
        action="/inventory/purchase-requests"
        q={q}
        hidden={{
          status: statusFilter !== "all" ? statusFilter : "",
          sort: sort !== "newest" ? sort : "",
          size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
          branch: branchView.picked ?? "",
        }}
        clearHref={listHref(statusFilter, "")}
        label="Search requests"
        placeholder="Search request number, supplier or reason"
        phonePlaceholder="Search requests"
        tabs={[
          { key: "all", label: "All" },
          { key: "submitted", label: "Waiting" },
          { key: "approved", label: "Approved" },
          { key: "converted", label: "Ordered" },
          { key: "rejected", label: "Rejected" },
        ].map((t) => ({
          ...t,
          href: listHref(t.key, q),
          active: statusFilter === t.key,
          count: tabCounts[t.key] ?? 0,
        }))}
        extra={<>{sortForm}{exportLink}</>}
        primary={<Link href="/inventory/purchase-requests/new" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">New request</Link>}
        phonePrimary={<Link href="/inventory/purchase-requests/new" className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold">New request</Link>}
      />
      {/* The toolbar shows sort and export on a laptop only; a phone gets them here. */}
      <div className="flex flex-wrap items-center gap-2 lg:hidden">{sortForm}{exportLink}</div>

      <DataTable stickyHeader
        rows={requests}
        getRowKey={(request) => request.id}
        empty={
          q || statusFilter !== "all" ? (
            <>No requests match. <Link href={`/inventory/purchase-requests${branchQuery(branchView, "?")}`} className="text-[var(--accent)] hover:underline">Show all requests</Link></>
          ) : (
            "No requests yet."
          )
        }
        columns={[
          {
            key: "request",
            header: "Request",
            cell: (request) => (
              <Link href={`/inventory/purchase-requests/${linkRef(request.requestNumber, request.id)}`} className="group/link block min-w-0">
                <span className="mono block font-semibold text-[var(--ink)] group-hover/link:underline">{request.requestNumber}</span>
                <span className="block text-[0.75rem] text-[var(--ink-muted)]">{fmt(request.createdAt)}</span>
              </Link>
            ),
          },
          {
            key: "status",
            header: "Status",
            cell: (request) => (
              <StatusBadge tone={toneFor(STATUS_TONES, request.status, "sky")}>{STATUS_LABELS[request.status] ?? request.status}</StatusBadge>
            ),
          },
          {
            key: "supplier",
            header: "Supplier",
            className: "text-[var(--ink-muted)]",
            cell: (request) => request.supplier?.name ?? "Any supplier",
          },
          {
            key: "needed",
            header: "Needed by",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (request) => fmt(request.neededBy),
          },
          {
            key: "urgent",
            header: "How urgent",
            headerClassName: "hidden xl:table-cell",
            className: "hidden text-[var(--ink-muted)] xl:table-cell",
            cell: (request) => URGENCY_LABELS[request.priority] ?? request.priority,
          },
          {
            key: "items",
            header: "Items",
            align: "right",
            className: "tabular-nums text-[var(--ink-muted)]",
            cell: (request) => request._count.items,
          },
        ]}
        renderMobileCard={(request) => (
          <div className="relative">
            <Link href={`/inventory/purchase-requests/${linkRef(request.requestNumber, request.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
              <div className="flex items-baseline justify-between gap-3">
                <p className="mono text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{request.requestNumber}</p>
                <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{request._count.items} item{request._count.items === 1 ? "" : "s"}</p>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                <p className="text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                  {request.supplier?.name ?? "Any supplier"}{request.neededBy ? `, needed ${fmt(request.neededBy)}` : ""}
                </p>
                <StatusBadge tone={toneFor(STATUS_TONES, request.status, "sky")}>{STATUS_LABELS[request.status] ?? request.status}</StatusBadge>
              </div>
            </Link>
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderRequestActions(request)}</div>
          </div>
        )}
        actions={renderRequestActions}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="requests"
        hrefForPage={requestsHref}
        pageSize={pageSize}
        hrefForSize={requestsHrefSize}
      />
    </section>
  );
}

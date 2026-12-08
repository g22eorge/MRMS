import { pageAdmits } from "@/lib/nav/page-guards";
import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { icontains } from "@/lib/db/search";
import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { HubTabs } from "@/components/shared/HubTabs";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import { RowActionsMenu, MenuActionLink, MenuSection } from "@/components/shared/RowActionsMenu";
import { StatCards } from "@/components/ui/StatCards";
import { formatMoney } from "@/lib/currency";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { createSupplierPaymentAction } from "./actions";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { eatDateKey } from "@/lib/date-eat";
export const dynamic = "force-dynamic";

const STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT: "neutral",
  POSTED: "sky",
  PART_PAID: "warning",
  PAID: "success",
  CANCELLED: "danger",
};

// POSTED is the books' word for a bill that has been entered and not yet paid.
const statusWord = (status: string) => (status === "POSTED" ? "To pay" : status);

export default async function SupplierBillsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; size?: string; error?: string; q?: string; status?: string; sort?: string; branch?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  // The currency the books are kept in. The payment form asks for the transfer
  // figures in this, since that is what the bank statement shows.
  const baseCurrency = org.baseCurrency ?? "UGX";
  if (!pageAdmits("/inventory/supplier-bills", user)) redirect("/inventory");

  const params = await searchParams;
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const q = (params.q ?? "").trim();
  const statusFilter = (params.status ?? "all").trim().toLowerCase();
  const sort = params.sort === "due" ? "due" : "newest";

  const now = new Date();
  // A staff member with a branch sees that branch's bills only (ADR-012);
  // anyone else may narrow the list to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(orgId, user, params.branch);
  const branch = branchView.where;
  const where = {
    orgId,
    ...branch,
    ...(statusFilter === "overdue"
      ? { dueAt: { lt: now }, status: { notIn: ["PAID", "CANCELLED"] as never } }
      : statusFilter !== "all" && ["draft", "posted", "part_paid", "paid", "cancelled"].includes(statusFilter)
        ? { status: statusFilter.toUpperCase() as never }
        : {}),
    ...(q
      ? {
          OR: [
            { billNumber: icontains(q) },
            { supplierRef: icontains(q) },
            { supplier: { name: icontains(q) } },
          ],
        }
      : {}),
  };
  const orderBy =
    sort === "due" ? { dueAt: "asc" as const } : { issuedAt: "desc" as const };

  const totalOutstandingQuery = prisma.$queryRaw<{ totalOutstanding: number }[]>`
    SELECT COALESCE(SUM(CASE WHEN "totalAmount" > "paidAmount" THEN "totalAmount" - "paidAmount" ELSE 0 END), 0) AS "totalOutstanding"
    FROM "SupplierBill" WHERE "orgId" = ${orgId} AND "status" <> 'CANCELLED'
    ${branch.branchId ? Prisma.sql`AND "branchId" = ${branch.branchId}` : Prisma.empty}
  `;

  const [total, bills, overdueCount, statusGroups] = await Promise.all([
    prisma.supplierBill.count({ where }).catch(() => 0),
    prisma.supplierBill.findMany({
      where,
      include: {
        supplier: { select: { name: true } },
        po: { select: { id: true, reference: true } },
        grn: { select: { id: true, grnNumber: true } },
      },
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }).catch(() => []),
    prisma.supplierBill.count({ where: { orgId, ...branch, dueAt: { lt: now }, status: { notIn: ["PAID", "CANCELLED"] } } }).catch(() => 0),
    prisma.supplierBill.groupBy({ by: ["status"], where: { orgId, ...branch }, _count: { _all: true } }).catch(() => [] as Array<{ status: string; _count: { _all: number } }>),
  ]);
  const statusCount = (code: string) => statusGroups.find((g) => g.status === code)?._count._all ?? 0;
  const allCount = statusGroups.reduce((sum, g) => sum + g._count._all, 0);

  const [{ totalOutstanding }] = await totalOutstandingQuery;

  const pageView = paginationView(page, total, pageSize);
  const billsHrefFilters = {
    q: q || "",
    status: statusFilter !== "all" ? statusFilter : "",
    sort: sort !== "newest" ? sort : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const billsHref = pageHrefBuilder("/inventory/supplier-bills", billsHrefFilters);
  const billsHrefSize = sizeHrefBuilder("/inventory/supplier-bills", billsHrefFilters);

  function filterHref(next: { status?: string; sort?: string }) {
    const p = new URLSearchParams();
    const st = next.status ?? statusFilter;
    const so = next.sort ?? sort;
    if (st !== "all") p.set("status", st);
    if (q) p.set("q", q);
    if (so !== "newest") p.set("sort", so);
    if (branchView.picked) p.set("branch", branchView.picked);
    const qs = p.toString();
    return qs ? `/inventory/supplier-bills?${qs}` : "/inventory/supplier-bills";
  }
  const hasFilters = Boolean(q) || statusFilter !== "all" || sort !== "newest";
  const statusTabs = [
    { key: "all", label: "All", count: allCount },
    { key: "posted", label: "To pay", count: statusCount("POSTED") },
    { key: "part_paid", label: "Part paid", count: statusCount("PART_PAID") },
    { key: "paid", label: "Paid", count: statusCount("PAID") },
    { key: "draft", label: "Draft", count: statusCount("DRAFT") },
    { key: "cancelled", label: "Cancelled", count: statusCount("CANCELLED") },
    { key: "overdue", label: "Overdue", count: overdueCount, danger: true },
  ];

  const fmt = (d: Date | null) => d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";
  const quietButton = "inline-flex h-9 items-center rounded-[10px] border border-[var(--line)] px-3 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  const menuLabel = "block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const menuBox = "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/60";

  type BillRow = (typeof bills)[number];
  const rowMenu = (bill: BillRow) => {
    const balance = bill.totalAmount - bill.paidAmount;
    const payable = balance > 0 && bill.status !== "CANCELLED";
    return (
      <RowActionsMenu label={`Bill ${bill.billNumber}`}>
        <MenuActionLink href={`/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`} icon="open">Open</MenuActionLink>
        {payable ? (
          <>
            <MenuSection label="Record payment" />
            <div className="w-72 p-3">
              <p className="mb-2 text-[0.75rem] text-[var(--ink-muted)]">Still to pay <span className="whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]">{formatMoney(balance, bill.currency)}</span></p>
              <form action={createSupplierPaymentAction} className="grid gap-2 text-left">
                {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
                <input type="hidden" name="billId" value={bill.id} />
                <label className={menuLabel}>
                  Amount *
                  <input name="amount" type="number" min={0.01} max={balance} step={0.01} required className={`${menuBox} text-right`} />
                </label>
                <label className={menuLabel}>
                  How it was paid
                  <select name="method" defaultValue="BANK_TRANSFER" className={menuBox}>
                    <option value="CASH">Cash</option>
                    <option value="MOBILE_MONEY">Mobile money</option>
                    <option value="BANK_TRANSFER">Bank transfer</option>
                    <option value="CARD">Card</option>
                    <option value="OTHER">Other</option>
                  </select>
                </label>
                <label className={menuLabel}>
                  Date paid
                  <input name="paidAt" type="date" defaultValue={eatDateKey()} className={menuBox} />
                </label>
                <label className={menuLabel}>
                  Reference
                  <input name="reference" className={menuBox} />
                </label>
                {/* Only for a bill in another currency. The rate is not
                    typed: it is derived from what the statement shows, so
                    the books carry the spread that was actually paid
                    rather than a rate nobody transacted at. */}
                {bill.currency !== baseCurrency ? (
                  <>
                    <label className={menuLabel}>
                      Total {baseCurrency} that left the account
                      <input name="baseAmountSent" type="number" min={0} step="any" className={`${menuBox} text-right`} />
                    </label>
                    <label className={menuLabel}>
                      Transfer charge in {baseCurrency}
                      <input name="feeAmount" type="number" min={0} step="any" className={`${menuBox} text-right`} />
                    </label>
                  </>
                ) : (
                  <label className={menuLabel}>
                    Transfer charge, if any
                    <input name="feeAmount" type="number" min={0} step="any" className={`${menuBox} text-right`} />
                  </label>
                )}
                <SubmitButton bare className="btn-premium rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold">Save payment</SubmitButton>
              </form>
            </div>
          </>
        ) : null}
      </RowActionsMenu>
    );
  };

  return (
    <ListPageLayout
      topBar={
        <>
          <HubTabs items={INVENTORY_TABS} />
          <FormErrorBanner message={params.error} />
        </>
      }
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
              { label: "Bills", value: allCount, sub: "recorded" },
              { label: "Still to pay", value: formatMoney(totalOutstanding, baseCurrency), sub: "across all bills", tone: totalOutstanding > 0 ? "warn" : "neutral", muted: totalOutstanding === 0 },
              { label: "Overdue", value: overdueCount, sub: "past the due date", tone: overdueCount > 0 ? "crit" : "neutral", muted: overdueCount === 0, active: statusFilter === "overdue", href: filterHref({ status: "overdue" }) },
            ]}
          />
        </>
      }
      filters={
        <DocListToolbar
          action="/inventory/supplier-bills"
          q={q}
          hidden={{ status: statusFilter !== "all" ? statusFilter : "", sort: sort !== "newest" ? sort : "", branch: branchView.picked ?? "" }}
          clearHref={`/inventory/supplier-bills${branchQuery(branchView, "?")}`}
          label="Search bills"
          placeholder="Search supplier, bill number or reference"
          phonePlaceholder="Search bills"
          navLabel="Filter bills"
          tabs={statusTabs.map((t) => ({ ...t, href: filterHref({ status: t.key }), active: statusFilter === t.key }))}
          extra={
            <>
              <form method="GET" action="/inventory/supplier-bills" className="flex items-center gap-1.5">
                {statusFilter !== "all" ? <input type="hidden" name="status" value={statusFilter} /> : null}
                {q ? <input type="hidden" name="q" value={q} /> : null}
                {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
                <select name="sort" aria-label="Sort by" defaultValue={sort} className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50">
                  <option value="newest">Newest first</option>
                  <option value="due">Due first</option>
                </select>
                <button type="submit" className={quietButton}>Apply</button>
              </form>
              <Link prefetch={false} href={`/api/procurement/export?${new URLSearchParams({ type: "supplier-bills", ...(q ? { q } : {}), ...(statusFilter !== "all" ? { status: statusFilter } : {}), ...(branchView.picked ? { branch: branchView.picked } : {}) }).toString()}`} className={quietButton}>Export</Link>
            </>
          }
          primary={<Link href="/inventory/supplier-bills/new" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">New bill</Link>}
          phonePrimary={<Link href="/inventory/supplier-bills/new" className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold">New bill</Link>}
        />
      }
    >
      <DataTable stickyHeader
        rows={bills}
        getRowKey={(bill) => bill.id}
        pagination={{ page: pageView.page, pageSize, total, hrefForPage: billsHref,
            hrefForSize: billsHrefSize, unit: "bills" }}
        empty={
          hasFilters ? (
            <>Nothing matches. <Link href={`/inventory/supplier-bills${branchQuery(branchView, "?")}`} className="text-[var(--accent)] hover:underline">Show everything</Link></>
          ) : (
            "No bills yet."
          )
        }
        columns={[
          {
            key: "supplier",
            header: "Supplier",
            cell: (bill) => (
              <Link href={`/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`} className="group/link block min-w-0">
                <span className="block max-w-[16rem] truncate font-semibold text-[var(--ink)] group-hover/link:underline">{bill.supplier.name}</span>
                <span className="mono block max-w-[16rem] truncate text-[0.75rem] text-[var(--ink-muted)]" title={bill.billNumber}>{bill.billNumber}</span>
              </Link>
            ),
          },
          {
            key: "status",
            header: "Status",
            cell: (bill) => (
              <StatusBadge tone={toneFor(STATUS_TONES, bill.status, "sky")}>{statusWord(bill.status)}</StatusBadge>
            ),
          },
          {
            key: "linked",
            header: "Bill for",
            headerClassName: "hidden xl:table-cell",
            className: "hidden max-w-[12rem] truncate text-[var(--ink-muted)] xl:table-cell",
            cell: (bill) => bill.grn ? bill.grn.grnNumber : bill.po ? bill.po.reference ?? `PO-${bill.po.id.slice(-6).toUpperCase()}` : "—",
          },
          {
            key: "issued",
            header: "Issued",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
            cell: (bill) => fmt(bill.issuedAt),
          },
          {
            key: "due",
            header: "Due",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (bill) => fmt(bill.dueAt),
          },
          {
            key: "total",
            header: "Total",
            align: "right",
            className: "whitespace-nowrap tabular-nums text-[var(--ink)]",
            cell: (bill) => formatMoney(bill.totalAmount, bill.currency),
          },
          {
            key: "balance",
            header: "Still to pay",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (bill) =>
              bill.status === "CANCELLED" || bill.totalAmount - bill.paidAmount <= 0
                ? <span className="font-normal text-[var(--ink-muted)]">—</span>
                : formatMoney(bill.totalAmount - bill.paidAmount, bill.currency),
          },
        ]}
        actions={rowMenu}
        renderMobileCard={(bill) => (
          <div className="relative">
            <Link href={`/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 truncate font-semibold text-[var(--ink)]">{bill.supplier.name}</p>
                <p className="shrink-0 whitespace-nowrap font-bold tabular-nums text-[var(--ink)]">{formatMoney(bill.totalAmount, bill.currency)}</p>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3">
                <p className="min-w-0 truncate text-[0.75rem] text-[var(--ink-muted)]">
                  {bill.billNumber}
                  {bill.status !== "CANCELLED" && bill.totalAmount - bill.paidAmount > 0 ? <>, {formatMoney(bill.totalAmount - bill.paidAmount, bill.currency)} to pay</> : null}
                </p>
                <StatusBadge tone={toneFor(STATUS_TONES, bill.status, "sky")}>{statusWord(bill.status)}</StatusBadge>
              </div>
            </Link>
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{rowMenu(bill)}</div>
          </div>
        )}
      />
    </ListPageLayout>
  );
}

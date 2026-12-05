import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { icontains } from "@/lib/db/search";
import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { HubTabs } from "@/components/shared/HubTabs";
import { INVENTORY_TABS } from "@/lib/inventory/routes";
import { RowActionsMenu, MenuActionLink, MenuSection } from "@/components/shared/RowActionsMenu";
import { StatCards } from "@/components/ui/StatCards";
import { formatMoney } from "@/lib/currency";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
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

export default async function SupplierBillsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; size?: string; error?: string; q?: string; status?: string; sort?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  // The currency the books are kept in. The payment form asks for the transfer
  // figures in this, since that is what the bank statement shows.
  const baseCurrency = org.baseCurrency ?? "UGX";
  if (!can.manageInventory(user)) redirect("/inventory");

  const params = await searchParams;
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const q = (params.q ?? "").trim();
  const statusFilter = (params.status ?? "all").trim().toLowerCase();
  const sort = params.sort === "due" ? "due" : "newest";

  const now = new Date();
  const where = {
    orgId,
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
    prisma.supplierBill.count({ where: { orgId, dueAt: { lt: now }, status: { notIn: ["PAID", "CANCELLED"] } } }).catch(() => 0),
    prisma.supplierBill.groupBy({ by: ["status"], where: { orgId }, _count: { _all: true } }).catch(() => [] as Array<{ status: string; _count: { _all: number } }>),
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
    const qs = p.toString();
    return qs ? `/inventory/supplier-bills?${qs}` : "/inventory/supplier-bills";
  }
  const tabClass = (active: boolean) =>
    `relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
      active
        ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
    }`;
  const tabCount = (n: number, active: boolean) =>
    n > 0 ? <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>{n}</span> : null;
  const statusTabs = [
    { key: "all", label: "All", count: allCount },
    { key: "posted", label: "Posted", count: statusCount("POSTED") },
    { key: "part_paid", label: "Part paid", count: statusCount("PART_PAID") },
    { key: "paid", label: "Paid", count: statusCount("PAID") },
  ];
  const rareTabs = [
    { key: "draft", label: "Draft", count: statusCount("DRAFT") },
    { key: "cancelled", label: "Cancelled", count: statusCount("CANCELLED") },
  ];
  const rareActive = rareTabs.find((t) => t.key === statusFilter);
  const hasFilters = Boolean(q) || statusFilter !== "all" || sort !== "newest";

  const fmt = (d: Date | null) => d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "-";

  return (
    <ListPageLayout
      topBar={
        <>
          <HubTabs items={INVENTORY_TABS} />
          <FormErrorBanner message={params.error} />
        </>
      }
      headerNode={
        <StatCards
          cards={[
            { label: "Total bills", value: total, sub: "recorded" },
            { label: "Outstanding", value: formatMoney(totalOutstanding, baseCurrency), sub: "posted or part-paid", tone: totalOutstanding > 0 ? "warn" : "neutral", muted: totalOutstanding === 0 },
            { label: "Overdue", value: overdueCount, sub: "past due", tone: overdueCount > 0 ? "crit" : "neutral", muted: overdueCount === 0, active: statusFilter === "overdue", href: filterHref({ status: "overdue" }) },
          ]}
        />
      }
      filters={
        <div className="dc-card">
          <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
            <form method="GET" action="/inventory/supplier-bills" className="relative w-full sm:max-w-sm">
              {statusFilter !== "all" ? <input type="hidden" name="status" value={statusFilter} /> : null}
              {sort !== "newest" ? <input type="hidden" name="sort" value={sort} /> : null}
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
                <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
              </svg>
              <input
                name="q"
                defaultValue={q}
                aria-label="Search bills"
                placeholder="Search supplier, bill # or ref"
                className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
              />
            </form>
            {hasFilters ? (
              <Link href="/inventory/supplier-bills" className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
            ) : null}
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <Link prefetch={false} href="/api/procurement/export?type=supplier-bills" className="rounded-[10px] border border-[var(--line)] px-3 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">Export CSV</Link>
              <Link href="/inventory/supplier-bills/new" className="btn-premium rounded-[10px] px-3.5 py-1.5 text-[0.8125rem] font-semibold">+ New Bill</Link>
            </div>
          </div>
          <nav aria-label="Filter bills" className="mt-2 flex flex-wrap items-center gap-x-0.5 border-b border-[var(--line)] px-2">
            {statusTabs.map((t) => (
              <Link key={t.key} href={filterHref({ status: t.key })} className={tabClass(statusFilter === t.key)}>
                {t.label} {tabCount(t.count, statusFilter === t.key)}
              </Link>
            ))}
            <details className="group relative">
              <summary className={`${tabClass(Boolean(rareActive) || sort !== "newest")} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                {rareActive ? rareActive.label : "More"}
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="transition group-open:rotate-180"><path d="M5 7 1.5 3h7z" fill="currentColor" /></svg>
              </summary>
              <div className="absolute left-0 top-full z-20 mt-1 min-w-[11rem] rounded-xl border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg">
                {rareTabs.map((t) => (
                  <Link key={t.key} href={filterHref({ status: t.key })} className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-[0.8125rem] hover:bg-[var(--panel-strong)] ${statusFilter === t.key ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                    {t.label}
                    <span className="tabular-nums">{t.count}</span>
                  </Link>
                ))}
                <p className="mt-1 border-t border-[var(--line)] px-3 pb-1 pt-2 text-[0.6875rem] font-semibold text-[var(--ink-muted)]">Sort</p>
                {([{ key: "newest", label: "Newest first" }, { key: "due", label: "Due first" }] as const).map((o) => (
                  <Link key={o.key} href={filterHref({ sort: o.key })} className={`flex items-center rounded-lg px-3 py-2 text-[0.8125rem] hover:bg-[var(--panel-strong)] ${sort === o.key ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                    {o.label}
                  </Link>
                ))}
              </div>
            </details>
            <span className="mx-1 h-4 w-px bg-[var(--line)]" aria-hidden="true" />
            <Link href={filterHref({ status: "overdue" })} className={`${tabClass(statusFilter === "overdue")} ${statusFilter === "overdue" ? "" : "hover:!text-red-500"}`}>
              Overdue {overdueCount > 0 ? <span className="rounded-full bg-red-600 px-1.5 text-[0.6875rem] tabular-nums text-white">{overdueCount}</span> : null}
            </Link>
          </nav>
        </div>
      }
    >
      <DataTable stickyHeader
        rows={bills}
        getRowKey={(bill) => bill.id}
        pagination={{ page: pageView.page, pageSize, total, hrefForPage: billsHref,
            hrefForSize: billsHrefSize, unit: "bills" }}
        empty={
          q || statusFilter !== "all" ? (
            <>No bills match these filters. <Link href="/inventory/supplier-bills" className="text-[var(--accent)] hover:underline">Clear filters</Link></>
          ) : (
            "No supplier bills yet."
          )
        }
        columns={[
          {
            key: "supplier",
            header: "Supplier",
            cell: (bill) => (
              <Link href={`/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`} className="block min-w-0">
                <span className="block max-w-[16rem] truncate font-semibold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">{bill.supplier.name}</span>
                <span className="mono block max-w-[16rem] truncate text-[0.75rem] text-[var(--ink-muted)]" title={bill.billNumber}>{bill.billNumber}</span>
              </Link>
            ),
          },
          {
            key: "issued",
            header: "Issued",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
            cell: (bill) => fmt(bill.issuedAt),
          },
          {
            key: "status",
            header: "Status",
            cell: (bill) => (
              <StatusBadge tone={toneFor(STATUS_TONES, bill.status, "sky")}>{bill.status}</StatusBadge>
            ),
          },
          {
            key: "linked",
            header: "Linked Doc",
            headerClassName: "hidden md:table-cell",
            className: "hidden max-w-[12rem] truncate text-[0.75rem] text-[var(--ink-muted)] md:table-cell",
            cell: (bill) => bill.grn ? bill.grn.grnNumber : bill.po ? bill.po.reference ?? `PO-${bill.po.id.slice(-6).toUpperCase()}` : "-",
          },
          {
            key: "total",
            header: "Total",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
            cell: (bill) => formatMoney(bill.totalAmount, bill.currency),
          },
          {
            key: "balance",
            header: "Balance",
            align: "right",
            headerClassName: "hidden sm:table-cell",
            className: "hidden whitespace-nowrap tabular-nums text-[var(--ink-muted)] sm:table-cell",
            cell: (bill) => formatMoney(bill.totalAmount - bill.paidAmount, bill.currency),
          },
          {
            key: "due",
            header: "Due",
            align: "right",
            headerClassName: "hidden sm:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] sm:table-cell",
            cell: (bill) => fmt(bill.dueAt),
          },
        ]}
        renderMobileCard={(bill) => (
          <Link href={`/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`} className="block px-4 py-3 active:opacity-70">
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 truncate font-bold text-[var(--ink)]">{bill.supplier.name}</p>
              <p className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]">{formatMoney(bill.totalAmount, bill.currency)}</p>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-3">
              <p className="min-w-0 truncate text-[0.75rem] text-[var(--ink-muted)]">
                <span className="mono">{bill.billNumber}</span>
                {bill.totalAmount - bill.paidAmount > 0 ? <> · {formatMoney(bill.totalAmount - bill.paidAmount, bill.currency)} due</> : null}
              </p>
              <StatusBadge tone={toneFor(STATUS_TONES, bill.status, "sky")}>{bill.status}</StatusBadge>
            </div>
          </Link>
        )}
        actions={(bill) => {
          const balance = bill.totalAmount - bill.paidAmount;
          const payable = balance > 0 && bill.status !== "CANCELLED";
          return (
            <div className="flex items-center justify-end">
              <RowActionsMenu label={`Actions for ${bill.billNumber}`}>
                <div className="py-1 text-left">
                  <MenuActionLink href={`/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`} icon="open">Open bill</MenuActionLink>
                </div>
              {payable ? (
                <>
                  <MenuSection label="Record payment" />
                  <div className="w-72 p-3">
                    <p className="mb-2 text-[0.75rem] text-[var(--ink-muted)]">Balance <span className="whitespace-nowrap tabular-nums font-semibold text-[var(--ink)]">{formatMoney(balance, bill.currency)}</span></p>
                    <form action={createSupplierPaymentAction} className="grid gap-2 text-left">
                      <input type="hidden" name="billId" value={bill.id} />
                      <input name="amount" type="number" min={0.01} max={balance} step={0.01} placeholder={`Amount (max ${balance.toLocaleString()})`} required className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-right text-[0.8125rem] outline-none focus:border-[var(--accent)]/60" />
                      <select aria-label="Method" name="method" defaultValue="BANK_TRANSFER" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/60">
                        <option value="CASH">Cash</option>
                        <option value="MOBILE_MONEY">Mobile money</option>
                        <option value="BANK_TRANSFER">Bank transfer</option>
                        <option value="CARD">Card</option>
                        <option value="OTHER">Other</option>
                      </select>
                      <input aria-label="Date paid" name="paidAt" type="date" defaultValue={eatDateKey()} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/60" />
                      <input aria-label="Reference" name="reference" placeholder="Reference" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/60" />
                      {/* Only for a bill in another currency. The rate is not
                          typed: it is derived from what the statement shows, so
                          the books carry the spread that was actually paid
                          rather than a rate nobody transacted at. */}
                      {bill.currency !== baseCurrency ? (
                        <>
                          <input name="baseAmountSent" type="number" min={0} step="any" placeholder={`Total ${baseCurrency} that left the account`} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-right text-[0.8125rem] outline-none focus:border-[var(--accent)]/60" />
                          <input name="feeAmount" type="number" min={0} step="any" placeholder={`Transfer charge in ${baseCurrency}`} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-right text-[0.8125rem] outline-none focus:border-[var(--accent)]/60" />
                        </>
                      ) : (
                        <input name="feeAmount" type="number" min={0} step="any" placeholder="Transfer charge (optional)" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-right text-[0.8125rem] outline-none focus:border-[var(--accent)]/60" />
                      )}
                      <SubmitButton bare className="btn-premium rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold">Record payment</SubmitButton>
                    </form>
                  </div>
                </>
              ) : null}
              </RowActionsMenu>
            </div>
          );
        }}
      />
    </ListPageLayout>
  );
}

// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used on
// every other document list page.
export const dynamic = "force-dynamic";

import { linkRef } from "@/lib/routing/short-ref";
import { checkPlanLimit } from "@/lib/plan-limits";
import { posSalesTotals } from "@/lib/pos/sales-totals";
import { startOfDayIn, startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { formatMoneyCompact, normalizeCurrency } from "@/lib/currency";
import { formatEATDate } from "@/lib/date-eat";
import { loadCashCollectionsByChannel } from "@/lib/finance/reconciliation";
import { prisma } from "@/lib/prisma";
import { findRecentDuplicate } from "@/lib/dedup";
import { Prisma } from "@prisma/client";
import { orgDb } from "@/lib/db";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { RowActionsMenu, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { PAGE_SIZE, parsePage, parsePageSize, paginationView, pageHrefBuilder, sizeHrefBuilder } from "@/lib/pagination";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { saleCustomerName } from "@/lib/client-name";

import { flash } from "@/lib/flash";
import { icontains } from "@/lib/db/search";
import { moveStock } from "@/lib/inventory/stock";
function saleStatusTone(status: string): BadgeTone {
  if (status === "PAID") return "success";
  if (status === "VOID") return "danger";
  return "warning";
}

async function nextSaleNumber(db: ReturnType<typeof orgDb>, orgId: string) {
  return nextUniversalNumber(orgId, "SAL", {
    taken: async (candidate) =>
      Boolean(await db.sale.findFirst({ where: { saleNumber: candidate }, select: { id: true } })),
  });
}

const SEGMENTS = ["all", "today", "month", "open"] as const;
type Segment = (typeof SEGMENTS)[number];

export default async function PosPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; q?: string; page?: string; size?: string; sort?: string; error?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  const db = orgDb(orgId);
  if (!canOpenPage("/pos", user)) {
    redirect("/dashboard");
  }

  const { period, q: rawQ, page: pageParam, size: sizeParam, sort: sortParam, error: posListError } = await searchParams;
  const page = parsePage(pageParam);
  const pageSize = parsePageSize(sizeParam);
  const currency = org.baseCurrency;
  const segment: Segment = SEGMENTS.includes(period as Segment) ? (period as Segment) : "all";
  const q = (rawQ ?? "").trim();
  const sort = sortParam === "oldest" ? "oldest" : sortParam === "highest" ? "highest" : "newest";

  const now = new Date();
  const tz = org.timezone;
  const todayStart = startOfDayIn(now, tz);
  const monthStart = startOfMonthIn(now, tz);

  function segmentFilter(seg: Segment): Prisma.SaleWhereInput {
    if (seg === "today") return { createdAt: { gte: todayStart } };
    if (seg === "month") return { createdAt: { gte: monthStart } };
    if (seg === "open") return { status: "OPEN" };
    return {};
  }

  const searchFilter: Prisma.SaleWhereInput = q
    ? {
        OR: [
          { saleNumber: icontains(q) },
          { name: icontains(q) },
          { notes: icontains(q) },
          { client: { fullName: icontains(q) } },
          { client: { organization: icontains(q) } },
        ],
      }
    : {};

  const [
    kpiTodayCollections,
    monthSales,
    segCountAll,
    segCountToday,
    segCountMonth,
    segCountOpen,
  ] = await Promise.all([
    loadCashCollectionsByChannel({ orgId, baseCurrency: currency, range: { start: todayStart } }).catch(() => ({ products: 0 })),
    db.sale
      .findMany({ where: { createdAt: { gte: monthStart }, status: { not: "VOID" } }, select: { createdAt: true, status: true, totalAmount: true, currency: true, exchangeRateToBase: true } })
      .catch(() => []),
    db.sale.count().catch(() => 0),
    db.sale.count({ where: { createdAt: { gte: todayStart } } }).catch(() => 0),
    db.sale.count({ where: { createdAt: { gte: monthStart } } }).catch(() => 0),
    db.sale.count({ where: { status: "OPEN" } }).catch(() => 0),
  ]);
  // Cards count sales by sale date, as the list's filters do (lib/pos/sales-totals).
  const { today: kpiTodayTotal, month: kpiMonthTotal, monthCount: kpiMonthCount, average: kpiAvgSale } = posSalesTotals(monthSales, { todayStart, monthStart }, currency);
  const receivedToday = kpiTodayCollections.products ?? 0;

  async function createSaleAction(_formData: FormData) {
    "use server";
    const { user: _u2, orgId: _orgId2, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: _u2.role, userAccessMode: _u2.accessMode, kind: "GENERAL" });
    const db = orgDb(_orgId2);
    if (!canOpenPage("/pos", _u2)) redirect("/dashboard");

    // Double-submit guard: a double-tap on "New Sale" would open two empty tills.
    // Reuse the just-created empty draft (nothing is lost — it has no items yet).
    const recentEmpty = await findRecentDuplicate(db.sale, {
      createdById: _u2.id,
      status: "OPEN",
      totalAmount: 0,
    });
    if (recentEmpty) redirect(`/pos/${recentEmpty.id}`);

    const saleLimit = await checkPlanLimit(_orgId2, "salesPerMonth");
    if (!saleLimit.allowed) redirect("/pos?error=" + encodeURIComponent(saleLimit.reason));

    const saleNumber = await nextSaleNumber(db, _orgId2);
    // Seed VAT intent from the org default so a sale only charges VAT when the
    // org has opted in (Settings -> Branding -> VAT). Cashiers can still flip it
    // per-sale on the sale page.
    const branding = await getDocumentBrandingSettings(_orgId2);
    // Currency is set from the org: the till rejects non-base sales, so the
    // schema default would strand non-UGX orgs as unpayable.
    // Sale numbers allocate read-max-then-create: retry on collision instead
    // of 500ing on concurrent taps.
    let sale: { id: string } | null = null;
    for (let attempt = 0; attempt < 3 && !sale; attempt += 1) {
      const numbered = attempt === 0 ? saleNumber : await nextSaleNumber(db, _orgId2);
      try {
        sale = await db.sale.create({
          data: {
            orgId: _orgId2,
            saleNumber: numbered,
            status: "OPEN",
            currency: org.baseCurrency,
            taxApplicable: branding.vatDefaultApplicable,
            createdById: _u2.id,
          },
          select: { id: true },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && attempt < 2) continue;
        throw error;
      }
    }
    if (!sale) redirect("/pos?error=" + encodeURIComponent("Could not number the new sale. Please try again."));

    revalidatePath("/pos");
    redirect(flash(`/pos/${sale.id}`, "Sale created"));
  }

  async function deleteSaleAction(formData: FormData) {
    "use server";
    const { user: _u3, orgId: _orgId3, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: _u3.role, userAccessMode: _u3.accessMode, kind: "GENERAL" });
    const db = orgDb(_orgId3);
    if (_u3.role !== "ADMIN") redirect("/dashboard");

    const saleId = String(formData.get("saleId") ?? "").trim();
    if (!saleId) return;

    const sale = await db.sale.findFirst({
      where: { id: saleId },
      select: {
        id: true,
        status: true,
        invoicedAt: true,
        items: { select: { partId: true, quantity: true, description: true, saleUomFactor: true } },
        payments: { select: { id: true }, take: 1 },
        creditNotes: { select: { id: true }, take: 1 },
        refunds: { select: { id: true }, take: 1 },
      },
    });
    if (!sale) return;
    if (sale.status !== "OPEN" || sale.invoicedAt || sale.payments.length || sale.creditNotes.length || sale.refunds.length) {
      // Same reasoning as the sale detail page: deleting an invoiced or paid
      // sale would erase the record of that money.
      redirect(`/pos?error=${encodeURIComponent("This sale has already been invoiced or paid, so it can't be deleted. Void it instead.")}`);
    }

    await prisma.$transaction(async (tx) => {
      for (const item of sale.items) {
        if (!item.partId) continue;
        const part = await tx.part.findFirst({ where: { id: item.partId, orgId: _orgId3 }, select: { id: true, qtyOnHand: true } });
        if (!part) continue;
        const baseQty = Math.abs(item.quantity) * (item.saleUomFactor ?? 1);
        if (baseQty <= 0) continue;
        // No saleId: the sale row is deleted just below.
        await moveStock(tx, { orgId: _orgId3, partId: part.id, change: baseQty, reason: `POS sale deleted (${item.description})`, userId: _u3.id });
      }
      await tx.sale.deleteMany({ where: { id: sale.id, orgId: _orgId3 } });
    });

    revalidatePath("/pos");
  }

  let sales: Array<{
    id: string;
    saleNumber: string;
    name: string | null;
    status: string;
    currency: string | null;
    totalAmount: number;
    paidAmount: number;
    exchangeRateToBase: number | null;
    creditNotes: Array<{ totalAmount: number; currency: string; exchangeRateToBase: number | null }>;
    invoicedAt: Date | null;
    createdAt: Date;
    createdBy: { id: string; name: string } | null;
    client: { fullName: string; organization: string | null } | null;
    _count: { payments: number; creditNotes: number; refunds: number };
  }> = [];
  const salesWhere = { ...segmentFilter(segment), ...searchFilter };
  let salesTotal = 0;
  salesTotal = await db.sale.count({ where: salesWhere });
  sales = await db.sale.findMany({
    where: salesWhere,
    orderBy: sort === "oldest" ? { createdAt: "asc" } : sort === "highest" ? { totalAmount: "desc" } : { createdAt: "desc" },
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      saleNumber: true,
      name: true,
      status: true,
      currency: true,
      totalAmount: true,
      paidAmount: true,
      exchangeRateToBase: true,
      creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      invoicedAt: true,
      createdAt: true,
      createdBy: { select: { id: true, name: true } },
      client: { select: { fullName: true, organization: true } },
      _count: { select: { payments: true, creditNotes: true, refunds: true } },
    },
  });
  const salesPage = paginationView(page, salesTotal, pageSize);
  const salesHrefFilters = { ...{ period: segment !== "all" ? segment : "", q, sort: sort !== "newest" ? sort : "" }, size: pageSize !== PAGE_SIZE ? pageSize : "" };
  const salesHref = pageHrefBuilder("/pos", salesHrefFilters);
  const salesHrefSize = sizeHrefBuilder("/pos", salesHrefFilters);
  const hasSaleFilters = Boolean(q) || segment !== "all" || sort !== "newest";

  function filterHref(next: Segment, search = q) {
    const params = new URLSearchParams();
    if (next !== "all") params.set("period", next);
    if (search) params.set("q", search);
    if (sort !== "newest") params.set("sort", sort);
    const query = params.toString();
    return query ? `/pos?${query}` : "/pos";
  }
  const segmentHref = (next: Segment) => filterHref(next);

  /** Money for the tight mobile stat strip — currency code lives in the header line. */
  // The till's own day is the desk's business; the month's takings and average
  // sale are business-wide figures for managers and finance.
  const showBusinessTotals = can.viewAccountsSummary(user);
  const compactAmount = (value: number) => formatMoneyCompact(value, currency).replace(`${currency} `, "");

  function canDelete(s: (typeof sales)[number]) {
    return (
      user.role === "ADMIN" &&
      s.status === "OPEN" &&
      !s.invoicedAt &&
      s._count.payments === 0 &&
      s._count.creditNotes === 0 &&
      s._count.refunds === 0
    );
  }

  const segmentChips = [
    { seg: "all" as Segment, short: "All", long: `${segCountAll} total`, count: segCountAll },
    { seg: "today" as Segment, short: "Today", long: `${segCountToday} today`, count: segCountToday },
    { seg: "month" as Segment, short: "Month", long: `${segCountMonth} this month`, count: segCountMonth },
    { seg: "open" as Segment, short: "Open", long: `${segCountOpen} open`, count: segCountOpen },
  ];

  // One quiet menu per row, used by the desktop table and the phone card.
  const renderSaleActions = (s: (typeof sales)[number]) => (
    <RowActionsMenu label={`Actions for ${s.saleNumber}`} size="compact">
      <div className="py-1 text-left">
        <MenuActionLink href={`/pos/${linkRef(s.saleNumber, s.id)}`} icon="open">Open sale</MenuActionLink>
        <MenuActionLink href={`/api/sales/${s.id}/receipt`} external icon="receipt" tone="accent">Download receipt</MenuActionLink>
        {canDelete(s) ? (
          <form action={deleteSaleAction} className="border-t border-[var(--line)] px-3 py-2">
            <input type="hidden" name="saleId" value={s.id} />
            <ConfirmSubmitButton
              message="Delete this open POS sale? Stock will be restored."
              title="Delete sale"
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-red-600 transition hover:bg-red-500/10 dark:text-red-400"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg>
              Delete sale
            </ConfirmSubmitButton>
          </form>
        ) : null}
      </div>
    </RowActionsMenu>
  );

  const sortOptions = [
    { value: "newest", label: "Newest first" },
    { value: "oldest", label: "Oldest first" },
    { value: "highest", label: "Highest first" },
  ] as const;
  function sortHref(next: string) {
    const params = new URLSearchParams();
    if (segment !== "all") params.set("period", segment);
    if (q) params.set("q", q);
    if (next !== "newest") params.set("sort", next);
    const query = params.toString();
    return query ? `/pos?${query}` : "/pos";
  }
  const tabClass = (active: boolean) =>
    `relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
      active
        ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
    }`;
  const tabCount = (n: number, active: boolean) =>
    n > 0 ? <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>{n}</span> : null;
  const tabLabel: Record<Segment, string> = { all: "All", today: "Today", month: "This month", open: "Open" };

  return (
    <ListPageLayout
      headerNode={
        <>
          <FormErrorBanner message={posListError} />

          {/* ══ MOBILE HEADER ══ */}
          <div className="space-y-3 lg:hidden">
            {/* Title row + New Sale CTA */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-[1.375rem] font-black text-[var(--ink)]">Sales</h1>
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">{segCountAll} total · amounts in {currency}</p>
              </div>
              <form action={createSaleAction}>
                <SubmitButton size="md" pendingLabel="Creating…" className="rounded-xl font-bold">+ New Sale</SubmitButton>
              </form>
            </div>

            {/* Compact 4-number stat row */}
            <div className={`grid ${showBusinessTotals ? "grid-cols-4" : "grid-cols-2"} divide-x divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)]`}>
              {(showBusinessTotals ? [
                { label: "Today", value: compactAmount(kpiTodayTotal) },
                { label: "Month", value: compactAmount(kpiMonthTotal) },
                { label: "Sales", value: String(kpiMonthCount) },
                { label: "Avg", value: compactAmount(kpiAvgSale) },
              ] : [
                { label: "Today", value: compactAmount(kpiTodayTotal) },
                { label: "Sales", value: String(kpiMonthCount) },
              ]).map(({ label, value }) => (
                <div key={label} className="min-w-0 px-1.5 py-3 text-center">
                  <p className="truncate text-[1.0625rem] font-black leading-none tabular-nums text-[var(--ink)]">{value}</p>
                  <p className="mt-1 text-[0.6875rem] text-[var(--ink-muted)]">{label}</p>
                </div>
              ))}
            </div>

            {/* 4-chip segment filter — grid fills full width */}
            <div className="grid grid-cols-4 gap-1.5">
              {segmentChips.map(({ seg, short, count }) => (
                <Link
                  key={seg}
                  href={segmentHref(seg)}
                  className={`rounded-full py-1.5 text-center text-[0.75rem] font-bold transition ${
                    segment === seg
                      ? "bg-[var(--accent)] text-black"
                      : "border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]"
                  }`}
                >
                  {short}{count > 0 && segment !== seg ? ` ${count}` : ""}
                </Link>
              ))}
            </div>

            {/* Search — full width, no redundant button */}
            <form method="GET">
              {segment !== "all" ? <input type="hidden" name="period" value={segment} /> : null}
              {sort !== "newest" ? <input type="hidden" name="sort" value={sort} /> : null}
              <div className="relative">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]/50" aria-hidden>
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input
                  name="q" aria-label="Search"
                  defaultValue={q}
                  placeholder="Sale number, name, client or note..."
                  className="h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-4 text-[0.8125rem] outline-none placeholder:text-[var(--ink-muted)]/50 focus:border-[var(--accent)]/60 focus:ring-2 focus:ring-[var(--accent)]/14"
                />
                {q ? (
                  <Link href={filterHref(segment, "")} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]/50">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </Link>
                ) : null}
              </div>
            </form>
          </div>
        </>
      }
    >
      {/* ══ DESKTOP: KPI cards ══ */}
      <StatCards
        columns={showBusinessTotals ? 4 : 2}
        cards={[
          {
            key: "today",
            label: "Today's sales",
            value: formatMoneyCompact(kpiTodayTotal, currency),
            sub: `Received today ${formatMoneyCompact(receivedToday, currency)}`,
            muted: kpiTodayTotal === 0,
            active: segment === "today",
            href: segmentHref("today"),
          },
          ...(showBusinessTotals ? [{
            key: "month",
            label: "This month",
            value: formatMoneyCompact(kpiMonthTotal, currency),
            sub: "click to filter",
            muted: kpiMonthTotal === 0,
            active: segment === "month",
            href: segmentHref("month"),
          }] : []),
          {
            key: "count",
            label: "Sales this month",
            value: kpiMonthCount,
            sub: "this month",
            muted: kpiMonthCount === 0,
          },
          ...(showBusinessTotals ? [{
            key: "avg",
            label: "Avg sale value",
            value: formatMoneyCompact(kpiAvgSale, currency),
            sub: "per transaction",
            muted: kpiAvgSale === 0,
          }] : []),
        ]}
      />

      {/* ══ DESKTOP: toolbar (search, sort under More, New Sale) + period tabs ══ */}
      <div className="dc-card hidden lg:block">
        <div className="flex items-center gap-2 px-3 pt-3">
          <form method="GET" action="/pos" className="relative w-full max-w-sm">
            {segment !== "all" ? <input type="hidden" name="period" value={segment} /> : null}
            {sort !== "newest" ? <input type="hidden" name="sort" value={sort} /> : null}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              name="q"
              defaultValue={q}
              aria-label="Search sales"
              placeholder="Search sale #, customer or note"
              className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
            />
          </form>
          {hasSaleFilters ? (
            <Link href="/pos" className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <form action={createSaleAction}>
              <SubmitButton size="sm" pendingLabel="Creating…" className="rounded-[10px] px-3.5 font-semibold">+ New Sale</SubmitButton>
            </form>
          </div>
        </div>
        <nav aria-label="Filter sales" className="mt-2 flex flex-wrap items-center gap-x-0.5 border-b border-[var(--line)] px-2">
          {segmentChips.map(({ seg, count }) => (
            <Link key={seg} href={segmentHref(seg)} className={tabClass(segment === seg)}>
              {tabLabel[seg]} {tabCount(count, segment === seg)}
            </Link>
          ))}
          <details className="group relative">
            <summary className={`${tabClass(sort !== "newest")} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
              {sort !== "newest" ? sortOptions.find((o) => o.value === sort)?.label : "More"}
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="transition group-open:rotate-180"><path d="M5 7 1.5 3h7z" fill="currentColor" /></svg>
            </summary>
            <div className="absolute left-0 top-full z-20 mt-1 min-w-[11rem] rounded-xl border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg">
              <p className="px-3 pb-1 pt-1.5 text-[0.6875rem] font-semibold text-[var(--ink-muted)]">Sort</p>
              {sortOptions.map((o) => (
                <Link key={o.value} href={sortHref(o.value)} className={`flex items-center rounded-lg px-3 py-2 text-[0.8125rem] hover:bg-[var(--panel-strong)] ${sort === o.value ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                  {o.label}
                </Link>
              ))}
            </div>
          </details>
        </nav>
      </div>

      {/* ── Sales table / cards ── */}
      {sales.length === 0 ? (
        <div className="dc-card flex flex-col items-center gap-2 px-6 py-14 text-center">
          <svg viewBox="0 0 40 40" fill="none" className="h-10 w-10 opacity-20" aria-hidden="true">
            <rect x="8" y="5" width="24" height="30" rx="3" stroke="currentColor" strokeWidth="2"/>
            <path d="M14 13h12M14 20h12M14 27h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
          </svg>
          <p className="text-sm font-medium text-[var(--ink-muted)]">No sales match this view</p>
          {hasSaleFilters ? (
            <Link href="/pos" className="text-xs text-[var(--accent)] hover:underline">Clear filters</Link>
          ) : null}
        </div>
      ) : (
        <div className="dc-card overflow-hidden xl:overflow-clip">
          <DataTable stickyHeader
            frameless
            rows={sales}
            getRowKey={(s) => s.id}
            renderMobileCard={(s) => {
              const cur = normalizeCurrency(s.currency, "UGX");
              const balance = documentOwed(s, currency).doc.owed;
              return (
                <div className="px-4 py-3">
                  <div className="flex items-center gap-3">
                  <Link href={`/pos/${linkRef(s.saleNumber, s.id)}`} className="shrink-0">
                    <div className={`flex h-11 w-11 items-center justify-center rounded-xl text-sm font-black ${
                      s.status === "PAID" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : s.status === "VOID" ? "bg-red-500/15 text-red-600"
                      : "bg-[var(--accent)]/15 text-[var(--accent)]"
                    }`}>
                      {(saleCustomerName(s)[0] ?? "W").toUpperCase()}
                    </div>
                  </Link>
                  <Link href={`/pos/${linkRef(s.saleNumber, s.id)}`} className="min-w-0 flex-1 active:opacity-70">
                    <p className="line-clamp-2 font-bold text-[var(--ink)]">{saleCustomerName(s)}</p>
                    {/* The number has a line to itself: sharing one with the
                        date and cashier broke it over three lines. */}
                    <p className="mono mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">{s.saleNumber}</p>
                    <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">
                      {formatEATDate(s.createdAt)}
                      {s.createdBy ? <> · {s.createdBy.name}</> : null}
                    </p>
                  </Link>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <p className="text-[0.875rem] font-black tabular-nums whitespace-nowrap text-[var(--ink)]">{formatMoneyCompact(s.totalAmount, cur)}</p>
                    {balance > 0 && s.status !== "VOID" ? (
                      <span className="text-[0.75rem] font-semibold text-amber-600 dark:text-amber-400">{formatMoneyCompact(balance, cur)} due</span>
                    ) : (
                      <StatusBadge tone={saleStatusTone(s.status)}>{s.status}</StatusBadge>
                    )}
                  </div>
                  {/* Actions stay reachable on a phone, behind one quiet menu. */}
                  <div className="shrink-0">{renderSaleActions(s)}</div>
                  </div>
                </div>
              );
            }}
            columns={[
              {
                key: "customer",
                header: "Customer",
                cell: (s) => (
                  <Link href={`/pos/${linkRef(s.saleNumber, s.id)}`} className="block min-w-0">
                    <span className="block max-w-[16rem] truncate font-semibold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">
                      {saleCustomerName(s)}
                    </span>
                    <span className="mono block max-w-[16rem] truncate text-[0.75rem] text-[var(--ink-muted)]" title={s.saleNumber}>
                      {s.saleNumber}
                    </span>
                  </Link>
                ),
              },
              {
                key: "date",
                header: "Date",
                className: "whitespace-nowrap text-[var(--ink-muted)]",
                cell: (s) => formatEATDate(s.createdAt),
              },
              {
                key: "createdBy",
                header: "Cashier",
                headerClassName: "hidden xl:table-cell",
                className: "hidden text-[0.75rem] text-[var(--ink-muted)] xl:table-cell",
                cell: (s) => s.createdBy?.name ?? <span className="opacity-30">—</span>,
              },
              {
                key: "total",
                header: "Total",
                className: "whitespace-nowrap font-semibold tabular-nums",
                cell: (s) => formatMoneyCompact(s.totalAmount, normalizeCurrency(s.currency, "UGX")),
              },
              {
                key: "balance",
                header: "Balance",
                className: "whitespace-nowrap tabular-nums",
                cell: (s) => {
                  const cur = normalizeCurrency(s.currency, "UGX");
                  const balance = documentOwed(s, currency).doc.owed;
                  if (s.status === "VOID") return <span className="text-[0.75rem] text-[var(--ink-muted)]/40">—</span>;
                  return balance > 0
                    ? <span className="font-semibold text-amber-600 dark:text-amber-400">{formatMoneyCompact(balance, cur)}</span>
                    : <span className="text-[var(--ink-muted)]">Cleared</span>;
                },
              },
              { key: "status", header: "Status", cell: (s) => <StatusBadge tone={saleStatusTone(s.status)}>{s.status}</StatusBadge> },
            ]}
            actions={renderSaleActions}
          />
        </div>
      )}

      <TablePagination
        page={salesPage.page}
        totalPages={salesPage.totalPages}
        rangeStart={salesPage.rangeStart}
        rangeEnd={salesPage.rangeEnd}
        total={salesPage.total}
        unit="sales"
        hrefForPage={salesHref}
        pageSize={pageSize}
        hrefForSize={salesHrefSize}
      />
    </ListPageLayout>
  );
}

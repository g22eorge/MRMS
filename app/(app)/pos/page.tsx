// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used on
// every other document list page.
export const dynamic = "force-dynamic";

import { canFollow } from "@/lib/nav/page-guards";
import { linkRef } from "@/lib/routing/short-ref";
import { checkPlanLimit } from "@/lib/plan-limits";
import { posSalesTotals } from "@/lib/pos/sales-totals";
import { startOfDayIn, startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";

import { formatMoneyCompact, normalizeCurrency } from "@/lib/currency";
import { NeedsRateNote } from "@/components/shared/NeedsRateNote";
import { formatEATDate } from "@/lib/date-eat";
import { loadMoneyReceived } from "@/lib/finance/staff-revenue";
import { prisma } from "@/lib/prisma";
import { findRecentDuplicate } from "@/lib/dedup";
import { Prisma } from "@prisma/client";
import { orgDb } from "@/lib/db";
import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { getDocumentBrandingSettings } from "@/lib/document-branding";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { RowActionsMenu, MenuSection, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { PAGE_SIZE, parsePage, parsePageSize, paginationView, pageHrefBuilder, sizeHrefBuilder } from "@/lib/pagination";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { saleCustomerName } from "@/lib/client-name";
import { plainCode } from "@/lib/ui/plain-words";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";

import { flash } from "@/lib/flash";
import { icontains } from "@/lib/db/search";
import { moveStock } from "@/lib/inventory/stock";
import { branchForNewRecord, branchLimit, branchWhere } from "@/lib/branches/scope";
import { docNo } from "@/lib/document-number-display";
function saleStatusTone(status: string): BadgeTone {
  if (status === "PAID") return "success";
  if (status === "VOID") return "danger";
  return "warning";
}

async function nextSaleNumber(db: ReturnType<typeof orgDb>, orgId: string) {
  return nextUniversalNumber(orgId, "SAL", {
    // Whole business on purpose: sale numbers are unique across branches.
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
  await assertModule(orgId, "POS");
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

  // A staff member with a branch sees that branch's sales only (ADR-012).
  const branchScope: Prisma.SaleWhereInput = branchWhere(user);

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
    // Till money received today, less refunds (owner 2026-12-08).
    loadMoneyReceived({ orgId, baseCurrency: currency, range: { start: todayStart }, branchId: branchLimit(user) })
      .then((m) => ({ products: m.pos }))
      .catch(() => ({ products: 0 })),
    db.sale
      .findMany({ where: { ...branchScope, createdAt: { gte: monthStart }, status: { not: "VOID" } }, select: { createdAt: true, status: true, totalAmount: true, currency: true, exchangeRateToBase: true } })
      .catch(() => []),
    db.sale.count({ where: branchScope }).catch(() => 0),
    db.sale.count({ where: { ...branchScope, createdAt: { gte: todayStart } } }).catch(() => 0),
    db.sale.count({ where: { ...branchScope, createdAt: { gte: monthStart } } }).catch(() => 0),
    db.sale.count({ where: { ...branchScope, status: "OPEN" } }).catch(() => 0),
  ]);
  // Cards count sales by sale date, as the list's filters do (lib/pos/sales-totals).
  const { today: kpiTodayTotal, month: kpiMonthTotal, monthCount: kpiMonthCount, average: kpiAvgSale } = posSalesTotals(monthSales, { todayStart, monthStart }, currency);
  const receivedToday = kpiTodayCollections.products ?? 0;

  async function createSaleAction(_formData: FormData) {
    "use server";
    const { user: _u2, orgId: _orgId2, org } = await requireOrgSession();
    await assertModule(_orgId2, "POS");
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
    // A sale belongs to the branch of whoever opens it (ADR-012).
    const branchId = await branchForNewRecord(db, _orgId2, _u2);
    let sale: { id: string } | null = null;
    for (let attempt = 0; attempt < 3 && !sale; attempt += 1) {
      const numbered = attempt === 0 ? saleNumber : await nextSaleNumber(db, _orgId2);
      try {
        sale = await db.sale.create({
          data: {
            orgId: _orgId2,
            branchId,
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
    await assertModule(_orgId3, "POS");
    assertOrgCanMutate({ access: org.access, userRole: _u3.role, userAccessMode: _u3.accessMode, kind: "GENERAL" });
    const db = orgDb(_orgId3);
    if (_u3.role !== "ADMIN") redirect("/dashboard");

    const saleId = String(formData.get("saleId") ?? "").trim();
    if (!saleId) return;

    const sale = await db.sale.findFirst({
      where: { id: saleId, ...branchWhere(_u3) },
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
      redirect(`/pos?error=${encodeURIComponent("This sale has already been invoiced, paid or returned, so it can't be deleted. A manager can void it from the sale's menu instead.")}`);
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
    client: { fullName: string; organization: string | null; phone: string; email: string | null } | null;
    _count: { payments: number; creditNotes: number; refunds: number };
  }> = [];
  const salesWhere = { ...branchScope, ...segmentFilter(segment), ...searchFilter };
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
      client: { select: { fullName: true, organization: true, phone: true, email: true } },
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

  // The till's own day is the desk's business; the month's takings and average
  // sale are business-wide figures for managers and finance.
  const showBusinessTotals = can.viewAccountsSummary(user);
  // Money for the phone strip, without the currency code so four figures fit.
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

  const tabLabel: Record<Segment, string> = { all: "All", today: "Today", month: "This month", open: "Open" };
  const segmentCounts: Record<Segment, number> = { all: segCountAll, today: segCountToday, month: segCountMonth, open: segCountOpen };
  const statusLabel = (status: string) => plainCode(status);

  // One quiet menu per row, used by the desktop table and the phone card.
  const renderSaleActions = (s: (typeof sales)[number]) => (
    <RowActionsMenu label={`Actions for ${s.saleNumber}`} size="compact">
      <ContactMenuItems phone={s.client?.phone} email={s.client?.email} />
      {s.client?.phone || s.client?.email ? <MenuSection label="This sale" /> : null}
      <div className="py-1 text-left">
        <MenuActionLink href={`/pos/${linkRef(s.saleNumber, s.id)}`} icon="open">Open</MenuActionLink>
        {s._count.payments > 0 ? <MenuActionLink href={`/api/sales/${s.id}/receipt?download=1`} external icon="receipt" tone="accent">Download receipt</MenuActionLink> : null}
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

  function sortHref(next: string) {
    const params = new URLSearchParams();
    if (segment !== "all") params.set("period", segment);
    if (q) params.set("q", q);
    if (next !== "newest") params.set("sort", next);
    const query = params.toString();
    return query ? `/pos?${query}` : "/pos";
  }
  const quietButton =
    "rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  // The order of the list: shown beside the search on a laptop, under it on a phone.
  const sortForm = (
    <form method="GET" action="/pos" className="flex items-center gap-1.5">
      {segment !== "all" ? <input type="hidden" name="period" value={segment} /> : null}
      {q ? <input type="hidden" name="q" value={q} /> : null}
      <select name="sort" aria-label="Sort by" defaultValue={sort} className="h-9 rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50">
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
        <option value="highest">Highest first</option>
      </select>
      <button type="submit" className={quietButton}>Apply</button>
      {sort !== "newest" ? (
        <Link href={sortHref("newest")} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
      ) : null}
    </form>
  );

  return (
    <ListPageLayout headerNode={<FormErrorBanner message={posListError} />}>
      <StatCards
        columns={showBusinessTotals ? 4 : 2}
        cards={[
          {
            key: "today",
            label: "Sold today",
            value: formatMoneyCompact(kpiTodayTotal, currency),
            sub: `Received today ${formatMoneyCompact(receivedToday, currency)}`,
            muted: kpiTodayTotal === 0,
            active: segment === "today",
            href: segmentHref("today"),
          },
          ...(showBusinessTotals ? [{
            key: "month",
            label: "Sold this month",
            value: formatMoneyCompact(kpiMonthTotal, currency),
            muted: kpiMonthTotal === 0,
            active: segment === "month",
            href: segmentHref("month"),
          }] : []),
          {
            key: "count",
            label: "Sales this month",
            value: kpiMonthCount,
            muted: kpiMonthCount === 0,
          },
          ...(showBusinessTotals ? [{
            key: "avg",
            label: "A usual sale",
            value: formatMoneyCompact(kpiAvgSale, currency),
            muted: kpiAvgSale === 0,
          }] : []),
        ]}
      />

      {/* The cards show on a laptop only; a phone gets the same figures in one strip. */}
      <div className={`grid ${showBusinessTotals ? "grid-cols-4" : "grid-cols-2"} divide-x divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] lg:hidden`}>
        {(showBusinessTotals ? [
          { label: "Sold today", value: compactAmount(kpiTodayTotal) },
          { label: "This month", value: compactAmount(kpiMonthTotal) },
          { label: "Sales", value: String(kpiMonthCount) },
          { label: "Usual sale", value: compactAmount(kpiAvgSale) },
        ] : [
          { label: "Sold today", value: compactAmount(kpiTodayTotal) },
          { label: "Sales this month", value: String(kpiMonthCount) },
        ]).map(({ label, value }) => (
          <div key={label} className="min-w-0 px-1.5 py-3 text-center">
            <p className="truncate text-[1.0625rem] font-black leading-none tabular-nums text-[var(--ink)]">{value}</p>
            <p className="mt-1 truncate text-[0.6875rem] text-[var(--ink-muted)]">{label}</p>
          </div>
        ))}
      </div>

      <DocListToolbar
        action="/pos"
        q={q}
        hidden={{
          period: segment !== "all" ? segment : "",
          sort: sort !== "newest" ? sort : "",
        }}
        clearHref={filterHref(segment, "")}
        label="Search sales"
        placeholder="Search sale number, customer or note"
        phonePlaceholder="Search sales"
        navLabel="Filter sales"
        tabs={SEGMENTS.map((seg) => ({
          key: seg,
          label: tabLabel[seg],
          href: segmentHref(seg),
          active: segment === seg,
          count: segmentCounts[seg],
        }))}
        extra={sortForm}
        primary={
          <div className="flex items-center gap-2">
            {canFollow("/pos/till", user) ? <Link href="/pos/till" className="rounded-[10px] border border-[var(--line)] px-3.5 py-1.5 text-sm font-semibold text-[var(--ink)] hover:border-[var(--accent)]/50">Till count</Link> : null}
            <form action={createSaleAction}>
              <SubmitButton size="sm" pendingLabel="Creating…" className="rounded-[10px] px-3.5 font-semibold">New sale</SubmitButton>
            </form>
          </div>
        }
        phonePrimary={
          <form action={createSaleAction} className="shrink-0">
            <SubmitButton size="md" pendingLabel="Creating…" className="rounded-xl font-semibold">New sale</SubmitButton>
          </form>
        }
      />
      {/* The toolbar shows the sort on a laptop only; a phone gets it here. */}
      <div className="flex flex-wrap items-center gap-2 lg:hidden">{sortForm}{canFollow("/pos/till", user) ? <Link href="/pos/till" className="text-sm font-semibold text-[var(--accent)]">Till count</Link> : null}</div>

      <DataTable stickyHeader
        rows={sales}
        getRowKey={(s) => s.id}
        empty={
          hasSaleFilters ? (
            <>No sales match. <Link href="/pos" className="text-[var(--accent)] hover:underline">Show all sales</Link></>
          ) : (
            "No sales yet."
          )
        }
        renderMobileCard={(s) => {
          const cur = normalizeCurrency(s.currency, "UGX");
          const balance = documentOwed(s, currency).doc.owed;
          return (
            <div className="px-4 py-3">
              <div className="flex items-center gap-3">
                <Link href={`/pos/${linkRef(s.saleNumber, s.id)}`} className="shrink-0">
                  <div className={`flex h-11 w-11 items-center justify-center rounded-xl text-sm font-black ${
                    s.status === "PAID" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : s.status === "VOID" ? "bg-red-500/15 text-red-600 dark:text-red-400"
                    : "bg-[var(--accent)]/15 text-[var(--accent)]"
                  }`}>
                    {(saleCustomerName(s)[0] ?? "W").toUpperCase()}
                  </div>
                </Link>
                <Link href={`/pos/${linkRef(s.saleNumber, s.id)}`} className="min-w-0 flex-1 active:opacity-70">
                  <p className="line-clamp-2 font-bold text-[var(--ink)]">{saleCustomerName(s)}</p>
                  {/* The number has a line to itself: sharing one with the
                      date and cashier broke it over three lines. */}
                  <p className="mono mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">{docNo(s.saleNumber)}</p>
                  <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">
                    {formatEATDate(s.createdAt)}
                    {s.createdBy ? <>, {s.createdBy.name}</> : null}
                  </p>
                </Link>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <p className="text-[0.875rem] font-black tabular-nums whitespace-nowrap text-[var(--ink)]">{formatMoneyCompact(s.totalAmount, cur)}</p>
                  {balance > 0 && s.status !== "VOID" ? (
                    <span className="text-[0.75rem] font-semibold text-amber-600 dark:text-amber-400">{formatMoneyCompact(balance, cur)} to pay</span>
                  ) : (
                    <StatusBadge tone={saleStatusTone(s.status)}>{statusLabel(s.status)}</StatusBadge>
                  )}
                </div>
                {/* Actions stay reachable on a phone, behind one quiet menu. */}
                <div className="shrink-0">{renderSaleActions(s)}</div>
              </div>
              {/* Outside the row link, so a tap dials instead of opening the sale. */}
              {s.client?.phone ? (
                <div className="mt-1 pl-14">
                  <PhoneLinks phone={s.client.phone} />
                </div>
              ) : null}
            </div>
          );
        }}
        columns={[
          {
            key: "customer",
            header: "Customer",
            cell: (s) => (
              <div className="min-w-0">
                <Link href={`/pos/${linkRef(s.saleNumber, s.id)}`} className="block min-w-0">
                  <span className="block max-w-[16rem] truncate font-semibold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">
                    {saleCustomerName(s)}
                  </span>
                  <span className="mono block max-w-[16rem] truncate text-[0.75rem] text-[var(--ink-muted)]" title={s.saleNumber}>
                    {docNo(s.saleNumber)}
                  </span>
                </Link>
                {s.client?.phone ? <PhoneLinks phone={s.client.phone} /> : null}
              </div>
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
            header: "Sold by",
            headerClassName: "hidden xl:table-cell",
            className: "hidden text-[0.75rem] text-[var(--ink-muted)] xl:table-cell",
            cell: (s) => s.createdBy?.name ?? <span className="opacity-30">—</span>,
          },
          {
            key: "total",
            header: "Total",
            align: "right",
            className: "whitespace-nowrap font-semibold tabular-nums",
            cell: (s) => (
              <>
                {formatMoneyCompact(s.totalAmount, normalizeCurrency(s.currency, "UGX"))}
                <NeedsRateNote row={s} baseCurrency={currency} />
              </>
            ),
          },
          {
            key: "balance",
            header: "Still to pay",
            align: "right",
            className: "whitespace-nowrap tabular-nums",
            cell: (s) => {
              const cur = normalizeCurrency(s.currency, "UGX");
              const balance = documentOwed(s, currency).doc.owed;
              if (s.status === "VOID") return <span className="text-[0.75rem] text-[var(--ink-muted)]/40">—</span>;
              return balance > 0
                ? <span className="font-semibold text-amber-600 dark:text-amber-400">{formatMoneyCompact(balance, cur)}</span>
                : <span className="text-[var(--ink-muted)]">Paid up</span>;
            },
          },
          { key: "status", header: "Status", cell: (s) => <StatusBadge tone={saleStatusTone(s.status)}>{statusLabel(s.status)}</StatusBadge> },
        ]}
        actions={renderSaleActions}
      />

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

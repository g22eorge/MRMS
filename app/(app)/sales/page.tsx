// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { linkRef, shortId } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import { startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Prisma, LeadStatus, LeadSource } from "@prisma/client";
import { getCurrentUserRole } from "@/lib/session";

import { can } from "@/lib/permissions";
import { canOpenPage, ownSalesWorkOnly } from "@/lib/nav/page-access";
import { prisma } from "@/lib/prisma";
import { formatEATDate } from "@/lib/date-eat";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { loadOrgBaseCurrency } from "@/app/(app)/dashboard/sections/data";
import { RowActionsMenu, MenuActionLink, MenuActionButton, MenuSection } from "@/components/shared/RowActionsMenu";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { Button, buttonClasses } from "@/components/ui/Button";
import { DisclosureProvider, DisclosureTrigger, DisclosurePanel, DisclosureClose } from "@/components/shared/DisclosureRegion";
import { PAGE_SIZE, parsePage, parsePageSize, paginationView, pageHrefBuilder, sizeHrefBuilder } from "@/lib/pagination";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { createLead, advanceLeadStageAction, importLeadsAction } from "./actions";
import { ImportForm } from "@/components/settings/ImportForm";
import { FoldSection } from "@/components/shared/FoldSection";
import { lostReasonBreakdown, sourceBreakdown } from "@/lib/leads/breakdown";
import { LEAD_SOURCE_LABEL } from "@/lib/campaigns/audience-rules";
import { clientDisplayName } from "@/lib/client-name";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { icontains } from "@/lib/db/search";
import { StatusSelect } from "@/components/shared/StatusFilter";
import { OPEN_LEAD_STATUSES, leadScore, leadTemperature } from "@/lib/leads/score";
const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  PROPOSAL_SENT: "Proposal Sent",
  WON: "Won",
  LOST: "Lost",
  STALE: "Stale",
};

/** Shorter labels for the tight mobile chip grid. */
const LEAD_STATUS_SHORT: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  PROPOSAL_SENT: "Proposal",
  WON: "Won",
  LOST: "Lost",
  STALE: "Stale",
};

const LEAD_STATUS_TONES: Record<string, BadgeTone> = {
  NEW:           "info",
  CONTACTED:     "purple",
  QUALIFIED:     "warning",
  PROPOSAL_SENT: "orange",
  WON:           "success",
  LOST:          "danger",
  STALE:         "neutral",
};

/** Avatar tint per stage — mirrors the clients list tile. */
const LEAD_TILE_TONES: Record<string, string> = {
  NEW:           "bg-sky-500/15 text-sky-600",
  CONTACTED:     "bg-slate-500/15 text-slate-600",
  QUALIFIED:     "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  PROPOSAL_SENT: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  WON:           "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  LOST:          "bg-red-500/15 text-red-600",
  STALE:         "bg-[var(--panel-strong)] text-[var(--ink-muted)]",
};

const QUOTATION_STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT:    "neutral",
  SENT:     "info",
  ACCEPTED: "success",
  REJECTED: "danger",
  EXPIRED:  "slate",
};

/** Weighted-forecast probability per active stage. */
const STAGE_PROBABILITY: Record<string, number> = {
  NEW: 0.10, CONTACTED: 0.25, QUALIFIED: 0.40, PROPOSAL_SENT: 0.65, WON: 1.0,
};

const NEXT_STAGE: Partial<Record<LeadStatus, LeadStatus>> = {
  NEW: "CONTACTED", CONTACTED: "QUALIFIED",
  QUALIFIED: "PROPOSAL_SENT", PROPOSAL_SENT: "WON",
};

const LOST_REASONS = ["Price too high", "Chose competitor", "No budget", "Bad timing", "Unreachable", "Other"];

const TERMINAL_STATUSES: LeadStatus[] = ["WON", "LOST", "STALE"];

const LEAD_TEMPLATE = "data:text/csv;charset=utf-8," + encodeURIComponent("Name,Phone,Email,Company,Interest,Source,Value,Notes\nJane Akello,0772123456,jane@example.com,Akello Traders,Laptop screen,Referral,450000,Call after 5pm\n");

type SearchParams = {
  tab?: string;
  status?: string;
  overdue?: string;
  q?: string;
  createError?: string;
  page?: string;
  size?: string;
};

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user } = await getCurrentUserRole();

  if (!canOpenPage("/sales", user)) {
    redirect("/dashboard");
  }
  if (!user.orgId) {
    redirect("/dashboard");
  }

  const filters = await searchParams;
  const activeTab    = filters.tab === "quotations" ? "quotations" : "leads";
  const overdueOnly  = filters.overdue === "1";
  const statusFilter = overdueOnly ? undefined : (filters.status as LeadStatus | undefined);
  const searchQ      = (filters.q ?? "").trim();
  const page         = parsePage(filters.page);
  const pageSize     = parsePageSize(filters.size);
  const currency     = await loadOrgBaseCurrency(user.orgId);

  const now = new Date();
  const tz = await loadOrgZone(user.orgId);
  const thisMonthStart = startOfMonthIn(now, tz);

  const onlyOwn = ownSalesWorkOnly(user);
  const ownLeadAccess: Prisma.LeadWhereInput = onlyOwn
    ? { OR: [{ assignedToId: user.id }, { createdById: user.id }] }
    : {};

  const quotationWhere: Prisma.QuotationWhereInput = {
    orgId: user.orgId,
    ...(!can.viewAllSales(user) ? { createdById: user.id } : {}),
    ...(searchQ
      ? {
          OR: [
            { quoteNumber: icontains(searchQ) },
            { lead:   { fullName: icontains(searchQ) } },
            { client: { OR: [{ fullName: icontains(searchQ) }, { organization: icontains(searchQ) }] } },
          ],
        }
      : {}),
  };

  const overdueLeadFilter: Prisma.LeadWhereInput = {
    status: { notIn: TERMINAL_STATUSES },
    followUpAt: { lte: now },
  };

  const leadsWhere: Prisma.LeadWhereInput = {
    orgId: user.orgId,
    ...ownLeadAccess,
    ...(overdueOnly ? overdueLeadFilter : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(searchQ
      ? {
          OR: [
            { fullName: icontains(searchQ) },
            { phone:    icontains(searchQ) },
            { organization: icontains(searchQ) },
          ],
        }
      : {}),
  };

  const activeLeadsWhere: Prisma.LeadWhereInput = {
    orgId: user.orgId,
    ...ownLeadAccess,
    status: { notIn: TERMINAL_STATUSES },
  };

  const [
    leads,
    quotations,
    leadCounts,
    pipelineStats,
    stageValueGroups,
    wonThisMonth,
    quotationStats,
    acceptedQuoteStats,
    followupsDue,
    leadsTotal,
    quotationsTotal,
    sourceCounts,
    lostCounts,
  ] = await Promise.all([
    activeTab === "leads"
      ? prisma.lead.findMany({
          where: leadsWhere,
          include: {
            assignedTo: { select: { id: true, name: true } },
            // The latest entry only: when the lead was last touched.
            activities: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
          },
          orderBy: { updatedAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }).catch(() => [])
      : Promise.resolve([]),

    activeTab === "quotations"
      ? prisma.quotation.findMany({
          where: quotationWhere,
          include: {
            lead:   { select: { id: true, fullName: true } },
            client: { select: { id: true, fullName: true, organization: true } },
          },
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }).catch(() => [])
      : Promise.resolve([]),

    prisma.lead
      .groupBy({
        by: ["status"],
        where: { orgId: user.orgId, ...ownLeadAccess },
        _count: true,
      })
      .catch(() => []),

    // Pipeline value — active leads only
    prisma.lead.aggregate({
      where: { ...activeLeadsWhere, estimatedValue: { not: null } },
      _sum:   { estimatedValue: true },
      _count: true,
    }).catch(() => ({ _sum: { estimatedValue: 0 }, _count: 0 })),

    // Value per stage — feeds the weighted forecast
    prisma.lead.groupBy({
      by: ["status"],
      where: { orgId: user.orgId, ...ownLeadAccess, estimatedValue: { not: null } },
      _sum: { estimatedValue: true },
    }).catch(() => []),

    prisma.lead.count({
      where: {
        orgId: user.orgId,
        ...ownLeadAccess,
        status: "WON",
        updatedAt: { gte: thisMonthStart },
      },
    }).catch(() => 0),

    prisma.quotation.aggregate({
      where: { orgId: user.orgId, ...(!can.viewAllSales(user) ? { createdById: user.id } : {}) },
      _sum:   { totalAmount: true },
      _count: true,
    }).catch(() => ({ _sum: { totalAmount: 0 }, _count: 0 })),

    prisma.quotation.aggregate({
      where: {
        orgId: user.orgId,
        ...(!can.viewAllSales(user) ? { createdById: user.id } : {}),
        status: "ACCEPTED",
      },
      _sum:   { totalAmount: true },
      _count: true,
    }).catch(() => ({ _sum: { totalAmount: 0 }, _count: 0 })),

    // Follow-ups overdue or due today
    prisma.lead.count({
      where: { orgId: user.orgId, ...ownLeadAccess, ...overdueLeadFilter },
    }).catch(() => 0),

    activeTab === "leads"
      ? prisma.lead.count({ where: leadsWhere }).catch(() => 0)
      : Promise.resolve(0),

    activeTab === "quotations"
      ? prisma.quotation.count({ where: quotationWhere }).catch(() => 0)
      : Promise.resolve(0),

    // Which sources win, and why leads are lost: counts only, no rows.
    activeTab === "leads"
      ? prisma.lead.groupBy({ by: ["source", "status"], where: { orgId: user.orgId, ...ownLeadAccess }, _count: true }).catch(() => [])
      : Promise.resolve([]),
    activeTab === "leads"
      ? prisma.lead.groupBy({ by: ["lostReason"], where: { orgId: user.orgId, ...ownLeadAccess, status: "LOST" }, _count: true }).catch(() => [])
      : Promise.resolve([]),
  ]);

  const sourceRows = sourceBreakdown(
    (sourceCounts as Array<{ source: LeadSource; status: LeadStatus; _count: number }>).map((r) => ({ source: r.source, status: r.status, count: r._count })),
  );
  const lostRows = lostReasonBreakdown(
    (lostCounts as Array<{ lostReason: string | null; _count: number }>).map((r) => ({ reason: r.lostReason, count: r._count })),
  );

  // ── KPIs ────────────────────────────────────────────────────────────────
  const statusCounts: Partial<Record<LeadStatus, number>> = {};
  for (const row of leadCounts as Array<{ status: LeadStatus; _count: number }>) {
    statusCounts[row.status] = row._count;
  }
  const totalLeads = Object.values(statusCounts).reduce((a, b) => a + (b ?? 0), 0);
  const conversionRate = totalLeads > 0 ? Math.round(((statusCounts["WON"] ?? 0) / totalLeads) * 100) : 0;

  const pipelineValue  = pipelineStats._sum.estimatedValue ?? 0;
  // Every open lead, priced or not: the tile said "0 open leads" beside a
  // list of leads that had no estimated value yet.
  const activePipeline = OPEN_LEAD_STATUSES.reduce((n, s) => n + (statusCounts[s] ?? 0), 0);
  const quoteCount     = (quotationStats as { _count: number })._count;
  const quoteTotal     = quotationStats._sum.totalAmount ?? 0;
  const acceptedTotal  = acceptedQuoteStats._sum.totalAmount ?? 0;
  const acceptanceRate = quoteCount > 0
    ? Math.round(((acceptedQuoteStats as { _count: number })._count / quoteCount) * 100)
    : 0;

  let forecastedRevenue = 0;
  for (const row of stageValueGroups as Array<{ status: string; _sum: { estimatedValue: number | null } }>) {
    forecastedRevenue += (row._sum.estimatedValue ?? 0) * (STAGE_PROBABILITY[row.status] ?? 0);
  }

  const listTotal = activeTab === "leads" ? leadsTotal : quotationsTotal;
  const listUnit = activeTab === "leads" ? "leads" : "quotations";
  const pageView = paginationView(page, listTotal, pageSize);
  const listFilters = {
    tab: activeTab,
    status: statusFilter ?? "",
    overdue: overdueOnly ? "1" : "",
    q: searchQ,
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const listHref = pageHrefBuilder("/sales", listFilters);
  const listSizeHref = sizeHrefBuilder("/sales", listFilters);

  const hasLeadFilters = Boolean(searchQ) || Boolean(statusFilter) || overdueOnly;

  // Org users for the assign-to dropdown
  const orgUsers = can.viewAllSales(user)
    ? await prisma.user.findMany({
        where: { orgId: user.orgId, isActive: true },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }).catch(() => [])
    : [];

  async function createLeadAction(formData: FormData) {
    "use server";
    const rawSource = String(formData.get("source") ?? "WALK_IN");
    const validSources: LeadSource[] = ["WALK_IN", "REFERRAL", "PHONE", "SOCIAL_MEDIA", "WEBSITE", "OTHER"];
    const source = validSources.includes(rawSource as LeadSource) ? (rawSource as LeadSource) : "WALK_IN";
    const followUpRaw = String(formData.get("followUpAt") ?? "");
    try {
      await createLead({
        fullName:       String(formData.get("fullName") ?? ""),
        phone:          String(formData.get("phone") ?? ""),
        email:          String(formData.get("email") ?? "") || undefined,
        organization:   String(formData.get("organization") ?? "") || undefined,
        interest:       String(formData.get("interest") ?? "") || undefined,
        source,
        notes:          String(formData.get("notes") ?? "") || undefined,
        estimatedValue: formData.get("estimatedValue") ? Number(formData.get("estimatedValue")) : undefined,
        assignedToId:   String(formData.get("assignedToId") ?? "") || undefined,
        followUpAt:     followUpRaw || undefined,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to create lead";
      redirect(`/sales?tab=leads&createError=${encodeURIComponent(msg)}&failed=${encodeURIComponent(msg)}`);
    }
    // Say so. A save that repaints the page in silence is indistinguishable
    // from one that was dropped, which is why people tap the button twice.
    redirect(`/sales?tab=leads&saved=${encodeURIComponent("Lead created")}`);
  }

  // ── Hrefs ───────────────────────────────────────────────────────────────
  function href(next: { tab?: "leads" | "quotations"; status?: LeadStatus | null; overdue?: boolean; q?: string }) {
    const tab = next.tab ?? activeTab;
    const status = next.status === undefined ? statusFilter : next.status;
    const overdue = next.overdue === undefined ? overdueOnly : next.overdue;
    const q = next.q === undefined ? searchQ : next.q;
    const params = new URLSearchParams();
    if (tab === "quotations") params.set("tab", "quotations");
    if (tab === "leads") {
      if (overdue) params.set("overdue", "1");
      else if (status) params.set("status", status);
    }
    if (q) params.set("q", q);
    const query = params.toString();
    return query ? `/sales?${query}` : "/sales";
  }

  const compactAmount = (value: number) => formatMoneyCompact(value, currency).replace(`${currency} `, "");
  const field =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none transition placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";

  const statusChips: Array<{ key: string; short: string; long: string; count: number; url: string; active: boolean }> = [
    {
      key: "all",
      short: "All",
      long: `${totalLeads} all`,
      count: totalLeads,
      url: href({ tab: "leads", status: null, overdue: false }),
      active: !statusFilter && !overdueOnly,
    },
    {
      key: "overdue",
      short: "Due",
      long: `${followupsDue} due`,
      count: followupsDue,
      url: href({ tab: "leads", status: null, overdue: true }),
      active: overdueOnly,
    },
    ...(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map((s) => ({
      key: s,
      short: LEAD_STATUS_SHORT[s],
      long: `${statusCounts[s] ?? 0} ${LEAD_STATUS_LABELS[s].toLowerCase()}`,
      count: statusCounts[s] ?? 0,
      url: href({ tab: "leads", status: s, overdue: false }),
      active: statusFilter === s,
    })),
  ];

  // Leads open the on-page create form via client state; quotations still route
  // to a dedicated new-quotation page.
  const canNewLead = activeTab === "leads" && can.createLeads(user);
  const newQuotationUrl =
    activeTab === "quotations" && can.createQuotations(user) ? "/sales/quotations/new" : null;

  const tabs = [
    { key: "leads" as const, label: "Leads", count: totalLeads },
    ...(can.createQuotations(user) ? [{ key: "quotations" as const, label: "Quotations", count: quoteCount }] : []),
  ];

  const leadsShownValue = leads.reduce((s, l) => s + (l.estimatedValue ?? 0), 0);

  // Named so the quotation actions are reachable in the table AND the mobile card.
  const renderQuotationActions = (q: (typeof quotations)[number]) => (
    <RowActionsMenu label={`Quotation ${q.quoteNumber}`} size="compact">
      <MenuActionLink href={`/sales/quotations/${linkRef(q.quoteNumber, q.id)}`} icon="open">Open quotation</MenuActionLink>
      <MenuActionLink href={`/api/quotations/${q.id}`} icon="download">Download PDF</MenuActionLink>
      {q.client ? (
        <MenuActionLink href={`/clients/${shortId(q.client.id)}`} icon="open">Open client</MenuActionLink>
      ) : q.lead ? (
        <MenuActionLink href={`/sales/leads/${shortId(q.lead.id)}`} icon="open">Open lead</MenuActionLink>
      ) : null}
    </RowActionsMenu>
  );

  // Desktop underline tabs (the Jobs list pattern).
  const tabClass = (active: boolean) =>
    `relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
      active
        ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
    }`;
  const tabCount = (n: number, active: boolean) =>
    n > 0 ? <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>{n}</span> : null;
  // Lost and Stale are rarely browsed, so they sit under "More".
  const RARE_STAGES = ["LOST", "STALE"];
  const mainStageChips = statusChips.filter((c) => c.key !== "overdue" && !RARE_STAGES.includes(c.key));
  const rareStageChips = statusChips.filter((c) => RARE_STAGES.includes(c.key));
  const dueChip = statusChips.find((c) => c.key === "overdue");
  const rareActive = rareStageChips.find((c) => c.active);

  return (
    <DisclosureProvider defaultOpen={Boolean(filters.createError)}>
    <ListPageLayout
      headerNode={
        <>
          {/* ══ MOBILE HEADER ══ */}
          <div className="space-y-3 lg:hidden">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-[1.375rem] font-black text-[var(--ink)]">Sales</h1>
                <p className="text-[0.8125rem] text-[var(--ink-muted)]">
                  {totalLeads} {totalLeads === 1 ? "lead" : "leads"} · {quoteCount} {quoteCount === 1 ? "quotation" : "quotations"} · amounts in {currency}
                </p>
              </div>
              {canNewLead ? (
                <DisclosureTrigger
                  className={buttonClasses("primary", "md", { className: "rounded-xl font-bold" })}
                  label="+ New Lead"
                  openLabel="Close"
                />
              ) : newQuotationUrl ? (
                <Button href={newQuotationUrl} size="md" className="rounded-xl font-bold">+ New Quotation</Button>
              ) : null}
            </div>

            {/* Compact 4-number stat row */}
            <div className="grid grid-cols-4 divide-x divide-[var(--line)] overflow-hidden xl:overflow-clip rounded-xl border border-[var(--line)]">
              {([
                { label: "Pipeline", value: compactAmount(pipelineValue) },
                { label: "Won", value: String(wonThisMonth) },
                { label: "Forecast", value: compactAmount(forecastedRevenue) },
                { label: "Due", value: String(followupsDue) },
              ] as const).map(({ label, value }) => (
                <div key={label} className="min-w-0 px-1.5 py-3 text-center">
                  <p className="truncate text-[1.0625rem] font-black leading-none tabular-nums text-[var(--ink)]">{value}</p>
                  <p className="mt-1 text-[0.6875rem] text-[var(--ink-muted)]">{label}</p>
                </div>
              ))}
            </div>

            {/* Tab switch */}
            {tabs.length > 1 ? (
              <div className="grid grid-cols-2 gap-1.5">
                {tabs.map((t) => (
                  <Link
                    key={t.key}
                    href={href({ tab: t.key, status: null, overdue: false })}
                    className={`rounded-full py-1.5 text-center text-[0.75rem] font-bold transition ${
                      activeTab === t.key
                        ? "bg-[var(--accent)] text-black"
                        : "border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]"
                    }`}
                  >
                    {t.label} {t.count}
                  </Link>
                ))}
              </div>
            ) : null}

            {/* Stage chips (leads only) */}
            {activeTab === "leads" ? (
              <StatusSelect
                label="Show"
                className="w-full"
                active={statusChips.find((c) => c.active)?.key ?? null}
                options={statusChips.map((c) => ({ key: c.key, href: c.url, label: c.count > 0 ? `${c.short} (${c.count})` : c.short }))}
              />
            ) : null}

            {/* Search */}
            <form method="GET">
              {activeTab === "quotations" ? <input type="hidden" name="tab" value="quotations" /> : null}
              {overdueOnly ? <input type="hidden" name="overdue" value="1" /> : null}
              {statusFilter ? <input type="hidden" name="status" value={statusFilter} /> : null}
              <div className="relative">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]/50" aria-hidden>
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input
                  name="q" aria-label="Search"
                  defaultValue={searchQ}
                  placeholder={activeTab === "leads" ? "Name, phone or organization..." : "Quote number or name..."}
                  className="h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-4 text-[0.8125rem] outline-none placeholder:text-[var(--ink-muted)]/50 focus:border-[var(--accent)]/60 focus:ring-2 focus:ring-[var(--accent)]/14"
                />
                {searchQ ? (
                  <Link href={href({ q: "" })} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]/50">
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
        columns={4}
        cards={[
          {
            key: "pipeline",
            label: "Active pipeline",
            value: formatMoneyCompact(pipelineValue, currency),
            sub: `${activePipeline} open lead${activePipeline !== 1 ? "s" : ""}`,
            muted: pipelineValue === 0,
          },
          {
            key: "won",
            label: "Won this month",
            value: wonThisMonth,
            sub: `${conversionRate}% conversion`,
            muted: wonThisMonth === 0,
          },
          {
            key: "forecast",
            label: "Weighted forecast",
            value: formatMoneyCompact(forecastedRevenue, currency),
            sub: "stage-weighted pipeline",
            muted: forecastedRevenue === 0,
          },
          {
            key: "followups",
            label: "Follow-ups due",
            value: followupsDue,
            sub: followupsDue > 0 ? "click to filter" : "all clear",
            tone: "warn",
            muted: followupsDue === 0,
            active: overdueOnly,
            href: href({ tab: "leads", status: null, overdue: true }),
          },
        ]}
      />

      {/* ══ DESKTOP: toolbar (search, Leads/Quotations, primary) + stage tabs ══ */}
      <div className="dc-card hidden lg:block">
        <div className="flex items-center gap-2 px-3 pt-3">
          <form method="GET" action="/sales" className="relative w-full max-w-sm">
            {activeTab === "quotations" ? <input type="hidden" name="tab" value="quotations" /> : null}
            {overdueOnly ? <input type="hidden" name="overdue" value="1" /> : null}
            {statusFilter ? <input type="hidden" name="status" value={statusFilter} /> : null}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              name="q"
              defaultValue={searchQ}
              aria-label={activeTab === "leads" ? "Search leads" : "Search quotations"}
              placeholder={activeTab === "leads" ? "Search name, phone or organization" : "Search quote # or name"}
              className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
            />
          </form>
          {(activeTab === "leads" ? hasLeadFilters : Boolean(searchQ)) ? (
            <Link href={href({ status: null, overdue: false, q: "" })} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {activeTab === "quotations" && quoteCount > 0 ? (
              <p className="mr-2 text-[0.75rem] text-[var(--ink-muted)]">
                {formatMoneyCompact(quoteTotal, currency)} quoted · {formatMoneyCompact(acceptedTotal, currency)} accepted ({acceptanceRate}%)
              </p>
            ) : null}
            {tabs.length > 1 ? (
              <div className="flex items-center rounded-lg bg-[var(--panel-strong)] p-0.5">
                {tabs.map((t) => (
                  <Link
                    key={t.key}
                    href={href({ tab: t.key, status: null, overdue: false })}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[0.8125rem] font-semibold transition ${
                      activeTab === t.key ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {t.label} <span className="text-[0.6875rem] tabular-nums text-[var(--ink-muted)]">{t.count}</span>
                  </Link>
                ))}
              </div>
            ) : null}
            {canNewLead ? (
              <DisclosureTrigger
                className={buttonClasses("primary", "sm", { className: "rounded-[10px] px-3.5 font-semibold" })}
                label="+ New Lead"
                openLabel="Close"
              />
            ) : newQuotationUrl ? (
              <Button href={newQuotationUrl} size="sm" className="rounded-[10px] px-3.5 font-semibold">+ New Quotation</Button>
            ) : null}
          </div>
        </div>
        {activeTab === "leads" ? (
          <nav aria-label="Filter leads by stage" className="mt-2 flex flex-wrap items-center gap-x-0.5 border-b border-[var(--line)] px-2">
            {mainStageChips.map((c) => (
              <Link key={c.key} href={c.url} className={tabClass(c.active)}>
                {c.key === "all" ? "All" : c.short} {tabCount(c.count, c.active)}
              </Link>
            ))}
            {rareStageChips.length > 0 ? (
              <details className="group relative">
                <summary className={`${tabClass(Boolean(rareActive))} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                  {rareActive ? rareActive.short : "More"}
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="transition group-open:rotate-180"><path d="M5 7 1.5 3h7z" fill="currentColor" /></svg>
                </summary>
                <div className="absolute left-0 top-full z-20 mt-1 min-w-[11rem] rounded-xl border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg">
                  {rareStageChips.map((c) => (
                    <Link key={c.key} href={c.url} className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-[0.8125rem] hover:bg-[var(--panel-strong)] ${c.active ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                      {c.short}
                      <span className="tabular-nums">{c.count}</span>
                    </Link>
                  ))}
                </div>
              </details>
            ) : null}
            {dueChip ? (
              <>
                <span className="mx-1 h-4 w-px bg-[var(--line)]" aria-hidden="true" />
                <Link href={dueChip.url} className={`${tabClass(dueChip.active)} ${dueChip.active ? "" : "hover:!text-amber-500"}`}>
                  Follow-up due {dueChip.count > 0 ? <span className="rounded-full bg-amber-500/10 px-1.5 text-[0.6875rem] tabular-nums text-amber-600 dark:text-amber-400">{dueChip.count}</span> : null}
                </Link>
              </>
            ) : null}
          </nav>
        ) : (
          <div className="mt-3 border-b border-[var(--line)]" />
        )}
      </div>

      {/* ── New lead form ── */}
      {activeTab === "leads" && can.createLeads(user) ? (
        <DisclosurePanel>
        <div className="dc-card overflow-hidden xl:overflow-clip">
          <div className="border-b border-[var(--line)] px-4 py-2.5">
            <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]/70">New Lead</p>
          </div>
          {/*
            noValidate removed. It had been switching off the `required` markers
            two lines below, which have been on these fields all along — the form
            asked for a name and a phone, marked both with a *, and then let an
            empty one through to be refused by the server. Nothing here does its
            own client-side validation, which is the only reason to opt out.
          */}
          <form action={createLeadAction} className="p-3">
            {filters.createError ? (
              <p className="mb-2 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-400">
                {filters.createError}
              </p>
            ) : null}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Full name <span aria-hidden="true">*</span></span>
                <input name="fullName" required minLength={2} className={field} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Phone <span aria-hidden="true">*</span></span>
                <input name="phone" required minLength={3} className={field} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Email</span>
                <input name="email" type="email" className={field} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Company or organisation</span>
                <input name="organization" className={field} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">What they want</span>
                <input name="interest" className={field} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">What it could be worth ({currency})</span>
                <input name="estimatedValue" type="number" className={field} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">How they found us</span>
                <select name="source" className={field}>
                  <option value="WALK_IN">Walk-in</option>
                  <option value="REFERRAL">Referral</option>
                  <option value="PHONE">Phone</option>
                  <option value="SOCIAL_MEDIA">Social media</option>
                  <option value="WEBSITE">Website</option>
                  <option value="OTHER">Other</option>
                </select>
              </label>
              {orgUsers.length > 0 ? (
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Who follows up</span>
                  <select name="assignedToId" className={field}>
                    <option value="">Nobody yet</option>
                    {orgUsers.map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Follow up on</span>
                <input name="followUpAt" type="date" className={field} />
              </label>
              <label className="block sm:col-span-2 lg:col-span-3">
                <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Notes</span>
                <textarea name="notes" rows={2} className={field} />
              </label>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <SubmitButton size="sm" className="px-4 font-bold" pendingLabel="Saving…">Save lead</SubmitButton>
              <DisclosureClose className="text-xs font-medium text-[var(--ink-muted)] underline-offset-2 hover:underline">Cancel</DisclosureClose>
            </div>
          </form>
        </div>
        </DisclosurePanel>
      ) : null}

      {/* ── Leads ── */}
      {activeTab === "leads" ? (
        leads.length === 0 ? (
          <div className="dc-card flex flex-col items-center gap-2 px-6 py-14 text-center">
            <svg viewBox="0 0 40 40" fill="none" className="h-10 w-10 opacity-20" aria-hidden="true">
              <circle cx="20" cy="14" r="7" stroke="currentColor" strokeWidth="2"/>
              <path d="M6 36c0-7.732 6.268-14 14-14s14 6.268 14 14" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
            <p className="text-sm font-medium text-[var(--ink-muted)]">No leads match this view</p>
            {hasLeadFilters ? (
              <Link href={href({ status: null, overdue: false, q: "" })} className="text-xs text-[var(--accent)] hover:underline">Clear filters</Link>
            ) : null}
          </div>
        ) : (
          <div className="dc-card overflow-hidden xl:overflow-clip">
            <DataTable stickyHeader
              frameless
              rows={leads}
              getRowKey={(lead) => lead.id}
              renderMobileCard={(lead) => {
                const isOverdue = lead.followUpAt != null && lead.followUpAt <= now && !TERMINAL_STATUSES.includes(lead.status);
                return (
                  <div className="flex items-center gap-3 px-4 py-3">
                    <Link href={`/sales/leads/${shortId(lead.id)}`} className="shrink-0">
                      <div className={`flex h-11 w-11 items-center justify-center rounded-xl font-black ${LEAD_TILE_TONES[lead.status] ?? LEAD_TILE_TONES.STALE}`}>
                        {lead.fullName[0]?.toUpperCase() ?? "?"}
                      </div>
                    </Link>
                    <Link href={`/sales/leads/${shortId(lead.id)}`} className="min-w-0 flex-1 active:opacity-70">
                      <p className="truncate font-bold text-[var(--ink)]">{lead.fullName}</p>
                      <p className="mt-0.5 truncate text-[var(--ink-muted)]">
                        {lead.phone}
                        {lead.organization ? <> · {lead.organization}</> : null}
                        {lead.assignedTo ? <> · {lead.assignedTo.name}</> : null}
                      </p>
                    </Link>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <div className="flex flex-col items-end gap-1">
                        {lead.estimatedValue != null ? (
                          <p className="font-black tabular-nums text-[var(--ink)]">{formatMoneyCompact(lead.estimatedValue, currency)}</p>
                        ) : null}
                        {isOverdue ? (
                          <span className="text-[0.75rem] font-semibold text-amber-600 dark:text-amber-400">
                            {Math.floor((now.getTime() - new Date(lead.followUpAt!).getTime()) / 86400000)}d overdue
                          </span>
                        ) : (
                          <StatusBadge tone={toneFor(LEAD_STATUS_TONES, lead.status)}>{LEAD_STATUS_LABELS[lead.status]}</StatusBadge>
                        )}
                      </div>
                      {!TERMINAL_STATUSES.includes(lead.status) ? (
                        <RowActionsMenu label={`Lead actions for ${lead.fullName}`} size="compact">
                          <div className="py-1 text-left">
                            <MenuActionLink href={`/sales/leads/${shortId(lead.id)}`} icon="open">Open Lead</MenuActionLink>
                            {NEXT_STAGE[lead.status as LeadStatus] ? (
                              <form action={advanceLeadStageAction}>
                                <input type="hidden" name="leadId" value={lead.id} />
                                <input type="hidden" name="newStatus" value={NEXT_STAGE[lead.status as LeadStatus]!} />
                                <MenuActionButton icon="save" tone="accent">
                                  Advance to {LEAD_STATUS_LABELS[NEXT_STAGE[lead.status as LeadStatus]!]}
                                </MenuActionButton>
                              </form>
                            ) : null}
                          </div>
                          <MenuSection label="Mark Lost" />
                          <div className="w-56 p-3 pt-2 text-left">
                            <form action={advanceLeadStageAction} className="space-y-1.5">
                              <input type="hidden" name="leadId" value={lead.id} />
                              <input type="hidden" name="newStatus" value="LOST" />
                              <select name="lostReason" aria-label="Lost reason" className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.75rem] outline-none">
                                <option value="">Select reason</option>
                                {LOST_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                              </select>
                              <MenuActionButton icon="close" tone="danger" className="bg-red-500/8">Confirm Lost</MenuActionButton>
                            </form>
                          </div>
                        </RowActionsMenu>
                      ) : null}
                    </div>
                  </div>
                );
              }}
              columns={[
                {
                  key: "name",
                  header: "Lead",
                  cell: (lead) => (
                    <div className="flex items-center gap-3">
                      <Link href={`/sales/leads/${shortId(lead.id)}`} className="shrink-0">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--panel-strong)] font-black text-[var(--ink-muted)]">
                          {lead.fullName[0]?.toUpperCase() ?? "?"}
                        </div>
                      </Link>
                      <div className="min-w-0">
                        <Link href={`/sales/leads/${shortId(lead.id)}`} className="block truncate font-semibold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">
                          {lead.fullName}
                        </Link>
                        <p className="truncate text-[0.75rem] text-[var(--ink-muted)]">
                          {lead.phone}
                          {lead.organization ? <> · {lead.organization}</> : null}
                        </p>
                      </div>
                    </div>
                  ),
                },
                {
                  key: "status",
                  header: "Stage",
                  cell: (lead) => (
                    <StatusBadge tone={toneFor(LEAD_STATUS_TONES, lead.status)}>{LEAD_STATUS_LABELS[lead.status]}</StatusBadge>
                  ),
                },
                {
                  key: "interest",
                  header: "Interest",
                  headerClassName: "hidden lg:table-cell",
                  className: "hidden whitespace-nowrap text-[0.75rem] lg:table-cell",
                  cell: (lead) => {
                    if (TERMINAL_STATUSES.includes(lead.status)) return <span className="opacity-30">—</span>;
                    const heat = leadTemperature(leadScore({ status: lead.status, estimatedValue: lead.estimatedValue, lastTouchAt: lead.activities[0]?.createdAt ?? lead.createdAt, followUpAt: lead.followUpAt }, now));
                    return <StatusBadge tone={heat === "Hot" ? "danger" : heat === "Warm" ? "warning" : "neutral"}>{heat}</StatusBadge>;
                  },
                },
                {
                  key: "assignedTo",
                  header: "Assigned",
                  headerClassName: "hidden xl:table-cell",
                  className: "hidden text-[0.75rem] text-[var(--ink-muted)] xl:table-cell",
                  cell: (lead) => lead.assignedTo?.name ?? <span className="opacity-30">—</span>,
                },
                {
                  key: "estValue",
                  header: "Est. Value",
                  className: "whitespace-nowrap font-semibold tabular-nums",
                  cell: (lead) =>
                    lead.estimatedValue != null
                      ? formatMoney(lead.estimatedValue, currency)
                      : <span className="font-normal opacity-30">—</span>,
                },
                {
                  key: "followUp",
                  header: "Follow-up",
                  className: "whitespace-nowrap",
                  cell: (lead) => {
                    const isOverdue = lead.followUpAt != null && lead.followUpAt <= now && !TERMINAL_STATUSES.includes(lead.status);
                    if (!lead.followUpAt) return <span className="text-[0.75rem] text-[var(--ink-muted)]/40">—</span>;
                    return (
                      <span className={`text-[0.75rem] ${isOverdue ? "font-semibold text-amber-600 dark:text-amber-400" : "text-[var(--ink-muted)]"}`}>
                        {formatEATDate(lead.followUpAt)}
                      </span>
                    );
                  },
                },
              ]}
              actions={(lead) => (
                <RowActionsMenu label={`Lead actions for ${lead.fullName}`}>
                  <div className="py-1 text-left">
                    <MenuActionLink href={`/sales/leads/${shortId(lead.id)}`} icon="open">Open Lead</MenuActionLink>
                    {!TERMINAL_STATUSES.includes(lead.status) && NEXT_STAGE[lead.status as LeadStatus] ? (
                      <form action={advanceLeadStageAction}>
                        <input type="hidden" name="leadId" value={lead.id} />
                        <input type="hidden" name="newStatus" value={NEXT_STAGE[lead.status as LeadStatus]!} />
                        <MenuActionButton icon="save" tone="accent">
                          Advance to {LEAD_STATUS_LABELS[NEXT_STAGE[lead.status as LeadStatus]!]}
                        </MenuActionButton>
                      </form>
                    ) : null}
                  </div>
                  {!TERMINAL_STATUSES.includes(lead.status) ? (
                    <>
                      <MenuSection label="Mark Lost" />
                      <div className="w-56 p-3 pt-2 text-left">
                        <form action={advanceLeadStageAction} className="space-y-1.5">
                          <input type="hidden" name="leadId" value={lead.id} />
                          <input type="hidden" name="newStatus" value="LOST" />
                          <select name="lostReason" aria-label="Lost reason" className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.75rem] outline-none">
                            <option value="">Select reason</option>
                            {LOST_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                          </select>
                          <MenuActionButton icon="close" tone="danger" className="bg-red-500/8">Confirm Lost</MenuActionButton>
                        </form>
                      </div>
                    </>
                  ) : null}
                </RowActionsMenu>
              )}
            />
            {leadsShownValue > 0 ? (
              <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] px-4 py-2.5">
                <span className="text-[0.75rem] text-[var(--ink-muted)]">{leads.length} shown</span>
                <span className="text-[0.75rem] text-[var(--ink-muted)]">
                  Pipeline on this page <span className="font-semibold text-[var(--ink)]">{formatMoney(leadsShownValue, currency)}</span>
                </span>
              </div>
            ) : null}
          </div>
        )
      ) : /* ── Quotations ── */
      quotations.length === 0 ? (
        <div className="dc-card flex flex-col items-center gap-2 px-6 py-14 text-center">
          <svg viewBox="0 0 40 40" fill="none" className="h-10 w-10 opacity-20" aria-hidden="true">
            <rect x="8" y="5" width="24" height="30" rx="3" stroke="currentColor" strokeWidth="2"/>
            <path d="M14 13h12M14 20h12M14 27h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
          </svg>
          <p className="text-sm font-medium text-[var(--ink-muted)]">
            {searchQ ? "No quotations match this search" : "No quotations yet"}
          </p>
          {searchQ ? (
            <Link href={href({ q: "" })} className="text-xs text-[var(--accent)] hover:underline">Clear search</Link>
          ) : can.createQuotations(user) ? (
            <Link href="/sales/quotations/new" className="text-xs text-[var(--accent)] hover:underline">Create first quotation</Link>
          ) : null}
        </div>
      ) : (
        <div className="dc-card overflow-hidden xl:overflow-clip">
          <DataTable stickyHeader
            frameless
            rows={quotations}
            getRowKey={(q) => q.id}
            renderMobileCard={(q) => {
              const recipientName = (q.client ? clientDisplayName(q.client) : null) ?? q.lead?.fullName ?? null;
              const isExpired = q.status !== "ACCEPTED" && q.validUntil != null && q.validUntil < now;
              return (
                <div className="flex items-center gap-3 px-4 py-3">
                  <Link href={`/sales/quotations/${linkRef(q.quoteNumber, q.id)}`} className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-black ${
                    q.status === "ACCEPTED" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : q.status === "REJECTED" ? "bg-red-500/15 text-red-600"
                    : q.status === "SENT" ? "bg-sky-500/15 text-sky-600"
                    : "bg-[var(--panel-strong)] text-[var(--ink-muted)]"
                  }`}>
                    {(recipientName?.[0] ?? "Q").toUpperCase()}
                  </Link>
                  <Link href={`/sales/quotations/${linkRef(q.quoteNumber, q.id)}`} className="min-w-0 flex-1 active:opacity-70">
                    <p className="truncate font-bold text-[var(--ink)]">{recipientName ?? "No recipient"}</p>
                    <p className="mt-0.5 truncate text-[var(--ink-muted)]">
                      <span className="mono">{q.quoteNumber}</span> · {formatEATDate(q.createdAt)}
                    </p>
                  </Link>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <p className="font-black tabular-nums text-[var(--ink)]">{formatMoneyCompact(q.totalAmount, q.currency)}</p>
                    {isExpired ? (
                      <span className="text-[0.75rem] font-semibold text-amber-600 dark:text-amber-400">expired</span>
                    ) : (
                      <StatusBadge tone={toneFor(QUOTATION_STATUS_TONES, q.status)}>{q.status}</StatusBadge>
                    )}
                  </div>
                  {renderQuotationActions(q)}
                </div>
              );
            }}
            columns={[
              {
                key: "recipient",
                header: "Client / Lead",
                cell: (q) => (
                  <Link href={`/sales/quotations/${linkRef(q.quoteNumber, q.id)}`} className="block min-w-0">
                    <span className="block max-w-[16rem] truncate font-semibold text-[var(--ink)] transition-colors hover:text-[var(--accent)]">
                      {q.client ? clientDisplayName(q.client) : q.lead?.fullName ?? "No recipient"}
                    </span>
                    <span className="mono block max-w-[16rem] truncate text-[0.75rem] text-[var(--ink-muted)]" title={q.quoteNumber}>
                      {q.quoteNumber}
                    </span>
                  </Link>
                ),
              },
              {
                key: "date",
                header: "Date",
                className: "whitespace-nowrap text-[var(--ink-muted)]",
                cell: (q) => formatEATDate(q.createdAt),
              },
              {
                key: "total",
                header: "Total",
                className: "whitespace-nowrap font-semibold tabular-nums",
                cell: (q) => formatMoney(q.totalAmount, q.currency),
              },
              {
                key: "validUntil",
                header: "Valid Until",
                className: "whitespace-nowrap",
                cell: (q) => {
                  const isExpired = q.status !== "ACCEPTED" && q.validUntil != null && q.validUntil < now;
                  if (!q.validUntil) return <span className="text-[0.75rem] text-[var(--ink-muted)]/40">—</span>;
                  return (
                    <span className={`text-[0.75rem] ${isExpired ? "font-semibold text-amber-600 dark:text-amber-400" : "text-[var(--ink-muted)]"}`}>
                      {formatEATDate(q.validUntil)}
                    </span>
                  );
                },
              },
              { key: "status", header: "Status", cell: (q) => <StatusBadge tone={toneFor(QUOTATION_STATUS_TONES, q.status)}>{q.status}</StatusBadge> },
            ]}
            actions={renderQuotationActions}
          />
        </div>
      )}

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit={listUnit}
        hrefForPage={listHref}
        pageSize={pageSize}
        hrefForSize={listSizeHref}
      />

      {/* ── Where leads come from, and why they are lost ── */}
      {activeTab === "leads" && sourceRows.length > 0 ? (
        <FoldSection always title="Where leads come from" hint="and why some are lost">
          <div className="grid gap-4 rounded-b-xl border border-t-0 border-[var(--line)] bg-[var(--panel)] p-4 lg:grid-cols-2">
            <div className="min-w-0">
              <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]/70">By source</p>
              <table className="mt-1.5 w-full text-[0.8125rem]">
                <thead>
                  <tr className="text-left text-[0.75rem] text-[var(--ink-muted)]">
                    <th className="py-1 font-medium">Source</th>
                    <th className="py-1 text-right font-medium">Leads</th>
                    <th className="py-1 text-right font-medium">Open</th>
                    <th className="py-1 text-right font-medium">Won</th>
                    <th className="py-1 text-right font-medium">Lost</th>
                    <th className="py-1 text-right font-medium">Won of decided</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)] tabular-nums">
                  {sourceRows.map((row) => (
                    <tr key={row.source}>
                      <td className="py-1.5 font-semibold text-[var(--ink)]">{LEAD_SOURCE_LABEL[row.source]}</td>
                      <td className="py-1.5 text-right">{row.leads}</td>
                      <td className="py-1.5 text-right">{row.open}</td>
                      <td className="py-1.5 text-right">{row.won}</td>
                      <td className="py-1.5 text-right">{row.lost}</td>
                      <td className="py-1.5 text-right font-semibold text-[var(--ink)]">{row.winRate == null ? "none decided yet" : `${row.winRate}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="min-w-0">
              <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]/70">Why leads were lost</p>
              {lostRows.length === 0 ? (
                <p className="mt-1.5 text-[0.8125rem] text-[var(--ink-muted)]">No lead has been marked lost.</p>
              ) : (
                <ul className="mt-1.5 space-y-2 text-[0.8125rem]">
                  {lostRows.map((row) => (
                    <li key={row.reason}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-semibold text-[var(--ink)]">{row.reason}</span>
                        <span className="tabular-nums text-[var(--ink-muted)]">{row.count}, {row.share}%</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--panel-strong)]" aria-hidden="true">
                        <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${row.share}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </FoldSection>
      ) : null}

      {/* ── Bring leads in from a spreadsheet ── */}
      {activeTab === "leads" && can.createLeads(user) && can.viewAllSales(user) ? (
        <FoldSection always title="Import leads from a spreadsheet">
          <ImportForm
            title="Import leads"
            columns="Name and Phone are needed. Email, Company, Interest, Source, Value and Notes are optional. A phone number that is already a lead is skipped and listed."
            templateHref={LEAD_TEMPLATE}
            action={importLeadsAction}
          />
        </FoldSection>
      ) : null}
    </ListPageLayout>
    </DisclosureProvider>
  );
}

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
import { eatDateKey, formatEATDate } from "@/lib/date-eat";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { loadOrgBaseCurrency } from "@/app/(app)/dashboard/sections/data";
import { RowActionsMenu, MenuActionLink, MenuActionButton, MenuSection } from "@/components/shared/RowActionsMenu";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { Button, buttonClasses } from "@/components/ui/Button";
import { DisclosureProvider, DisclosureTrigger, DisclosurePanel, DisclosureClose } from "@/components/shared/DisclosureRegion";
import { PAGE_SIZE, parsePage, parsePageSize, paginationView, pageHrefBuilder, sizeHrefBuilder } from "@/lib/pagination";
import { DocListToolbar, type DocListTab } from "@/app/(app)/documents/invoices/DocListToolbar";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import {
  createLead,
  advanceLeadStageAction,
  importLeadsAction,
  tidyLeadNamesAction,
  assignLeadAction,
  logLeadCallAction,
  setLeadFollowUpAction,
} from "./actions";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { NameTidySection } from "@/components/shared/NameTidySection";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { planNameTidy } from "@/lib/leads/tidy";
import { ImportForm } from "@/components/settings/ImportForm";
import { BulkSelectionProvider } from "@/app/(app)/documents/quotations/BulkSelectionProvider";
import { LeadBulkBar, LeadRowCheckbox } from "./LeadBulkSpread";
import { nextWorkingDay } from "@/lib/leads/follow-up-dates";
import { FoldSection } from "@/components/shared/FoldSection";
import { lostReasonBreakdown, sourceBreakdown } from "@/lib/leads/breakdown";
import { LEAD_SOURCE_LABEL } from "@/lib/campaigns/audience-rules";
import { clientDisplayName } from "@/lib/client-name";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { icontains } from "@/lib/db/search";
import { OPEN_LEAD_STATUSES, leadScore, leadTemperature } from "@/lib/leads/score";
import { leadAssigneeWhere } from "@/lib/leads/assignees";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { leadScopeWhere } from "@/lib/leads/access";
import { withBranchParam } from "@/lib/branches/keep-branch";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";
const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  PROPOSAL_SENT: "Proposal sent",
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

const QUOTATION_STATUS_TONES: Record<string, BadgeTone> = {
  DRAFT:    "neutral",
  SENT:     "info",
  ACCEPTED: "success",
  REJECTED: "danger",
  EXPIRED:  "slate",
};

const QUOTATION_STATUS_LABELS: Record<string, string> = {
  DRAFT:    "Draft",
  SENT:     "Sent",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
  EXPIRED:  "Expired",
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

const LEAD_TEMPLATE = "data:text/csv;charset=utf-8," + encodeURIComponent("Name,Phone,Email,Company,Interest,Source,Value,Notes,Follow up on\nJane Akello,0772123456,jane@example.com,Akello Traders,Laptop screen,Referral,450000,Call after 5pm,2027-01-05\n");

type SearchParams = {
  tab?: string;
  status?: string;
  overdue?: string;
  q?: string;
  createError?: string;
  page?: string;
  size?: string;
  branch?: string;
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
  // Both limits apply: a person's branch (ADR-012) and, without viewAllSales,
  // their own leads and quotes. Someone who sees every branch may narrow the
  // lists to one with ?branch=<id>; for a limited person it is their own.
  const branchView = await resolveBranchView(user.orgId, user, filters.branch);
  const branchScope = branchView.where;
  const ownLeadAccess: Prisma.LeadWhereInput = { ...leadScopeWhere(user, onlyOwn), ...branchScope };
  const ownQuoteAccess: Prisma.QuotationWhereInput = {
    ...branchScope,
    ...(!can.viewAllSales(user) ? { createdById: user.id } : {}),
  };

  const quotationWhere: Prisma.QuotationWhereInput = {
    orgId: user.orgId,
    ...ownQuoteAccess,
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

  // Leads saved before names were tidied on save, for the "Tidy lead names"
  // preview: whoever may import leads may tidy them.
  const nameTidies =
    activeTab === "leads" && can.createLeads(user) && can.viewAllSales(user)
      ? planNameTidy(
          await prisma.lead.findMany({
            where: { orgId: user.orgId, ...leadScopeWhere(user, false) },
            select: { id: true, fullName: true, organization: true },
            orderBy: { createdAt: "desc" },
            take: 5000,
          }),
        )
      : [];

  const overdueLeadFilter: Prisma.LeadWhereInput = {
    status: { notIn: TERMINAL_STATUSES },
    followUpAt: { lte: now },
  };

  const leadsWhere: Prisma.LeadWhereInput = {
    orgId: user.orgId,
    ...ownLeadAccess,
    ...(overdueOnly ? overdueLeadFilter : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    // AND, not a top-level OR: ownLeadAccess may already carry an OR.
    ...(searchQ
      ? {
          AND: [{
            OR: [
              { fullName: icontains(searchQ) },
              { phone:    icontains(searchQ) },
              { organization: icontains(searchQ) },
            ],
          }],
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
        }).catch(readFailed("(app)/sales/page.tsx", []))
      : Promise.resolve([]),

    activeTab === "quotations"
      ? prisma.quotation.findMany({
          where: quotationWhere,
          include: {
            lead:   { select: { id: true, fullName: true, phone: true, email: true } },
            client: { select: { id: true, fullName: true, organization: true, phone: true, email: true } },
          },
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }).catch(readFailed("(app)/sales/page.tsx", []))
      : Promise.resolve([]),

    prisma.lead
      .groupBy({
        by: ["status"],
        where: { orgId: user.orgId, ...ownLeadAccess },
        _count: true,
      })
      .catch(readFailed("(app)/sales/page.tsx", [])),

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
    }).catch(readFailed("(app)/sales/page.tsx", [])),

    prisma.lead.count({
      where: {
        orgId: user.orgId,
        ...ownLeadAccess,
        status: "WON",
        // Dated by when it was won, not last edited (lib/leads/person-progress.ts).
        convertedAt: { gte: thisMonthStart },
      },
    }).catch(readFailed("(app)/sales/page.tsx", 0)),

    prisma.quotation.aggregate({
      where: { orgId: user.orgId, ...ownQuoteAccess },
      _sum:   { totalAmount: true },
      _count: true,
    }).catch(() => ({ _sum: { totalAmount: 0 }, _count: 0 })),

    prisma.quotation.aggregate({
      where: {
        orgId: user.orgId,
        ...ownQuoteAccess,
        status: "ACCEPTED",
      },
      _sum:   { totalAmount: true },
      _count: true,
    }).catch(() => ({ _sum: { totalAmount: 0 }, _count: 0 })),

    // Follow-ups overdue or due today
    prisma.lead.count({
      where: { orgId: user.orgId, ...ownLeadAccess, ...overdueLeadFilter },
    }).catch(readFailed("(app)/sales/page.tsx", 0)),

    activeTab === "leads"
      ? prisma.lead.count({ where: leadsWhere }).catch(readFailed("(app)/sales/page.tsx", 0))
      : Promise.resolve(0),

    activeTab === "quotations"
      ? prisma.quotation.count({ where: quotationWhere }).catch(readFailed("(app)/sales/page.tsx", 0))
      : Promise.resolve(0),

    // Which sources win, and why leads are lost: counts only, no rows.
    activeTab === "leads"
      ? prisma.lead.groupBy({ by: ["source", "status"], where: { orgId: user.orgId, ...ownLeadAccess }, _count: true }).catch(readFailed("(app)/sales/page.tsx", []))
      : Promise.resolve([]),
    activeTab === "leads"
      ? prisma.lead.groupBy({ by: ["lostReason"], where: { orgId: user.orgId, ...ownLeadAccess, status: "LOST" }, _count: true }).catch(readFailed("(app)/sales/page.tsx", []))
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
    branch: branchView.picked ?? "",
  };
  const listHref = pageHrefBuilder("/sales", listFilters);
  const listSizeHref = sizeHrefBuilder("/sales", listFilters);

  const hasLeadFilters = Boolean(searchQ) || Boolean(statusFilter) || overdueOnly;

  // Org users for the assign-to dropdown
  const orgUsers = can.viewAllSales(user)
    ? await prisma.user.findMany({
        where: leadAssigneeWhere(user.orgId),
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }).catch(readFailed("(app)/sales/page.tsx", []))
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
      redirect(withBranchParam(`/sales?tab=leads&createError=${encodeURIComponent(msg)}&failed=${encodeURIComponent(msg)}`, formData));
    }
    // Say so. A save that repaints the page in silence is indistinguishable
    // from one that was dropped, which is why people tap the button twice.
    redirect(withBranchParam(`/sales?tab=leads&saved=${encodeURIComponent("Lead created")}`, formData));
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
    if (branchView.picked) params.set("branch", branchView.picked);
    const query = params.toString();
    return query ? `/sales?${query}` : "/sales";
  }

  const field =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none transition placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

  // Every stage is an ordinary tab; follow-ups due sits at the end.
  const leadTabs: DocListTab[] = [
    {
      key: "all",
      label: "All",
      count: totalLeads,
      href: href({ tab: "leads", status: null, overdue: false }),
      active: !statusFilter && !overdueOnly,
    },
    ...(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map((s) => ({
      key: s,
      label: LEAD_STATUS_LABELS[s],
      count: statusCounts[s] ?? 0,
      href: href({ tab: "leads", status: s, overdue: false }),
      active: statusFilter === s,
    })),
    {
      key: "overdue",
      label: "Follow-up due",
      count: followupsDue,
      href: href({ tab: "leads", status: null, overdue: true }),
      active: overdueOnly,
    },
  ];
  const quotationTabs: DocListTab[] = [
    { key: "all", label: "All quotations", count: quoteCount, href: href({ tab: "quotations" }), active: true },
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

  // Leads or Quotations: in the toolbar on a laptop, in its own row on a phone.
  const sectionSwitch =
    tabs.length > 1 ? (
      <div className="flex items-center rounded-lg bg-[var(--panel-strong)] p-0.5">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={href({ tab: t.key, status: null, overdue: false })}
            aria-current={activeTab === t.key ? "page" : undefined}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-[0.8125rem] font-semibold transition ${
              activeTab === t.key ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            {t.label} <span className="text-[0.6875rem] tabular-nums text-[var(--ink-muted)]">{t.count}</span>
          </Link>
        ))}
      </div>
    ) : null;

  const leadsShownValue = leads.reduce((s, l) => s + (l.estimatedValue ?? 0), 0);
  const leadHref = (lead: (typeof leads)[number]) => `/sales/leads/${shortId(lead.id)}`;
  const followUpIsDue = (lead: (typeof leads)[number]) =>
    lead.followUpAt != null && lead.followUpAt <= now && !TERMINAL_STATUSES.includes(lead.status);
  const daysLate = (lead: (typeof leads)[number]) =>
    Math.floor((now.getTime() - new Date(lead.followUpAt!).getTime()) / 86400000);

  // A stale lead is still worth working: it can be revived, given a date and
  // given to someone. Only won and lost leads are finished with.
  const leadIsClosed = (lead: { status: LeadStatus }) => lead.status === "WON" || lead.status === "LOST";
  // Tick open leads and give them follow-up dates a few a day.
  const canDateLeads = can.createLeads(user);
  const firstFollowUpDay = nextWorkingDay(eatDateKey(new Date(now.getTime() + 86400000), tz));

  // Named so the same menu is reachable in the table AND the phone card.
  const renderLeadActions = (lead: (typeof leads)[number]) => (
    <RowActionsMenu label={`Lead actions for ${lead.fullName}`}>
      <ContactMenuItems phone={lead.phone} email={lead.email} />
      <MenuSection label="Next step" />
      <div className="py-1 text-left">
        <MenuActionLink href={leadHref(lead)} icon="open">Open</MenuActionLink>
        {can.createQuotations(user) && !leadIsClosed(lead) ? (
          <MenuActionLink href={`/sales/quotations/new?leadId=${lead.id}`} icon="quote">New quotation</MenuActionLink>
        ) : null}
        {lead.status === "STALE" && can.createLeads(user) ? (
          <form action={advanceLeadStageAction}>
            <input type="hidden" name="leadId" value={lead.id} />
            <input type="hidden" name="newStatus" value="CONTACTED" />
            <MenuActionButton icon="save" tone="accent">Revive: move to contacted</MenuActionButton>
          </form>
        ) : null}
        {!TERMINAL_STATUSES.includes(lead.status) && NEXT_STAGE[lead.status as LeadStatus] ? (
          <form action={advanceLeadStageAction}>
            <input type="hidden" name="leadId" value={lead.id} />
            <input type="hidden" name="newStatus" value={NEXT_STAGE[lead.status as LeadStatus]!} />
            <MenuActionButton icon="save" tone="accent">
              Move to {LEAD_STATUS_LABELS[NEXT_STAGE[lead.status as LeadStatus]!].toLowerCase()}
            </MenuActionButton>
          </form>
        ) : null}
      </div>
      {can.createLeads(user) ? (
        <>
          <MenuSection label="Log a call" />
          <form action={logLeadCallAction} className="w-60 space-y-1.5 p-3 pt-2 text-left">
            <input type="hidden" name="leadId" value={lead.id} />
            <input
              name="note"
              placeholder="What was said (optional)"
              aria-label={`What was said on the call with ${lead.fullName}`}
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.75rem] outline-none"
            />
            <MenuActionButton icon="call">Log the call</MenuActionButton>
          </form>
        </>
      ) : null}
      {can.createLeads(user) && !leadIsClosed(lead) ? (
        <>
          <MenuSection label="Follow up on" />
          <form action={setLeadFollowUpAction} className="w-60 space-y-1.5 p-3 pt-2 text-left">
            <input type="hidden" name="leadId" value={lead.id} />
            <input
              type="date"
              name="followUpAt"
              required
              defaultValue={lead.followUpAt ? lead.followUpAt.toISOString().slice(0, 10) : ""}
              aria-label={`Follow-up date for ${lead.fullName}`}
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.75rem] outline-none"
            />
            <MenuActionButton icon="calendar">Set the date</MenuActionButton>
          </form>
        </>
      ) : null}
      {orgUsers.length > 0 && !leadIsClosed(lead) ? (
        <>
          <MenuSection label="Give to" />
          <form action={assignLeadAction} className="w-60 space-y-1.5 p-3 pt-2 text-left">
            <input type="hidden" name="leadId" value={lead.id} />
            <select
              name="assignedToId"
              required
              defaultValue={lead.assignedToId ?? ""}
              aria-label={`Who looks after ${lead.fullName}`}
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.75rem] outline-none"
            >
              <option value="" disabled>Choose a person</option>
              {orgUsers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <MenuActionButton icon="person">Give the lead</MenuActionButton>
          </form>
        </>
      ) : null}
      {!leadIsClosed(lead) ? (
        <>
          <MenuSection label="Mark as lost" />
          <div className="w-56 p-3 pt-2 text-left">
            <form action={advanceLeadStageAction} className="space-y-1.5">
              <input type="hidden" name="leadId" value={lead.id} />
              <input type="hidden" name="newStatus" value="LOST" />
              <label className="block">
                <span className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Why it was lost</span>
                <select name="lostReason" className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.75rem] outline-none">
                  <option value="">No reason given</option>
                  {LOST_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <MenuActionButton icon="close" tone="danger" className="bg-red-500/8">Mark as lost</MenuActionButton>
            </form>
          </div>
        </>
      ) : null}
    </RowActionsMenu>
  );

  const quotationHref = (q: (typeof quotations)[number]) => `/documents/quotations/${linkRef(q.quoteNumber, q.id)}`;
  const quotationFor = (q: (typeof quotations)[number]) =>
    (q.client ? clientDisplayName(q.client) : null) ?? q.lead?.fullName ?? "Nobody named";
  // Who to call about it: the client, or the lead before there is one.
  const quotationContact = (q: (typeof quotations)[number]) => ({
    phone: q.client?.phone ?? q.lead?.phone ?? null,
    email: q.client?.email ?? q.lead?.email ?? null,
  });
  const quotationExpired = (q: (typeof quotations)[number]) =>
    q.status !== "ACCEPTED" && q.validUntil != null && q.validUntil < now;
  const quotationBadge = (q: (typeof quotations)[number]) => (
    <StatusBadge tone={toneFor(QUOTATION_STATUS_TONES, q.status)}>{QUOTATION_STATUS_LABELS[q.status] ?? q.status}</StatusBadge>
  );

  // Named so the quotation actions are reachable in the table AND the mobile card.
  const renderQuotationActions = (q: (typeof quotations)[number]) => (
    <RowActionsMenu label={`Quotation ${q.quoteNumber}`}>
      <ContactMenuItems {...quotationContact(q)} />
      {quotationContact(q).phone || quotationContact(q).email ? <MenuSection label="This quotation" /> : null}
      <MenuActionLink href={quotationHref(q)} icon="open">Open</MenuActionLink>
      <MenuActionLink href={`/api/quotations/${q.id}?download=1`} icon="download">Download PDF</MenuActionLink>
      {q.client ? (
        <MenuActionLink href={`/clients/${shortId(q.client.id)}`} icon="open">Open client</MenuActionLink>
      ) : q.lead ? (
        <MenuActionLink href={`/sales/leads/${shortId(q.lead.id)}`} icon="open">Open lead</MenuActionLink>
      ) : null}
    </RowActionsMenu>
  );

  const showTotals = can.viewTotals(user);
  return (
    <DisclosureProvider defaultOpen={Boolean(filters.createError)}>
    <section className="space-y-4 pb-24 lg:pb-8">
      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}
      <StatCards
        columns={showTotals ? 4 : 2}
        phone="compact"
        cards={[
          ...(showTotals ? [{
            key: "pipeline",
            label: "Open leads are worth",
            value: formatMoneyCompact(pipelineValue, currency),
            sub: `${activePipeline} open lead${activePipeline !== 1 ? "s" : ""}`,
            muted: pipelineValue === 0,
          }] : []),
          {
            key: "won",
            label: "Won this month",
            value: wonThisMonth,
            sub: `${conversionRate}% of all leads are won`,
            muted: wonThisMonth === 0,
          },
          ...(showTotals ? [{
            key: "forecast",
            label: "Likely to come in",
            value: formatMoneyCompact(forecastedRevenue, currency),
            muted: forecastedRevenue === 0,
          }] : []),
          {
            key: "followups",
            label: "Follow-ups due",
            value: followupsDue,
            sub: followupsDue > 0 ? "today or earlier" : "all clear",
            tone: "warn",
            muted: followupsDue === 0,
            active: overdueOnly,
            href: href({ tab: "leads", status: null, overdue: true }),
          },
        ]}
      />

      <DocListToolbar
        action="/sales"
        q={searchQ}
        hidden={{
          tab: activeTab === "quotations" ? "quotations" : "",
          overdue: overdueOnly ? "1" : "",
          status: statusFilter ?? "",
          branch: branchView.picked ?? "",
        }}
        clearHref={href({ status: null, overdue: false, q: "" })}
        label={activeTab === "leads" ? "Search leads" : "Search quotations"}
        placeholder={activeTab === "leads" ? "Search name, phone or company" : "Search quotation number or name"}
        phonePlaceholder={activeTab === "leads" ? "Search leads" : "Search quotations"}
        navLabel={activeTab === "leads" ? "Filter leads by stage" : "Quotations"}
        tabs={activeTab === "leads" ? leadTabs : quotationTabs}
        extra={
          <>
            {activeTab === "quotations" && quoteCount > 0 && showTotals ? (
              <p className="mr-2 text-[0.75rem] text-[var(--ink-muted)]">
                {formatMoneyCompact(quoteTotal, currency)} quoted, {formatMoneyCompact(acceptedTotal, currency)} accepted ({acceptanceRate}%)
              </p>
            ) : null}
            {activeTab === "leads" && can.viewAllSales(user) ? (
              can.exportData(user) ? <a href={`/api/reports/export?type=leads${branchQuery(branchView)}`} className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]" title="Download the leads as a spreadsheet file">Export</a> : null
            ) : null}
            {sectionSwitch}
          </>
        }
        primary={
          canNewLead ? (
            <DisclosureTrigger
              className={buttonClasses("primary", "sm", { className: "rounded-[10px] px-3.5 font-semibold" })}
              label="New lead"
              openLabel="Close"
            />
          ) : newQuotationUrl ? (
            <Button href={newQuotationUrl} size="sm" className="rounded-[10px] px-3.5 font-semibold">New quotation</Button>
          ) : null
        }
        phonePrimary={
          canNewLead ? (
            <DisclosureTrigger
              className={buttonClasses("primary", "md", { className: "shrink-0 rounded-xl font-semibold" })}
              label="New lead"
              openLabel="Close"
            />
          ) : newQuotationUrl ? (
            <Button href={newQuotationUrl} size="md" className="shrink-0 rounded-xl font-semibold">New quotation</Button>
          ) : null
        }
      />
      {/* The toolbar shows the switch on a laptop only; a phone gets it here. */}
      {sectionSwitch ? <div className="lg:hidden">{sectionSwitch}</div> : null}

      {/* ── New lead form ── */}
      {activeTab === "leads" && can.createLeads(user) ? (
        <DisclosurePanel>
        <div className={cardClass}>
          <div className={cardHeadClass}>New lead</div>
          {/*
            noValidate removed. It had been switching off the `required` markers
            two lines below, which have been on these fields all along — the form
            asked for a name and a phone, marked both with a *, and then let an
            empty one through to be refused by the server. Nothing here does its
            own client-side validation, which is the only reason to opt out.
          */}
          <form action={createLeadAction} className="p-3">
            {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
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
              <DisclosureClose className={buttonClasses("secondary", "sm")}>Cancel</DisclosureClose>
            </div>
          </form>
        </div>
        </DisclosurePanel>
      ) : null}

      {/* ── Leads ── */}
      {activeTab === "leads" ? (
        <BulkSelectionProvider pageIds={canDateLeads ? leads.filter((l) => !leadIsClosed(l)).map((l) => l.id) : []}>
          {canDateLeads ? <LeadBulkBar today={eatDateKey(now, tz)} defaultStart={firstFollowUpDay} people={orgUsers} /> : null}
          <DataTable stickyHeader
            rows={leads}
            getRowKey={(lead) => lead.id}
            empty={
              hasLeadFilters ? (
                <>No leads match. <Link href={href({ status: null, overdue: false, q: "" })} className="text-[var(--accent)] hover:underline">Show all leads</Link></>
              ) : (
                "No leads yet."
              )
            }
            columns={[
              ...(canDateLeads
                ? [{
                    key: "select",
                    header: "",
                    className: "w-8",
                    cell: (lead: (typeof leads)[number]) =>
                      leadIsClosed(lead) ? null : <LeadRowCheckbox leadId={lead.id} name={lead.fullName} />,
                  }]
                : []),
              {
                key: "name",
                header: "Lead",
                cell: (lead) => (
                  <div className="min-w-0">
                    <Link href={leadHref(lead)} className="block max-w-[18rem] truncate font-semibold text-[var(--ink)] hover:underline">
                      {lead.fullName}
                    </Link>
                    {lead.organization ? (
                      <p className="max-w-[18rem] truncate text-[0.75rem] text-[var(--ink-muted)]" title={lead.organization}>
                        {lead.organization}
                      </p>
                    ) : null}
                  </div>
                ),
              },
              {
                key: "phone",
                header: "Phone",
                className: "whitespace-nowrap",
                cell: (lead) => <PhoneLinks phone={lead.phone} />,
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
                className: "whitespace-nowrap",
                cell: (lead) => {
                  if (TERMINAL_STATUSES.includes(lead.status)) return <span className="opacity-30">—</span>;
                  const heat = leadTemperature(leadScore({ status: lead.status, estimatedValue: lead.estimatedValue, lastTouchAt: lead.activities[0]?.createdAt ?? lead.createdAt, followUpAt: lead.followUpAt }, now));
                  return <StatusBadge tone={heat === "Hot" ? "danger" : heat === "Warm" ? "warning" : "neutral"}>{heat}</StatusBadge>;
                },
              },
              {
                key: "assignedTo",
                header: "Looked after by",
                headerClassName: "hidden xl:table-cell",
                className: "hidden text-[var(--ink-muted)] xl:table-cell",
                cell: (lead) => lead.assignedTo?.name ?? <span className="opacity-30">—</span>,
              },
              {
                key: "followUp",
                header: "Follow up on",
                className: "whitespace-nowrap",
                cell: (lead) => {
                  if (!lead.followUpAt) return <span className="opacity-30">—</span>;
                  return (
                    <span className={followUpIsDue(lead) ? "font-semibold text-amber-600 dark:text-amber-400" : "text-[var(--ink-muted)]"}>
                      {formatEATDate(lead.followUpAt)}
                    </span>
                  );
                },
              },
              {
                key: "estValue",
                header: "Worth",
                align: "right",
                className: "whitespace-nowrap font-semibold tabular-nums",
                cell: (lead) =>
                  lead.estimatedValue != null
                    ? formatMoney(lead.estimatedValue, currency)
                    : <span className="font-normal opacity-30">—</span>,
              },
            ]}
            renderMobileCard={(lead) => (
              <div className="relative">
                {/* The name and company open the lead; the number below it is
                    its own link, so a tap on it calls instead. */}
                <Link href={leadHref(lead)} className="block px-4 pb-1 pt-3 pr-14 active:bg-[var(--panel-strong)]/60">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{lead.fullName}</p>
                    {lead.estimatedValue != null ? (
                      <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(lead.estimatedValue, currency)}</p>
                    ) : null}
                  </div>
                  {lead.organization ? (
                    <p className="mt-0.5 text-[0.8125rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{lead.organization}</p>
                  ) : null}
                  {followUpIsDue(lead) ? (
                    <p className="mt-0.5 text-[0.75rem] font-semibold text-amber-600 dark:text-amber-400">
                      {daysLate(lead) > 0 ? `Follow-up ${daysLate(lead)} day${daysLate(lead) === 1 ? "" : "s"} late` : "Follow-up due today"}
                    </p>
                  ) : null}
                </Link>
                <div className="flex items-center justify-between gap-3 px-4 pb-3 pr-14 pt-1">
                  <PhoneLinks phone={lead.phone} />
                  <span className="shrink-0">
                    <StatusBadge tone={toneFor(LEAD_STATUS_TONES, lead.status)}>{LEAD_STATUS_LABELS[lead.status]}</StatusBadge>
                  </span>
                </div>
                <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderLeadActions(lead)}</div>
              </div>
            )}
            actions={renderLeadActions}
          />
          {showTotals && leadsShownValue > 0 ? (
            <p className="px-1 text-right text-[0.75rem] text-[var(--ink-muted)]">
              The leads on this page are worth <span className="font-semibold tabular-nums text-[var(--ink)]">{formatMoney(leadsShownValue, currency)}</span>
            </p>
          ) : null}
        </BulkSelectionProvider>
      ) : (
        /* ── Quotations ── */
        <DataTable stickyHeader
          rows={quotations}
          getRowKey={(q) => q.id}
          empty={
            searchQ ? (
              <>No quotations match this search. <Link href={href({ q: "" })} className="text-[var(--accent)] hover:underline">Clear search</Link></>
            ) : can.createQuotations(user) ? (
              <>No quotations yet. <Link href="/sales/quotations/new" className="text-[var(--accent)] hover:underline">Create first quotation</Link></>
            ) : (
              "No quotations yet."
            )
          }
          columns={[
            {
              key: "number",
              header: "Quotation",
              cell: (q) => (
                <Link href={quotationHref(q)} className="mono block max-w-[14rem] truncate font-semibold text-[var(--ink)] hover:underline" title={q.quoteNumber}>
                  {docNo(q.quoteNumber)}
                </Link>
              ),
            },
            {
              key: "recipient",
              header: "For",
              className: "font-medium text-[var(--ink)]",
              cell: (q) => (
                <>
                  <span className="block max-w-[16rem] truncate">{quotationFor(q)}</span>
                  {quotationContact(q).phone ? <PhoneLinks phone={quotationContact(q).phone} /> : null}
                </>
              ),
            },
            {
              key: "date",
              header: "Date",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (q) => formatEATDate(q.createdAt),
            },
            {
              key: "validUntil",
              header: "Valid until",
              className: "whitespace-nowrap",
              cell: (q) => {
                if (!q.validUntil) return <span className="opacity-30">—</span>;
                return (
                  <span className={quotationExpired(q) ? "font-semibold text-amber-600 dark:text-amber-400" : "text-[var(--ink-muted)]"}>
                    {formatEATDate(q.validUntil)}
                  </span>
                );
              },
            },
            { key: "status", header: "Status", cell: (q) => quotationBadge(q) },
            {
              key: "total",
              header: "Total",
              align: "right",
              className: "whitespace-nowrap font-semibold tabular-nums",
              cell: (q) => formatMoney(q.totalAmount, q.currency),
            },
          ]}
          renderMobileCard={(q) => (
            <div className="relative">
              <Link href={quotationHref(q)} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{quotationFor(q)}</p>
                  <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(q.totalAmount, q.currency)}</p>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                  <p className="text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                    <span className="mono">{docNo(q.quoteNumber)}</span>, {formatEATDate(q.createdAt)}
                  </p>
                  <span className="shrink-0">
                    {quotationExpired(q) ? (
                      <span className="font-semibold text-amber-600 dark:text-amber-400">Expired</span>
                    ) : (
                      quotationBadge(q)
                    )}
                  </span>
                </div>
              </Link>
              {/* Outside the row link, so a tap dials instead of opening the quotation. */}
              {quotationContact(q).phone ? (
                <div className="-mt-2 px-4 pb-2 pr-14">
                  <PhoneLinks phone={quotationContact(q).phone} />
                </div>
              ) : null}
              <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderQuotationActions(q)}</div>
            </div>
          )}
          actions={renderQuotationActions}
        />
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
              <p className="text-[0.75rem] font-semibold text-[var(--ink-muted)]">Where they came from</p>
              <table className="mt-1.5 w-full text-[0.8125rem]">
                <thead>
                  <tr className="text-left text-[0.75rem] text-[var(--ink-muted)]">
                    <th className="py-1 font-medium">From</th>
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
              <p className="text-[0.75rem] font-semibold text-[var(--ink-muted)]">Why leads were lost</p>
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

      {/* ── Names typed in capitals or lower case, tidied in one go ── */}
      <NameTidySection changes={nameTidies} action={tidyLeadNamesAction} noun="leads" secondLine="No company" dropsRepeatedCompany />

      {/* ── Bring leads in from a spreadsheet ── */}
      {activeTab === "leads" && can.createLeads(user) && can.viewAllSales(user) ? (
        <FoldSection always title="Import leads from a spreadsheet">
          <ImportForm
            title="Import leads"
            columns="Name and Phone are needed. Email, Company, Interest, Source, Value, Notes and Follow up on (a date) are optional. For a number already in care, only its follow-up date changes."
            templateHref={LEAD_TEMPLATE}
            action={importLeadsAction}
          />
        </FoldSection>
      ) : null}
    </section>
    </DisclosureProvider>
  );
}


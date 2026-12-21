import { pageAdmits } from "@/lib/nav/page-guards";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import { endOfDayIn, startOfDayIn, startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FieldVisitStatus } from "@prisma/client";
import { requireOrgSession } from "@/lib/org-context";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";

import { can } from "@/lib/permissions";
import { orgDb } from "@/lib/db";
import { formatEATDateTime } from "@/lib/date-eat";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { RowActionsMenu, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { StatCards } from "@/components/ui/StatCards";
import { DocListToolbar } from "../documents/invoices/DocListToolbar";
import { ServiceHubNav } from "@/components/service/ServiceHubNav";
import { PAGE_SIZE, parsePage, parsePageSize, paginationView, pageHrefBuilder, sizeHrefBuilder } from "@/lib/pagination";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { icontains } from "@/lib/db/search";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<FieldVisitStatus, string> = {
  SCHEDULED:  "Scheduled",
  EN_ROUTE:   "On the way",
  ARRIVED:    "Arrived",
  COMPLETED:  "Completed",
  FAILED:     "Failed",
  CANCELLED:  "Cancelled",
};

const STATUS_TONES: Record<FieldVisitStatus, BadgeTone> = {
  SCHEDULED: "sky",
  EN_ROUTE:  "warning",
  ARRIVED:   "warning",
  COMPLETED: "success",
  FAILED:    "danger",
  CANCELLED: "neutral",
};

const TYPE_LABELS: Record<string, string> = {
  COLLECTION:   "Collection",
  DELIVERY:     "Delivery",
  ONSITE_REPAIR:"On-site repair",
  ASSESSMENT:   "Assessment",
  FOLLOWUP:     "Follow-up",
};

const TAB_OPTIONS = [
  { key: "upcoming",   label: "Upcoming"  },
  { key: "COMPLETED",  label: "Completed" },
  { key: "FAILED",     label: "Failed"    },
  { key: "CANCELLED",  label: "Cancelled" },
  { key: "ALL",        label: "All"       },
] as const;

export default async function FieldPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string; size?: string; branch?: string }>;
}) {
  const { user, orgId } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);
  const TYPES: Record<string, string> = sw.staged ? { ...TYPE_LABELS, ONSITE_REPAIR: "On-site work" } : TYPE_LABELS;
  const db = orgDb(orgId);

  const isManager    = can.manageFieldVisits(user);

  if (!pageAdmits("/field", user)) redirect("/");

  const { status: statusParam, q: qParam, page: pageParam, size: sizeParam, branch: branchParam } = await searchParams;
  const activeTab = statusParam ?? "upcoming";
  const q = qParam?.trim() ?? "";
  const page = parsePage(pageParam);
  const pageSize = parsePageSize(sizeParam);

  const now           = new Date();
  const tz = await loadOrgZone(user.orgId);
  const monthStart    = startOfMonthIn(now, tz);
  const todayStart    = startOfDayIn(now, tz);
  const todayEnd      = endOfDayIn(now, tz);

  // Someone limited to a branch sees that branch's visits only (ADR-012);
  // anyone else may narrow the page to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(orgId, user, branchParam);
  const branchScope = branchView.where;
  const kpiBaseWhere = !isManager ? { ...branchScope, assignedToId: user.id } : { ...branchScope };

  // ── KPI counts + staff-breakdown source data in parallel ─────────────────
  const [
    kpiTotal,
    kpiPending,
    kpiCompletedMonth,
    kpiFailedMonth,
    kpiToday,
    monthVisits,       // used for staff breakdown + type breakdown
  ] = await Promise.all([
    db.fieldVisit.count({ where: kpiBaseWhere }).catch(readFailed("(app)/field/page.tsx", 0)),
    db.fieldVisit.count({ where: { ...kpiBaseWhere, status: { in: ["SCHEDULED", "EN_ROUTE", "ARRIVED"] } } }).catch(readFailed("(app)/field/page.tsx", 0)),
    db.fieldVisit.count({ where: { ...kpiBaseWhere, status: "COMPLETED", scheduledAt: { gte: monthStart } } }).catch(readFailed("(app)/field/page.tsx", 0)),
    db.fieldVisit.count({ where: { ...kpiBaseWhere, status: "FAILED",    scheduledAt: { gte: monthStart } } }).catch(readFailed("(app)/field/page.tsx", 0)),
    db.fieldVisit.count({ where: { ...kpiBaseWhere, scheduledAt: { gte: todayStart, lte: todayEnd } } }).catch(readFailed("(app)/field/page.tsx", 0)),
    isManager
      ? db.fieldVisit.findMany({
          where: { ...branchScope, scheduledAt: { gte: monthStart } },
          select: {
            status: true,
            type:   true,
            assignedTo: { select: { id: true, name: true, role: true } },
          },
        }).catch(readFailed("(app)/field/page.tsx", []))
      : Promise.resolve([]),
  ]);

  // ── Staff breakdown (manager view only) ──────────────────────────────────
  type StaffRow = {
    id: string;
    name: string;
    role: string;
    total: number;
    pending: number;
    completed: number;
    failed: number;
    rate: number; // completion rate %
  };

  const staffMap = new Map<string, StaffRow>();
  if (isManager) {
    for (const v of monthVisits) {
      const tech = v.assignedTo;
      if (!tech) continue;
      if (!staffMap.has(tech.id)) {
        staffMap.set(tech.id, { id: tech.id, name: tech.name, role: tech.role, total: 0, pending: 0, completed: 0, failed: 0, rate: 0 });
      }
      const row = staffMap.get(tech.id)!;
      row.total++;
      if (["SCHEDULED", "EN_ROUTE", "ARRIVED"].includes(v.status)) row.pending++;
      if (v.status === "COMPLETED") row.completed++;
      if (v.status === "FAILED")    row.failed++;
    }
    for (const row of staffMap.values()) {
      const terminal = row.completed + row.failed;
      row.rate = terminal > 0 ? Math.round((row.completed / terminal) * 100) : 0;
    }
  }
  const staffRows = [...staffMap.values()].sort((a, b) => b.total - a.total);

  // ── Visit type breakdown (this month) ────────────────────────────────────
  const typeCount: Record<string, number> = {};
  for (const v of monthVisits) {
    typeCount[v.type] = (typeCount[v.type] ?? 0) + 1;
  }
  const typeBreakdown = Object.entries(typeCount)
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => ({ type, count, label: TYPES[type] ?? type }));

  // ── Completion rate for KPI sub-label ────────────────────────────────────
  const terminalMonth = kpiCompletedMonth + kpiFailedMonth;
  const completionRate = terminalMonth > 0 ? Math.round((kpiCompletedMonth / terminalMonth) * 100) : null;

  // ── Tab-filtered visit list ───────────────────────────────────────────────
  let statusFilter: FieldVisitStatus[] | undefined;
  if      (activeTab === "upcoming") statusFilter = ["SCHEDULED", "EN_ROUTE", "ARRIVED"];
  else if (activeTab === "ALL")      statusFilter = undefined;
  else if (Object.keys(STATUS_LABELS).includes(activeTab)) statusFilter = [activeTab as FieldVisitStatus];
  else    statusFilter = ["SCHEDULED", "EN_ROUTE", "ARRIVED"];

  const visitsWhere = {
    ...branchScope,
    ...(statusFilter ? { status: { in: statusFilter } } : {}),
    ...(!isManager ? { assignedToId: user.id } : {}),
    ...(q ? {
      OR: [
        // A visit has no number of its own. Searching on one made the whole
        // query fail, and the list then showed no visits for any search.
        { address: icontains(q) },
        { contactName: icontains(q) },
        { job: { jobNumber: icontains(q) } },
        { job: { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } } },
        { assignedTo: { name: icontains(q) } },
      ],
    } : {}),
  };

  const [visitsTotal, visits] = await Promise.all([
    db.fieldVisit.count({ where: visitsWhere }).catch(readFailed("(app)/field/page.tsx", 0)),
    db.fieldVisit.findMany({
      where: visitsWhere,
      include: {
        assignedTo:  { select: { id: true, name: true } },
        scheduledBy: { select: { id: true, name: true } },
        job:         { select: { id: true, jobNumber: true, brand: true, model: true } },
      },
      orderBy: { scheduledAt: "asc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }).catch(readFailed("(app)/field/page.tsx", [])),
  ]);

  const pageView = paginationView(page, visitsTotal, pageSize);
  const visitsHrefFilters = { ...{ status: statusParam ?? "", q }, size: pageSize !== PAGE_SIZE ? pageSize : "", branch: branchView.picked ?? "" };
  const visitsHref = pageHrefBuilder("/field", visitsHrefFilters);
  const visitsHrefSize = sizeHrefBuilder("/field", visitsHrefFilters);

  const tabHref = (key: string) => `/field?status=${key}${q ? `&q=${encodeURIComponent(q)}` : ""}${branchQuery(branchView)}`;
  // Only these two tabs have a count that is true for the whole tab; the
  // completed and failed figures above cover this month only.
  const tabCounts: Record<string, number> = { upcoming: kpiPending, ALL: kpiTotal };
  const typeLabel = (visit: (typeof visits)[number]) => TYPES[visit.type] ?? visit.type;
  const statusBadge = (visit: (typeof visits)[number]) => (
    <StatusBadge tone={toneFor(STATUS_TONES, visit.status)}>{STATUS_LABELS[visit.status]}</StatusBadge>
  );
  const renderVisitActions = (visit: (typeof visits)[number]) => (
    <RowActionsMenu label="Visit actions">
      <MenuActionLink href={`/field/${shortId(visit.id)}`}>Open</MenuActionLink>
      {visit.job ? (
        <MenuActionLink href={`/jobs/${linkRef(visit.job.jobNumber, visit.job.id)}`}>Open job {docNo(visit.job.jobNumber)}</MenuActionLink>
      ) : null}
    </RowActionsMenu>
  );
  const rateClass = (row: StaffRow) =>
    row.completed + row.failed === 0
      ? "text-[var(--ink-muted)]"
      : row.rate >= 80
        ? "text-emerald-700 dark:text-emerald-400"
        : row.rate >= 60
          ? "text-amber-700 dark:text-amber-400"
          : "text-red-600 dark:text-red-400";
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

  return (
    <ListPageLayout topBar={<ServiceHubNav viewer={{ role: user.role, permissions: user.permissions ?? [] }} workersLabel={sw.staged ? sw.Workers : undefined} />}>
      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}
      <StatCards
        cards={[
          { label: "Visits today", value: kpiToday, muted: kpiToday === 0 },
          { label: "Still to do", value: kpiPending, sub: "planned, on the way or arrived", muted: kpiPending === 0, href: `/field?status=upcoming${branchQuery(branchView)}` },
          { label: "Completed this month", value: kpiCompletedMonth, sub: completionRate !== null ? `${completionRate}% of visits that ended` : undefined, tone: "good", muted: kpiCompletedMonth === 0 },
          { label: "Failed this month", value: kpiFailedMonth, sub: terminalMonth > 0 ? `${100 - (completionRate ?? 100)}% of visits that ended` : undefined, tone: kpiFailedMonth > 0 ? "crit" : "neutral", muted: kpiFailedMonth === 0 },
        ]}
      />

      <DocListToolbar
        action="/field"
        q={q}
        hidden={{ status: statusParam ?? "", size: pageSize !== PAGE_SIZE ? String(pageSize) : "", branch: branchView.picked ?? "" }}
        clearHref={statusParam ? `/field?status=${statusParam}${branchQuery(branchView)}` : `/field${branchQuery(branchView, "?")}`}
        label="Search visits"
        placeholder={isManager ? "Search job, client, address or technician" : "Search job, client or address"}
        phonePlaceholder="Search visits"
        tabs={TAB_OPTIONS.map((tab) => ({
          key: tab.key,
          label: tab.label,
          href: tabHref(tab.key),
          active: activeTab === tab.key,
          count: tabCounts[tab.key],
          danger: tab.key === "FAILED",
        }))}
        primary={isManager ? <Link href="/field/new" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">Schedule visit</Link> : undefined}
        phonePrimary={isManager ? <Link href="/field/new" className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold">Schedule visit</Link> : undefined}
      />

      <DataTable stickyHeader
        rows={visits}
        getRowKey={(visit) => visit.id}
        empty={
          q || activeTab !== "upcoming" ? (
            <>No visits match. <Link href={`/field${branchQuery(branchView, "?")}`} className="text-[var(--accent)] hover:underline">Show upcoming visits</Link></>
          ) : isManager ? (
            <>No visits waiting. <Link href="/field/new" className="text-[var(--accent)] hover:underline">Schedule visit</Link></>
          ) : (
            "No visits waiting for you."
          )
        }
        renderMobileCard={(visit) => (
          <div className="relative">
            <Link href={`/field/${shortId(visit.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{typeLabel(visit)}</p>
                <p className="shrink-0 text-[0.8125rem] font-semibold tabular-nums text-[var(--ink)]">{formatEATDateTime(visit.scheduledAt)}</p>
              </div>
              <div className="mt-0.5 flex items-start justify-between gap-3 text-[0.75rem]">
                <p className="min-w-0 text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                  {visit.address}
                  {visit.contactName ? `, ${visit.contactName}${visit.contactPhone ? ` (${visit.contactPhone})` : ""}` : ""}
                  {isManager ? `, ${visit.assignedTo.name}` : ""}
                  {visit.job ? <>, job <span className="mono">{docNo(visit.job.jobNumber)}</span></> : null}
                </p>
                {statusBadge(visit)}
              </div>
            </Link>
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderVisitActions(visit)}</div>
          </div>
        )}
        columns={[
          {
            key: "type",
            header: "Visit",
            className: "whitespace-nowrap",
            cell: (visit) => (
              <Link href={`/field/${shortId(visit.id)}`} className="font-semibold text-[var(--ink)] hover:underline">{typeLabel(visit)}</Link>
            ),
          },
          {
            key: "scheduledAt",
            header: "When",
            className: "whitespace-nowrap tabular-nums text-[var(--ink)]",
            cell: (visit) => formatEATDateTime(visit.scheduledAt),
          },
          {
            key: "address",
            header: "Address",
            className: "max-w-[220px] text-[var(--ink)]",
            cell: (visit) => (
              <>
                <p className="truncate">{visit.address}</p>
                {/* The contact has its own column only on a wide screen. */}
                {visit.contactName ? (
                  <p className="truncate text-[0.75rem] text-[var(--ink-muted)] xl:hidden">
                    {visit.contactName}{visit.contactPhone ? ` (${visit.contactPhone})` : ""}
                  </p>
                ) : null}
              </>
            ),
          },
          ...(isManager
            ? [
                {
                  key: "assignedTo",
                  header: sw.Worker,
                  className: "whitespace-nowrap text-[var(--ink)]",
                  cell: (visit: (typeof visits)[number]) => visit.assignedTo.name,
                },
              ]
            : []),
          {
            key: "contact",
            header: "Contact",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
            cell: (visit) => (
              <>
                {visit.contactName ?? "—"}
                {visit.contactPhone && (
                  <span className="ml-1">({visit.contactPhone})</span>
                )}
              </>
            ),
          },
          {
            key: "job",
            header: "Job",
            className: "whitespace-nowrap",
            cell: (visit) =>
              visit.job ? (
                <Link href={`/jobs/${linkRef(visit.job.jobNumber, visit.job.id)}`} className="mono font-semibold text-[var(--accent)] hover:underline">
                  {docNo(visit.job.jobNumber)}
                </Link>
              ) : (
                <span className="text-[var(--ink-muted)]">—</span>
              ),
          },
          {
            key: "status",
            header: "Status",
            className: "whitespace-nowrap",
            cell: (visit) => statusBadge(visit),
          },
        ]}
        actions={renderVisitActions}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="visits"
        hrefForPage={visitsHref}
        pageSize={pageSize}
        hrefForSize={visitsHrefSize}
      />

      {/* This month, for the people who plan the visits. */}
      {isManager && typeBreakdown.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className={cardClass}>
            <p className={cardHead}>Visits by type this month</p>
            {typeBreakdown.length === 0 ? (
              <p className="px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">No visits this month.</p>
            ) : (
              <div className="space-y-2.5 px-4 py-3">
                {typeBreakdown.map(({ type, count, label }) => {
                  const pct = monthVisits.length > 0 ? Math.round((count / monthVisits.length) * 100) : 0;
                  return (
                    <div key={type}>
                      <div className="mb-1 flex items-baseline justify-between gap-3 text-[0.8125rem]">
                        <span className="font-medium text-[var(--ink)]">{label}</span>
                        <span className="font-semibold tabular-nums text-[var(--ink)]">{count} <span className="font-normal text-[var(--ink-muted)]">({pct}%)</span></span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--panel-strong)]">
                        <div className="h-full rounded-full bg-[var(--accent)]/60" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className={`${cardClass} lg:col-span-2`}>
            <p className={cardHead}>Visits by technician this month</p>
            <DataTable
              frameless
              rows={staffRows}
              getRowKey={(row) => row.id}
              empty="No visits given to anyone this month."
              renderMobileCard={(row) => (
                <div className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{row.name}</p>
                    <p className={`shrink-0 text-[0.9375rem] font-bold tabular-nums ${rateClass(row)}`}>
                      {row.completed + row.failed > 0 ? `${row.rate}%` : "—"}
                    </p>
                  </div>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                    {row.total} visits, {row.pending} still to do, {row.completed} completed{row.failed > 0 ? `, ${row.failed} failed` : ""}
                  </p>
                </div>
              )}
              columns={[
                {
                  key: "staff",
                  header: sw.Worker,
                  cell: (row) => (
                    <>
                      <p className="font-medium text-[var(--ink)]">{row.name}</p>
                      <p className="text-[0.75rem] capitalize text-[var(--ink-muted)]">{row.role.replace(/_/g, " ").toLowerCase()}</p>
                    </>
                  ),
                },
                { key: "total", header: "Visits", align: "right", className: "font-semibold tabular-nums whitespace-nowrap text-[var(--ink)]", cell: (row) => row.total },
                { key: "pending", header: "Still to do", align: "right", className: "tabular-nums whitespace-nowrap text-[var(--ink-muted)]", cell: (row) => row.pending },
                { key: "completed", header: "Completed", align: "right", className: "tabular-nums whitespace-nowrap font-semibold text-emerald-700 dark:text-emerald-400", cell: (row) => row.completed },
                {
                  key: "failed",
                  header: "Failed",
                  align: "right",
                  className: "tabular-nums whitespace-nowrap",
                  cell: (row) => <span className={row.failed > 0 ? "font-semibold text-red-600 dark:text-red-400" : "text-[var(--ink-muted)]"}>{row.failed}</span>,
                },
                {
                  key: "rate",
                  header: "Share completed",
                  align: "right",
                  className: "whitespace-nowrap",
                  cell: (row) => (
                    <span className={`font-bold tabular-nums ${rateClass(row)}`}>
                      {row.completed + row.failed > 0 ? `${row.rate}%` : "—"}
                    </span>
                  ),
                },
              ]}
            />
          </div>
        </div>
      )}
    </ListPageLayout>
  );
}

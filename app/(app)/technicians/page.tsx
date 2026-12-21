// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import { loadScreenWords } from "@/lib/trades/screen-words";
import { currentStage } from "@/lib/trades/stage-moves";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { tradeWordsFor } from "@/lib/trades/words";
import { canFollow } from "@/lib/nav/page-guards";
import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";


import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { JobStatusBadge, statusStripClass } from "@/components/jobs/JobStatusBadge";
import { JOB_STATUSES, UI_JOB_STATUSES, JobStatus, ACTIVE_JOB_STATUSES } from "@/lib/job-status";
import { formatEATMediumDate } from "@/lib/date-eat";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { Role } from "@prisma/client";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { ServiceHubNav } from "@/components/service/ServiceHubNav";
import { StatCards } from "@/components/ui/StatCards";
import { icontains } from "@/lib/db/search";
import { OVERDUE_FACTS_SELECT, OVERDUE_FALLBACK_DAYS, isJobOverdue } from "@/lib/jobs/overdue";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";
import { staffStatusWords } from "@/lib/trades/status-words";

function deviceName(brand?: string | null, model?: string | null) {
  return shownDeviceName(brand, model) || null;
}

const deviceLabel: Record<string, string> = {
  PHONE_ANDROID: "Android",
  PHONE_IPHONE: "iPhone",
  TABLET: "Tablet",
  WINDOWS_PC: "Windows",
  MAC: "Mac",
  OTHER: "Other",
};


type SearchParams = {
  q?: string;
  status?: string;
  ready?: string;
  dismiss?: string;
  page?: string;
  size?: string;
};

const ACTIVE_BOARD_STATUSES = [
  "RECEIVED",
  "DIAGNOSING",
  "REFERRED",
  "AWAITING_APPROVAL",
  "IN_REPAIR",
  "READY_FOR_PICKUP",
];


const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

function days(n: number) {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

// Coloured text, not a badge: the status badge is the one badge per row.
function priorityBand(overdue: boolean, ready: boolean, ageDays: number) {
  if (overdue) return { label: "Overdue", tone: "font-semibold text-red-600 dark:text-red-400" };
  if (ready) return { label: "Approved", tone: "font-semibold text-emerald-700 dark:text-emerald-400" };
  if (ageDays >= 2) return { label: "Medium", tone: "text-amber-700 dark:text-amber-400" };
  return { label: "Normal", tone: "text-[var(--ink-muted)]" };
}

function shortText(value: string | null, max = 78) {
  if (!value) return "No issue summary provided";
  if (value.length <= max) return value;
  return `${value.slice(0, max).trimEnd()}...`;
}

export default async function TechniciansPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);
  const tradeStages = sw.staged ? (await loadOrgTrade(orgId)).stages : null;
  const stageOf = (job: { status: JobStatus; stageKey?: string | null }) =>
    tradeStages && job.status !== "CLOSED" ? currentStage(tradeStages, { status: job.status, stageKey: job.stageKey ?? null })?.label : undefined;
  const statusOptionLabel = staffStatusWords(org.tradeKey);
  const words = tradeWordsFor(org.tradeKey);
  const filters = await searchParams;
  const page = parsePage(filters.page);
  const pageSize = parsePageSize(filters.size);

  // A removed technician is not counted; jobs that name one still show the name.
  const [totalTechs, internalCount, externalCount] = await Promise.all([
    prisma.user.count({ where: { orgId, deletedAt: null, role: { in: ["TECHNICIAN_INTERNAL", "TECHNICIAN_EXTERNAL"] } } }).catch(readFailed("(app)/technicians/page.tsx", 0)),
    prisma.user.count({ where: { orgId, deletedAt: null, role: "TECHNICIAN_INTERNAL" } }).catch(readFailed("(app)/technicians/page.tsx", 0)),
    prisma.user.count({ where: { orgId, deletedAt: null, role: "TECHNICIAN_EXTERNAL" } }).catch(readFailed("(app)/technicians/page.tsx", 0)),
  ]);

  const validStatuses = new Set<string>(JOB_STATUSES);
  const statusFilter = filters.status && validStatuses.has(filters.status as JobStatus)
    ? (filters.status as JobStatus)
    : undefined;

  function routeWith(next: Partial<Record<keyof SearchParams, string>>) {
    const params = new URLSearchParams();
    const entries: Array<[keyof SearchParams, string | undefined]> = [
      ["q", filters.q],
      ["status", filters.status],
      ["ready", filters.ready],
      ["dismiss", filters.dismiss],
    ];
    for (const [key, value] of entries) {
      const update = next[key];
      const finalValue = update !== undefined ? update : value;
      if (finalValue && finalValue.trim().length > 0) {
        params.set(key, finalValue);
      }
    }
    const query = params.toString();
    return query ? `/technicians?${query}` : "/technicians";
  }

  // Someone limited to a branch sees that branch's jobs only (ADR-012); the
  // list of technicians itself stays the whole business.
  const where =
    user.role === "TECHNICIAN_EXTERNAL" || user.role === "TECHNICIAN_INTERNAL"
      ? { ...branchWhere(user), assignedToId: user.id }
      : {
          ...branchWhere(user),
          // Operations users need a board view across *all* technicians,
          // not just externally-referred jobs.
          assignedTo: {
            is: {
              role: { in: [Role.TECHNICIAN_EXTERNAL, Role.TECHNICIAN_INTERNAL] },
            },
          },
        };

  // Every open job this person may see: the whole business for an admin or
  // operations user, their own for a technician. The cards and the workload
  // count these, whatever tab, search or page of the list is showing.
  const openWhere = {
    orgId,
    ...where,
    status: { in: ACTIVE_BOARD_STATUSES as JobStatus[] },
  };

  const jobWhere = {
    orgId,
    ...where,
    AND: [
      statusFilter
        ? { status: statusFilter }
        : { status: { in: ACTIVE_BOARD_STATUSES as JobStatus[] } },
      ...(filters.ready === "1"
        ? [{ status: "IN_REPAIR" as JobStatus, clientApproved: true }]
        : []),
    ],
    ...(filters.q
      ? {
          OR: [
            { jobNumber: icontains(filters.q) },
            { brand: icontains(filters.q) },
            { model: icontains(filters.q) },
          ],
        }
      : {}),
  };

  const total = await prisma.job.count({ where: jobWhere }).catch(readFailed("(app)/technicians/page.tsx", 0));
  const pageView = paginationView(page, total, pageSize);

  const jobs = await prisma.job.findMany({
    where: jobWhere,
    orderBy: { receivedAt: "desc" },
    include: {
      assignedTo: { select: { name: true } },
    },
    skip: pageView.skip,
    take: pageView.take,
  });

  const now = new Date();
  const normalized = jobs
    .map((job) => {
    const extendedJob = job as typeof job & { timelineNote?: string | null };
    const ageDays = Math.floor((job.updatedAt.getTime() - job.receivedAt.getTime()) / (1000 * 60 * 60 * 24));
    const elapsedMinutes = Math.max(0, Math.floor((job.updatedAt.getTime() - job.receivedAt.getTime()) / (1000 * 60)));
    const etaMinutes = job.timelineMaxMinutes ?? job.timelineMinMinutes ?? null;
    const etaProgress = etaMinutes ? clamp((elapsedMinutes / etaMinutes) * 100, 0, 180) : null;
    const ready = job.status === "IN_REPAIR" && job.clientApproved === true;
    // The shared rule (lib/jobs/overdue), the one the Jobs list uses: past the
    // promised time, or over a week with no promise.
    const overdue = isJobOverdue(job, now);
    const priority = priorityBand(overdue, ready, ageDays);
    return {
      ...job,
      ageDays,
      ready,
      overdue,
      etaProgress,
      elapsedMinutes,
      priority,
      timelineNote: extendedJob.timelineNote ?? null,
    };
    });

  const sortedJobs = [...normalized].sort((a, b) => {
    if (a.ready !== b.ready) return Number(b.ready) - Number(a.ready);
    if (a.overdue !== b.overdue) return Number(b.overdue) - Number(a.overdue);
    return b.ageDays - a.ageDays;
  });

  // KPIs/spotlight stay computed from the whole in-memory-filtered set; only the
  // displayed work-queue rows are paginated.
  const pageRows = sortedJobs;
  const jobsHrefFilters = {
    q: filters.q ?? "",
    status: filters.status ?? "",
    ready: filters.ready ?? "",
    dismiss: filters.dismiss ?? "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const jobsHref = pageHrefBuilder("/technicians", jobsHrefFilters);
  const jobsHrefSize = sizeHrefBuilder("/technicians", jobsHrefFilters);

  // One small read of every open job (no client, no price) gives the cards,
  // the tab counts and the workload. They were counted from the list's own
  // filter, so "Active jobs" changed with the tab, and the workload was added
  // up from the rows on the page being shown.
  const openJobs = await prisma.job.findMany({
    where: openWhere,
    select: {
      ...OVERDUE_FACTS_SELECT,
      clientApproved: true,
      assignedToId: true,
      assignedTo: { select: { name: true } },
    },
  });
  const isReady = (job: (typeof openJobs)[number]) => job.status === "IN_REPAIR" && job.clientApproved === true;
  const assignedCount = openJobs.length;
  const readyCount = openJobs.filter(isReady).length;
  const inRepairCount = openJobs.filter((job) => job.status === "IN_REPAIR").length;
  const overdueCount = openJobs.filter((job) => isJobOverdue(job, now)).length;
  const awaitingApprovalCount = openJobs.filter((job) => job.status === "AWAITING_APPROVAL").length;

  // Per-tech workload (admin/ops visibility), across the whole business, or
  // across their branch for someone limited to one.
  const isAdmin = user.role === "ADMIN" || user.role === "OPS";
  const techWorkloadMap = new Map<string, { key: string; name: string; active: number; inRepair: number; awaiting: number; overdue: number; ready: number }>();
  if (isAdmin) {
    for (const job of openJobs) {
      // By person, not by name: two technicians can share a name.
      const key = job.assignedToId ?? "unassigned";
      if (!techWorkloadMap.has(key)) techWorkloadMap.set(key, { key, name: job.assignedTo?.name ?? "Unassigned", active: 0, inRepair: 0, awaiting: 0, overdue: 0, ready: 0 });
      const entry = techWorkloadMap.get(key)!;
      entry.active++;
      if (job.status === "IN_REPAIR") entry.inRepair++;
      if (job.status === "AWAITING_APPROVAL") entry.awaiting++;
      if (isJobOverdue(job, now)) entry.overdue++;
      if (isReady(job)) entry.ready++;
    }
  }
  const techWorkload = Array.from(techWorkloadMap.values()).sort((a, b) => b.active - a.active);
  const maxActive = Math.max(1, ...techWorkload.map((t) => t.active));
  const dismissedSpotlightIds = new Set(
    (filters.dismiss ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean),
  );
  const spotlightJobs = sortedJobs
    .filter(
      (job) =>
        !dismissedSpotlightIds.has(job.id) &&
        (ACTIVE_JOB_STATUSES as readonly string[]).includes(job.status),
    )
    .slice(0, 3);
  const spotlightJobIds = new Set(spotlightJobs.map((j) => j.id));
  function dismissSpotlightReturnTo(jobId: string) {
    const merged = new Set([...dismissedSpotlightIds, jobId]);
    return routeWith({ dismiss: Array.from(merged).join(",") });
  }
  const boardReturnTo = routeWith({});
  const _hasActiveFilters = Boolean(filters.q || filters.status || filters.ready);
  const quickActions = [
    { href: routeWith({ ready: "1", status: "" }), label: "Approved", count: readyCount, active: filters.ready === "1" },
    { href: routeWith({ status: "IN_REPAIR", ready: "" }), label: statusOptionLabel.IN_REPAIR, count: inRepairCount, active: filters.status === "IN_REPAIR" && filters.ready !== "1" },
    { href: routeWith({ status: "AWAITING_APPROVAL", ready: "" }), label: statusOptionLabel.AWAITING_APPROVAL, count: awaitingApprovalCount, active: filters.status === "AWAITING_APPROVAL" },
  ];
  return (
    <ListPageLayout topBar={<ServiceHubNav viewer={{ role: user.role, permissions: user.permissions ?? [] }} workersLabel={sw.staged ? sw.Workers : undefined} />}>
      {/* ── Mobile KPI strip ── */}
      <div className="grid grid-cols-4 divide-x divide-[var(--line)] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] lg:hidden">
        {([
          { label: words.Workers, value: totalTechs },
          { label: "Active jobs", value: assignedCount },
          { label: "Ready", value: readyCount },
          { label: "Overdue", value: overdueCount },
        ] as const).map(({ label, value }) => (
          <div key={label} className="flex flex-col items-center py-3">
            <p className="text-[1.375rem] font-bold leading-none tabular-nums text-[var(--ink)]">{value}</p>
            <p className="mt-0.5 text-[0.6875rem] text-[var(--ink-muted)]">{label}</p>
          </div>
        ))}
      </div>

      {/* ── Desktop KPI cards ── */}
      <StatCards
        columns={4}
        cards={[
          { key: "techs", label: words.Workers, value: totalTechs, sub: `${internalCount} in-house, ${externalCount} outside`, muted: totalTechs === 0 },
          { key: "active", label: "Active jobs", value: assignedCount, sub: "Assigned and still open", tone: "accent", muted: assignedCount === 0 },
          // "Approved": the client agreed and the repair is under way. It was "Ready
          // to finish", beside the status "Ready" for pickup (AL3a).
          { key: "ready", label: "Approved", value: readyCount, sub: sw.staged ? "Client agreed, under way" : "Client agreed, in repair", tone: "good", muted: readyCount === 0 },
          { key: "overdue", label: "Overdue", value: overdueCount, sub: `Past the promised time, or over ${OVERDUE_FALLBACK_DAYS} days`, tone: "crit", muted: overdueCount === 0 },
        ]}
      />

      {/* ── Per-tech workload (admin/ops only) ── */}
      {isAdmin && techWorkload.length > 0 && (
        <div className={cardClass}>
          <div className={`flex items-center justify-between gap-3 ${cardHeadClass}`}>
            <h2>{words.Worker} workload</h2>
            {canFollow("/settings/users", user) ? <Link href="/settings/users" className="text-[0.75rem] font-semibold text-[var(--accent)] hover:underline">Manage {words.workers}</Link> : null}
          </div>
          <div className="divide-y divide-[var(--line)]">
            {techWorkload.map((tech) => (
              <div key={tech.key} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3">
                {/* Avatar */}
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--panel-strong)] text-[0.75rem] font-bold text-[var(--ink-muted)]">
                  {tech.name[0]?.toUpperCase() ?? "?"}
                </div>
                {/* Name + load bar */}
                <div className="min-w-[9rem] flex-1">
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 truncate text-[0.8125rem] font-semibold text-[var(--ink)]">{tech.name}</p>
                    <p className="shrink-0 text-[0.75rem] font-semibold tabular-nums text-[var(--ink)]">{tech.active} active</p>
                  </div>
                  <div className="mt-1 flex items-center gap-1">
                    {/* Load bar */}
                    {/* Load against the busiest technician. Split by each person's
                        own total, every bar was full and everyone looked
                        equally loaded; the breakdown is in the text beside it. */}
                    <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--panel-strong)]">
                      <div className="h-full rounded-full bg-[var(--accent)]/70" style={{ width: `${Math.max(4, Math.round((tech.active / maxActive) * 100))}%` }} />
                    </div>
                  </div>
                </div>
                {/* The breakdown; wraps under the bar on a phone. */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 max-sm:w-full max-sm:pl-12">
                  {tech.inRepair > 0 && <span className="text-[0.75rem] text-[var(--ink-muted)]">{tech.inRepair} in repair</span>}
                  {tech.awaiting > 0 && <span className="text-[0.75rem] text-amber-700 dark:text-amber-400">{tech.awaiting} awaiting approval</span>}
                  {tech.ready > 0 && <span className="text-[0.75rem] text-emerald-700 dark:text-emerald-400">{tech.ready} approved</span>}
                  {tech.overdue > 0 && <span className="text-[0.75rem] font-semibold text-red-600 dark:text-red-400">{tech.overdue} overdue</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Toolbar: search and links, then underline tabs; rare statuses under More. */}
      <section className="dc-card">
        <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
          <form method="GET" action="/technicians" className="relative w-full max-w-sm">
            {/* Everything already narrowed by rides along, or a search widens the list back out. */}
            {filters.status && <input type="hidden" name="status" value={filters.status} />}
            {filters.ready && <input type="hidden" name="ready" value={filters.ready} />}
            {filters.dismiss && <input type="hidden" name="dismiss" value={filters.dismiss} />}
            {filters.size && <input type="hidden" name="size" value={filters.size} />}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              name="q"
              defaultValue={filters.q}
              aria-label="Search jobs"
              placeholder={`Search job number or ${sw.item}`}
              className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
            />
          </form>
          {filters.q ? (
            <Link href={routeWith({ q: "" })} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <Link
              href={user.role === "TECHNICIAN_EXTERNAL" ? "/technicians/payouts" : `/jobs?status=IN_REPAIR&returnTo=${encodeURIComponent(boardReturnTo)}`}
              className="text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              {user.role === "TECHNICIAN_EXTERNAL" ? "My payouts" : "Timeline notes"}
            </Link>
            <Link href="/jobs" className="text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">All jobs</Link>
          </div>
        </div>
        {(() => {
          const activeStatus = filters.status && (UI_JOB_STATUSES as readonly string[]).includes(filters.status) ? filters.status : "";
          const readyActive = filters.ready === "1";
          const tab = (active: boolean) =>
            `relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
              active
                ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`;
          const bubble = (n: number, active: boolean) =>
            n > 0 ? <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>{n}</span> : null;
          const allActive = !activeStatus && !readyActive;
          const rest = UI_JOB_STATUSES.filter((st) => st !== "IN_REPAIR" && st !== "AWAITING_APPROVAL");
          const restActive = rest.find((st) => st === activeStatus);
          return (
            <nav aria-label="Filter by status" className="mt-2 flex flex-wrap items-center gap-x-0.5 border-b border-[var(--line)] px-2">
              <Link href={routeWith({ status: "", ready: "" })} className={tab(allActive)}>All active {allActive ? bubble(total, true) : null}</Link>
              {quickActions.map((action) => (
                <Link key={action.label} href={action.href} className={tab(action.active)}>
                  {action.label} {bubble(action.count, action.active)}
                </Link>
              ))}
              <details data-popup-menu className="group relative">
                <summary className={`${tab(Boolean(restActive))} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                  {restActive ? statusOptionLabel[restActive] : "More"}
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="transition group-open:rotate-180"><path d="M5 7 1.5 3h7z" fill="currentColor" /></svg>
                </summary>
                <div className="absolute left-0 top-full z-20 mt-1 min-w-[11rem] rounded-xl border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg">
                  {rest.map((st) => (
                    <Link key={st} href={routeWith({ status: st, ready: "" })} className={`flex items-center rounded-lg px-3 py-2 text-[0.8125rem] hover:bg-[var(--panel-strong)] ${activeStatus === st ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                      {statusOptionLabel[st]}
                    </Link>
                  ))}
                </div>
              </details>
            </nav>
          );
        })()}
      </section>

      {/* Assigned jobs */}
      <section className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] xl:overflow-clip">
        <DataTable stickyHeader
          frameless
          rows={pageRows}
          getRowKey={(job) => job.id}
          empty="No jobs here. Try another tab or a different search."
          rowClassName={(job) => (spotlightJobIds.has(job.id) ? "bg-[var(--accent)]/[0.04]" : undefined)}
          renderSectionRow={(job, idx) => {
            const isFirstNonSpotlight =
              !spotlightJobIds.has(job.id) && idx > 0 && spotlightJobIds.has(pageRows[idx - 1].id);
            return isFirstNonSpotlight ? (
              <div className="border-t-2 border-dashed border-[var(--accent)]/20" aria-hidden="true" />
            ) : null;
          }}
          renderMobileCard={(job) => {
            const isSpotlight = spotlightJobIds.has(job.id);
            const device = deviceName(job.brand, job.model) ?? deviceLabel[job.deviceType as keyof typeof deviceLabel] ?? job.deviceType;
            return (
              <Link
                href={`/jobs/${linkRef(job.jobNumber, job.id)}?returnTo=${encodeURIComponent(boardReturnTo)}`}
                className={`relative block px-4 py-3 pl-5 transition-colors active:bg-[var(--panel-strong)]/50 ${isSpotlight ? "bg-[var(--accent)]/[0.04]" : "bg-[var(--panel)]"}`}
              >
                <span className={`absolute inset-y-0 left-0 w-[3px] ${isSpotlight ? "bg-[var(--accent)]" : statusStripClass(job.status)}`} aria-hidden="true" />
                {/* Line 1: what it is and where it stands. Line 2: the quieter facts. */}
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{device}</p>
                  <JobStatusBadge status={job.status} label={stageOf(job)} />
                </div>
                <p className="mt-0.5 flex flex-wrap gap-x-2 text-[0.8125rem] text-[var(--ink-muted)]">
                  <span className="mono">{docNo(job.jobNumber)}</span>
                  <span>{job.assignedTo?.name ?? "Unassigned"}</span>
                  <span className="tabular-nums">{days(job.ageDays)}</span>
                  {job.overdue ? <span className="font-semibold text-red-600 dark:text-red-400">Overdue</span> : null}
                </p>
                {job.timelineNote ? (
                  <p className="mt-0.5 truncate text-[0.75rem] text-amber-700 dark:text-amber-400">Delay: {shortText(job.timelineNote, 40)}</p>
                ) : null}
              </Link>
            );
          }}
          columns={[
            {
              key: "strip",
              headerClassName: "w-[3px] !p-0",
              className: "w-[3px] !p-0",
              cell: (job) => (
                <div
                  className={`h-full min-h-[3rem] w-[3px] ${spotlightJobIds.has(job.id) ? "bg-[var(--accent)]" : statusStripClass(job.status)}`}
                  aria-hidden="true"
                />
              ),
            },
            {
              key: "device",
              header: sw.Item,
              cell: (job) => (
                <div className="min-w-0 max-w-[18rem]">
                  <Link
                    href={`/jobs/${linkRef(job.jobNumber, job.id)}?returnTo=${encodeURIComponent(dismissSpotlightReturnTo(job.id))}`}
                    className="block truncate font-semibold text-[var(--ink)] transition-colors hover:text-[var(--accent)]"
                  >
                    {deviceName(job.brand, job.model) ?? deviceLabel[job.deviceType as keyof typeof deviceLabel] ?? job.deviceType}
                  </Link>
                  <p className="flex items-center gap-1 text-[0.75rem] text-[var(--ink-muted)]">
                    {spotlightJobIds.has(job.id) && <svg viewBox="0 0 24 24" fill="currentColor" className="h-2.5 w-2.5 shrink-0 text-[var(--accent)]" aria-label="Priority" role="img"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>}
                    <span className="mono">{docNo(job.jobNumber)}</span>
                  </p>
                </div>
              ),
            },
            {
              key: "status",
              header: "Status",
              cell: (job) => <JobStatusBadge status={job.status} label={stageOf(job)} />,
            },
            {
              key: "assigned",
              header: words.Worker,
              className: "text-[var(--ink-muted)]",
              cell: (job) => job.assignedTo?.name ?? "—",
            },
            {
              key: "received",
              header: "Received",
              headerClassName: "hidden xl:table-cell",
              className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
              cell: (job) => formatEATMediumDate(job.receivedAt),
            },
            {
              key: "age",
              header: "Waiting / due",
              cell: (job) => (
                <>
                  <p className="whitespace-nowrap tabular-nums text-[var(--ink-muted)]">{days(job.ageDays)}</p>
                  {job.repairTimeline ? (
                    <p className="text-[var(--accent)]">Estimate: {job.repairTimeline.charAt(0).toLowerCase() + job.repairTimeline.slice(1)}</p>
                  ) : null}
                  {typeof job.etaProgress === "number" ? (
                    <div className="mt-1 h-1 w-20 rounded-full bg-[var(--line)]">
                      <div className={`h-1 rounded-full ${job.etaProgress >= 100 ? "bg-[var(--accent)]" : "bg-[var(--ink)]"}`} style={{ width: `${Math.min(job.etaProgress, 100)}%` }} />
                    </div>
                  ) : null}
                </>
              ),
            },
            {
              key: "priority",
              header: "Priority",
              cell: (job) => (
                <span className={`whitespace-nowrap text-[0.8125rem] ${job.priority.tone}`}>{job.priority.label}</span>
              ),
            },
          ]}
          actions={(job) =>
            job.status === "IN_REPAIR" || job.status === "READY_FOR_PICKUP" ? (
              <Link
                href={`/jobs/${linkRef(job.jobNumber, job.id)}?returnTo=${encodeURIComponent(boardReturnTo)}`}
                className="whitespace-nowrap text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline"
              >
                Complete
              </Link>
            ) : (
              <Link
                href={`/jobs/${linkRef(job.jobNumber, job.id)}?returnTo=${encodeURIComponent(boardReturnTo)}`}
                className="whitespace-nowrap text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                Open
              </Link>
            )
          }
        />

        <TablePagination
          page={pageView.page}
          totalPages={pageView.totalPages}
          rangeStart={pageView.rangeStart}
          rangeEnd={pageView.rangeEnd}
          total={pageView.total}
          unit="jobs"
          hrefForPage={jobsHref}
          pageSize={pageSize}
          hrefForSize={jobsHrefSize}
        />
      </section>
    </ListPageLayout>
  );
}

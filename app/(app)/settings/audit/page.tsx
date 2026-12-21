import Link from "next/link";
import { redirect } from "next/navigation";

import { auditPage } from "@/lib/audit/read";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { formatEATDateTime } from "@/lib/date-eat";
import { plainCode, plainDetails } from "@/lib/ui/plain-words";
import { JOB_STATUSES, type JobStatus } from "@/lib/job-status";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { staffStatusLabel } from "@/lib/trades/status-words";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

export default async function SettingsAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ action?: string; page?: string; size?: string; source?: string; }>;
}) {
  const { user, orgId } = await requireOrgSession();
  if (user.role !== "ADMIN") redirect("/settings");
  // A business with stages reads a job status in its own words, not repair's.
  const sw = await loadScreenWords(orgId);
  const detailWords = {
    status: (code: string) =>
      sw.staged && (JOB_STATUSES as readonly string[]).includes(code) ? staffStatusLabel(code as JobStatus, "staged") : null,
  };

  const params = await searchParams;
  const action = typeof params.action === "string" ? params.action.trim() : "";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  // Two parts of one record: the system record, and the history of jobs.
  const source = params.source === "job" ? ("job" as const) : ("system" as const);
  // The download is the part on screen, with the same "what was done" choice.
  const exportHref = `/api/audit/export?${new URLSearchParams({ source, ...(action ? { action } : {}) }).toString()}`;
  // A record that cannot be read is an error, not an empty list that reads as
  // "nothing happened".
  const { total: eventsTotal, rows: events, actions: actionOptions } = await auditPage({
    orgId,
    source,
    ...(action ? { action } : {}),
    page,
    pageSize,
  });

  const pageView = paginationView(page, eventsTotal, pageSize);
  const auditHrefFilters = { action, source: source === "job" ? "job" : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const auditHref = pageHrefBuilder("/settings/audit", auditHrefFilters);
  const auditHrefSize = sizeHrefBuilder("/settings/audit", auditHrefFilters);

  const actorIds = Array.from(new Set(events.map((event) => event.actorUserId).filter(Boolean))) as string[];
  const actors = actorIds.length
    ? await prisma.user.findMany({ where: { id: { in: actorIds }, orgId }, select: { id: true, name: true, email: true } }).catch(readFailed("(app)/settings/audit/page.tsx", []))
    : [];
  const actorMap = new Map(actors.map((actor) => [actor.id, actor]));

  const tabs = [["system", "Settings, billing and documents"], ["job", "Job history"]] as const;

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
        <div className="flex flex-wrap items-end gap-2 px-3 pt-3">
          <form className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
            {source === "job" ? <input type="hidden" name="source" value="job" /> : null}
            <div className="min-w-0 flex-1 sm:max-w-sm">
              <label htmlFor="audit-action" className="mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]">What was done</label>
              <select id="audit-action" name="action" defaultValue={action} className="h-9 w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-[0.8125rem] text-[var(--ink)]">
                <option value="">Everything</option>
                {actionOptions.map((item) => (
                  <option key={item} value={item}>{plainCode(item)}</option>
                ))}
              </select>
            </div>
            <button type="submit" className="btn-premium-secondary h-9 rounded-lg px-3 text-[0.8125rem] font-semibold">
              Show
            </button>
          </form>
          <a href={exportHref} className="btn-premium-secondary inline-flex h-9 items-center rounded-lg px-3 text-[0.8125rem] font-semibold">
            Export CSV
          </a>
        </div>
        <nav aria-label="Part of the record" className="mt-2 flex flex-wrap items-center gap-x-0.5 px-2">
          {tabs.map(([key, label]) => (
            <Link
              key={key}
              href={key === "job" ? "/settings/audit?source=job" : "/settings/audit"}
              aria-current={source === key ? "page" : undefined}
              className={`relative inline-flex items-center px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
                source === key
                  ? "text-[var(--ink)] after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>

      <DataTable stickyHeader
        className="doc-list"
        rows={events}
        getRowKey={(event) => event.id}
        empty={source === "job" ? "No job history yet." : "Nothing recorded yet."}
        columns={[
          {
            key: "when",
            header: "When",
            className: "whitespace-nowrap align-top text-[0.75rem] text-[var(--ink-muted)]",
            cell: (event) => formatEATDateTime(event.createdAt),
          },
          {
            key: "action",
            header: "What was done",
            className: "align-top",
            cell: (event) => (
              <div className="min-w-0 max-w-[260px]">
                <p className="font-semibold text-[var(--ink)]">{plainCode(event.action)}</p>
                <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{event.summary ?? "-"}</p>
                {/* Below xl the record column is hidden, so it is said here. */}
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] xl:hidden" title={event.entityId ?? undefined}>{plainCode(event.entityType)}</p>
              </div>
            ),
          },
          {
            key: "actor",
            header: "Who",
            className: "min-w-[11rem] align-top text-[0.75rem] text-[var(--ink-muted)]",
            cell: (event) => {
              const actor = event.actorUserId ? actorMap.get(event.actorUserId) : null;
              return actor ? (
                <span>{actor.name}<br /><span className="break-all">{actor.email}</span></span>
              ) : (
                event.actorUserId ?? "-"
              );
            },
          },
          {
            key: "entity",
            header: "Record",
            headerClassName: "hidden xl:table-cell",
            className: "hidden align-top xl:table-cell",
            cell: (event) => (
              <>
                {/* The record id is kept for tracing, on hover, not in the row. */}
                <p className="font-semibold text-[var(--ink)]" title={event.entityId ?? undefined}>{plainCode(event.entityType)}</p>
              </>
            ),
          },
          {
            key: "after",
            header: "Details",
            className: "max-w-[260px] align-top text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]",
            cell: (event) => plainDetails(event.afterJson, detailWords),
          },
        ]}
        renderMobileCard={(event) => {
          const actor = event.actorUserId ? actorMap.get(event.actorUserId) : null;
          return (
            <div className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{plainCode(event.action)}</p>
                <span className="shrink-0 whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]">{formatEATDateTime(event.createdAt)}</span>
              </div>
              {event.summary && <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{event.summary}</p>}
              <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{actor ? actor.name : event.actorUserId ?? "-"}, {plainCode(event.entityType)}</p>
              <p className="mt-1 line-clamp-2 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">{plainDetails(event.afterJson, detailWords)}</p>
            </div>
          );
        }}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="entries"
        hrefForPage={auditHref}
          pageSize={pageSize}
          hrefForSize={auditHrefSize}
      />
    </div>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";

import { auditPage } from "@/lib/audit/read";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { plainCode, plainDetails } from "@/lib/ui/plain-words";

export const dynamic = "force-dynamic";

export default async function SettingsAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ action?: string; page?: string; size?: string; source?: string; }>;
}) {
  const { user, orgId } = await requireOrgSession();
  if (user.role !== "ADMIN") redirect("/settings");

  const params = await searchParams;
  const action = typeof params.action === "string" ? params.action.trim() : "";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const exportHref = `/api/audit/export${action ? `?action=${encodeURIComponent(action)}` : ""}`;

  // Two parts of one record: the system record, and the history of jobs.
  const source = params.source === "job" ? ("job" as const) : ("system" as const);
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
    ? await prisma.user.findMany({ where: { id: { in: actorIds }, orgId }, select: { id: true, name: true, email: true } }).catch(() => [])
    : [];
  const actorMap = new Map(actors.map((actor) => [actor.id, actor]));

  const fmt = (d: Date) => d.toLocaleString("en-UG", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-4">
      <div className="dc-card overflow-hidden xl:overflow-clip px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[0.8125rem] font-bold text-[var(--ink)]">Audit Timeline</p>
          </div>
          <a href={exportHref} className="btn-premium-secondary rounded-lg px-3 py-1.5 text-xs font-semibold">
            ↓ Export CSV
          </a>
        </div>
      </div>

      <nav aria-label="Part of the record" className="flex gap-2 text-[0.8125rem]">
        {([["system", "Settings, billing and documents"], ["job", "Job history"]] as const).map(([key, label]) => (
          <Link
            key={key}
            href={key === "job" ? "/settings/audit?source=job" : "/settings/audit"}
            aria-current={source === key ? "page" : undefined}
            className={`rounded-lg border px-3 py-1.5 font-semibold ${source === key ? "border-[var(--accent)] text-[var(--ink)]" : "border-[var(--line)] text-[var(--ink-muted)]"}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      <form className="dc-card px-3 py-2.5">
        {source === "job" ? <input type="hidden" name="source" value="job" /> : null}
        <div className="grid gap-3 md:grid-cols-[1fr_auto]">
          <select name="action" aria-label="Action" defaultValue={action} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)]">
            <option value="">All actions</option>
            {actionOptions.map((item) => (
              <option key={item} value={item}>{plainCode(item)}</option>
            ))}
          </select>
          <button type="submit" className="btn-premium-secondary rounded-lg px-4 py-2 text-sm font-semibold">
            Apply filter
          </button>
        </div>
      </form>

      <DataTable stickyHeader
        className="doc-list"
        rows={events}
        getRowKey={(event) => event.id}
        empty={source === "job" ? "No job history yet." : "No audit events yet."}
        columns={[
          {
            key: "when",
            header: "When",
            className: "whitespace-nowrap align-top text-[0.75rem] text-[var(--ink-muted)]",
            cell: (event) => fmt(event.createdAt),
          },
          {
            key: "action",
            header: "Action",
            className: "align-top",
            cell: (event) => (
              <>
                <p className="font-semibold text-[var(--ink)]">{plainCode(event.action)}</p>
                <p className="mt-1 max-w-[240px] text-[0.75rem] text-[var(--ink-muted)]">{event.summary ?? "-"}</p>
              </>
            ),
          },
          {
            key: "actor",
            header: "Actor",
            className: "align-top text-[0.75rem] text-[var(--ink-muted)]",
            cell: (event) => {
              const actor = event.actorUserId ? actorMap.get(event.actorUserId) : null;
              return actor ? (
                <span>{actor.name}<br /><span className="mono">{actor.email}</span></span>
              ) : (
                event.actorUserId ?? "-"
              );
            },
          },
          {
            key: "entity",
            header: "Entity",
            className: "align-top",
            cell: (event) => (
              <>
                {/* The record id is kept for tracing, on hover, not in the row. */}
                <p className="font-semibold text-[var(--ink)]" title={event.entityId ?? undefined}>{plainCode(event.entityType)}</p>
              </>
            ),
          },
          {
            key: "after",
            header: "After",
            className: "max-w-[260px] align-top text-[0.75rem] text-[var(--ink-muted)]",
            cell: (event) => plainDetails(event.afterJson),
          },
        ]}
        renderMobileCard={(event) => {
          const actor = event.actorUserId ? actorMap.get(event.actorUserId) : null;
          return (
            <div className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{plainCode(event.action)}</p>
                <span className="shrink-0 whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]">{fmt(event.createdAt)}</span>
              </div>
              {event.summary && <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{event.summary}</p>}
              <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">{actor ? actor.name : event.actorUserId ?? "-"} · {plainCode(event.entityType)}</p>
              <p className="mt-1 line-clamp-2 text-[0.75rem] text-[var(--ink-muted)]">{plainDetails(event.afterJson)}</p>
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
        unit="events"
        hrefForPage={auditHref}
          pageSize={pageSize}
          hrefForSize={auditHrefSize}
      />
    </div>
  );
}

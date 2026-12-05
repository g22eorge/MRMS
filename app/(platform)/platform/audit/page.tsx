import { plainCode, plainDetails } from "@/lib/ui/plain-words";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { PLATFORM_ROUTES } from "@/lib/platform/routes";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {parsePage, paginationView, pageHrefBuilder, PAGE_SIZE, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";

export const dynamic = "force-dynamic";

export default async function PlatformAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ orgId?: string; action?: string; page?: string; size?: string; }>;
}) {
  await requirePlatformAdmin();

  const params = await searchParams;
  const orgId = typeof params.orgId === "string" ? params.orgId.trim() : "";
  const action = typeof params.action === "string" ? params.action.trim() : "";
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const exportParams = new URLSearchParams({ scope: "platform" });
  if (orgId) exportParams.set("orgId", orgId);
  if (action) exportParams.set("action", action);
  const exportHref = `/api/audit/export?${exportParams.toString()}`;

  const where = {
    ...(orgId ? { orgId } : {}),
    ...(action ? { action } : {}),
  };

  const total = await prisma.systemAuditEvent.count({ where }).catch(() => 0);
  const pageView = paginationView(page, total, pageSize);

  const pageRows = await prisma.systemAuditEvent.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: pageView.skip,
    take: pageView.take,
    select: {
      id: true,
      orgId: true,
      actorUserId: true,
      entityType: true,
      entityId: true,
      action: true,
      summary: true,
      beforeJson: true,
      afterJson: true,
      createdAt: true,
    },
  }).catch(() => []);

  const actorIds = Array.from(new Set(pageRows.map((event) => event.actorUserId).filter(Boolean))) as string[];
  const orgIds = Array.from(new Set(pageRows.map((event) => event.orgId).filter(Boolean))) as string[];
  const [actors, orgs] = await Promise.all([
    actorIds.length
      ? prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, email: true } }).catch(() => [])
      : Promise.resolve([]),
    orgIds.length
      ? prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, slug: true } }).catch(() => [])
      : Promise.resolve([]),
  ]);

  const allOrgs = await prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }).catch(() => []);
  const actorMap = new Map(actors.map((actor) => [actor.id, actor]));
  const orgMap = new Map(orgs.map((org) => [org.id, org]));
  const actionOptions = Array.from(new Set(pageRows.map((event) => event.action))).sort();
  const auditHrefFilters = { orgId, action,
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const auditHref = pageHrefBuilder("/platform/audit", auditHrefFilters);
  const auditHrefSize = sizeHrefBuilder("/platform/audit", auditHrefFilters);

  const fmt = (d: Date) => d.toLocaleString("en-UG", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[var(--ink)]">System Audit</h1>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">What was changed across every business, newest first.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={exportHref} className="rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">
            Export CSV
          </a>
          <Link href={PLATFORM_ROUTES.home} className="rounded-lg border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">
            Organisations
          </Link>
        </div>
      </div>

      <form className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
        <div className="grid gap-3 md:grid-cols-3">
          <select name="orgId" aria-label="Business" defaultValue={orgId} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)]">
            <option value="">All businesses</option>
            {allOrgs.map((org) => (
              <option key={org.id} value={org.id}>{org.name}</option>
            ))}
          </select>
          <select name="action" aria-label="Action" defaultValue={action} className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)]">
            <option value="">All actions</option>
            {actionOptions.map((item) => (
              <option key={item} value={item}>{plainCode(item)}</option>
            ))}
          </select>
          <button type="submit" className="rounded-lg bg-[var(--accent)]/20 px-3 py-2 text-sm font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/30">
            Apply filters
          </button>
        </div>
      </form>

      <DataTable stickyHeader
        rows={pageRows}
        getRowKey={(event) => event.id}
        empty={
          <>
            Nothing recorded yet.
          </>
        }
        columns={[
          {
            key: "when",
            header: "When",
            className: "align-top whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]",
            cell: (event) => fmt(event.createdAt),
          },
          {
            key: "action",
            header: "Action",
            className: "align-top",
            cell: (event) => (
              <>
                <p className="font-semibold text-[var(--ink)]">{plainCode(event.action)}</p>
                <p className="mt-1 max-w-[220px] text-[0.75rem] text-[var(--ink-muted)]">{event.summary ?? "—"}</p>
              </>
            ),
          },
          {
            key: "org",
            header: "Business",
            className: "align-top",
            cell: (event) => {
              const org = event.orgId ? orgMap.get(event.orgId) : null;
              return org ? (
                <Link href={PLATFORM_ROUTES.org(org.id)} className="font-medium text-[var(--ink)] hover:underline">{org.name}</Link>
              ) : (
                <span className="text-[0.75rem] text-[var(--ink-muted)]">{event.orgId ? "A business that no longer exists" : "All businesses"}</span>
              );
            },
          },
          {
            key: "actor",
            header: "Who",
            className: "align-top text-[0.75rem] text-[var(--ink-muted)]",
            cell: (event) => {
              const actor = event.actorUserId ? actorMap.get(event.actorUserId) : null;
              return actor ? <span>{actor.name}<br /><span>{actor.email}</span></span> : event.actorUserId ? "Someone no longer here" : "The system";
            },
          },
          {
            key: "entity",
            header: "Record",
            className: "align-top",
            cell: (event) => (
              <>
                <p className="font-semibold text-[var(--ink)]" title={event.entityId ?? undefined}>{plainCode(event.entityType)}</p>
              </>
            ),
          },
          {
            key: "after",
            header: "Details",
            className: "align-top max-w-[260px] text-[0.75rem] text-[var(--ink-muted)]",
            cell: (event) => plainDetails(event.afterJson),
          },
        ]}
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

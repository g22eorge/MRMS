import { plainCode, plainDetails } from "@/lib/ui/plain-words";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { PLATFORM_ROUTES } from "@/lib/platform/routes";
import { platformLabelClass, platformSelectClass } from "@/components/platform/Panel";
import { Button } from "@/components/ui/Button";
import { formatEATDateTime } from "@/lib/date-eat";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {parsePage, paginationView, pageHrefBuilder, PAGE_SIZE, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { readFailed } from "@/lib/read-failed";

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

  const total = await prisma.systemAuditEvent.count({ where }).catch(readFailed("(platform)/platform/audit/page.tsx", 0));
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
  }).catch(readFailed("(platform)/platform/audit/page.tsx", []));

  const actorIds = Array.from(new Set(pageRows.map((event) => event.actorUserId).filter(Boolean))) as string[];
  const orgIds = Array.from(new Set(pageRows.map((event) => event.orgId).filter(Boolean))) as string[];
  const [actors, orgs] = await Promise.all([
    actorIds.length
      ? prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true, email: true } }).catch(readFailed("(platform)/platform/audit/page.tsx", []))
      : Promise.resolve([]),
    orgIds.length
      ? prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true, slug: true } }).catch(readFailed("(platform)/platform/audit/page.tsx", []))
      : Promise.resolve([]),
  ]);

  const allOrgs = await prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }).catch(readFailed("(platform)/platform/audit/page.tsx", []));
  const actorMap = new Map(actors.map((actor) => [actor.id, actor]));
  const orgMap = new Map(orgs.map((org) => [org.id, org]));
  // Every action there is, not only those on this page of the list.
  const actionOptions = (await prisma.systemAuditEvent.groupBy({ by: ["action"], orderBy: { action: "asc" } })).map((row) => row.action);
  const auditHrefFilters = { orgId, action,
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const auditHref = pageHrefBuilder("/platform/audit", auditHrefFilters);
  const auditHrefSize = sizeHrefBuilder("/platform/audit", auditHrefFilters);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3">
        <form className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 sm:max-w-xs">
            <label htmlFor="audit-org" className={platformLabelClass}>Business</label>
            <select id="audit-org" name="orgId" defaultValue={orgId} className={`${platformSelectClass} w-full`}>
              <option value="">All businesses</option>
              {allOrgs.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
            </select>
          </div>
          <div className="min-w-0 flex-1 sm:max-w-xs">
            <label htmlFor="audit-action" className={platformLabelClass}>What was done</label>
            <select id="audit-action" name="action" defaultValue={action} className={`${platformSelectClass} w-full`}>
              <option value="">Everything</option>
              {actionOptions.map((item) => <option key={item} value={item}>{plainCode(item)}</option>)}
            </select>
          </div>
          <Button type="submit" variant="secondary">Show</Button>
        </form>
        <Button href={exportHref} external variant="secondary">Export CSV</Button>
      </div>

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
            cell: (event) => formatEATDateTime(event.createdAt),
          },
          {
            key: "action",
            header: "What was done",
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
        unit="entries"
        hrefForPage={auditHref}
          pageSize={pageSize}
          hrefForSize={auditHrefSize}
      />
    </div>
  );
}

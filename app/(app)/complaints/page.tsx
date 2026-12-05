import { serviceFeedbackSummary } from "@/lib/feedback/summary";
import { complaintResolved } from "@/lib/complaint-loop";
import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireModule, OrgModule } from "@/lib/module-access";
import type { ComplaintStatus } from "@prisma/client";
import {
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_STATUS_LABELS,
  COMPLAINT_STATUSES,
  SLA_HOURS,
} from "@/lib/complaints";
import { RowActionsMenu, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { EditDialog } from "@/components/ui/EditDialog";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { ServiceHubNav } from "@/components/service/ServiceHubNav";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { StatCards } from "@/components/ui/StatCards";
import { enumLabel } from "@/lib/labels";

import { SubmitButton } from "@/components/ui/SubmitButton";
export const dynamic = "force-dynamic";

const STATUSES = COMPLAINT_STATUSES as unknown as ComplaintStatus[];
const ALLOWED_ROLES = ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS"] as const;

const STATUS_TONES: Record<string, BadgeTone> = {
  RECEIVED: "warning",
  ACKNOWLEDGED: "sky",
  INVESTIGATING: "violet",
  RESOLVED: "success",
  CLOSED: "neutral",
};

export default async function ComplaintsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  await requireModule(OrgModule.COMPLAINTS);
  const { user, orgId } = await requireOrgSession();
  if (!(ALLOWED_ROLES as readonly string[]).includes(user.role)) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const page = parsePage(params.page);
  const pageSize = parsePageSize(params.size);
  const editId = typeof params.edit === "string" ? params.edit.trim() : "";
  const filterStatus = STATUSES.includes(params.status as ComplaintStatus)
    ? (params.status as ComplaintStatus)
    : null;

  async function updateStatusAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!(ALLOWED_ROLES as readonly string[]).includes(user.role)) return;

    const id = String(formData.get("id") ?? "");
    const status = String(formData.get("status") ?? "") as ComplaintStatus;
    const resolution = String(formData.get("resolution") ?? "").trim();
    const internalNotes = String(formData.get("internalNotes") ?? "").trim();

    if (!id || !STATUSES.includes(status)) return;

    const now = new Date();
    const before = await prisma.complaint.findFirst({ where: { id, orgId }, select: { status: true } });
    if (!before) return;
    // Resolved now, and was not a moment ago: the client is told, once, and
    // may answer whether it is settled (again, if an earlier answer reopened it).
    const becameResolved = status === "RESOLVED" && before.status !== "RESOLVED";
    await prisma.complaint.updateMany({
      where: { id, orgId },
      data: {
        status,
        ...(becameResolved ? { satisfactionRating: null, satisfactionComment: null, ratedAt: null } : {}),
        ...(resolution ? { resolution } : {}),
        ...(internalNotes ? { internalNotes } : {}),
        ...(status === "ACKNOWLEDGED" ? { acknowledgedAt: now } : {}),
        ...(status === "INVESTIGATING" ? { investigatingAt: now } : {}),
        ...(status === "RESOLVED" ? { resolvedAt: now } : {}),
        ...(status === "CLOSED" ? { closedAt: now } : {}),
      },
    });
    if (becameResolved) await complaintResolved(orgId, id);
    revalidatePath("/complaints");
    // Close the edit dialog: a plain revalidate would leave ?edit= set.
    redirect("/complaints");
  }

  const qSearch = params.q?.trim() ?? "";
  const complaintsWhere = {
    orgId,
    ...(filterStatus ? { status: filterStatus } : {}),
    ...(qSearch ? {
      OR: [
        { clientName: { contains: qSearch , mode: "insensitive" as const} },
        { description: { contains: qSearch , mode: "insensitive" as const} },
        { complaintNumber: { contains: qSearch , mode: "insensitive" as const} },
      ],
    } : {}),
  };
  const [complaintsTotal, complaints, counts] = await Promise.all([
    prisma.complaint.count({ where: complaintsWhere }).catch(() => 0),
    prisma.complaint.findMany({
      where: complaintsWhere,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        complaintNumber: true,
        status: true,
        category: true,
        channel: true,
        clientName: true,
        clientPhone: true,
        description: true,
        resolution: true,
        internalNotes: true,
        acknowledgedAt: true,
        resolvedAt: true,
        closedAt: true,
        createdAt: true,
        satisfactionRating: true,
        ratedAt: true,
        job: { select: { id: true, jobNumber: true } },
      },
    }).catch(() => [] as never[]),
    prisma.complaint.groupBy({
      by: ["status"],
      _count: { status: true },
      where: { orgId },
    }).catch(() => [] as Array<{ status: ComplaintStatus; _count: { status: number } }>),
  ]);

  const feedback = await serviceFeedbackSummary(orgId);
  const pageView = paginationView(page, complaintsTotal, pageSize);
  const complaintsHrefFilters = { status: filterStatus ?? "", q: qSearch,
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const complaintsHref = pageHrefBuilder("/complaints", complaintsHrefFilters);
  const complaintsHrefSize = sizeHrefBuilder("/complaints", complaintsHrefFilters);

  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c._count?.status ?? 0]));
  const now = new Date();

  // Update-dialog target: loaded only when ?edit= is set.
  const editComplaint = editId
    ? await prisma.complaint.findFirst({
        where: { id: editId, orgId },
        select: { id: true, complaintNumber: true, status: true, resolution: true, internalNotes: true },
      }).catch(() => null)
    : null;

  function slaStatus(complaint: (typeof complaints)[0]) {
    const ageHours = (now.getTime() - new Date(complaint.createdAt).getTime()) / 3600000;
    if (!complaint.acknowledgedAt && ageHours > SLA_HOURS.acknowledgement) return "overdue-ack";
    if (
      !complaint.resolvedAt &&
      ageHours > SLA_HOURS.resolution &&
      complaint.status !== "RESOLVED" &&
      complaint.status !== "CLOSED"
    )
      return "overdue-res";
    return "ok";
  }

  const totalOpen = counts
    .filter((c) => c.status !== "CLOSED" && c.status !== "RESOLVED")
    .reduce((sum, c) => sum + (c._count?.status ?? 0), 0);

  // Text editing lives in the ?edit= dialog below, not in this menu.
  const updateMenu = (c: (typeof complaints)[0]) => (
    <RowActionsMenu label="Update complaint">
      <MenuActionLink href={`/complaints?edit=${c.id}`} icon="open">Update & resolve</MenuActionLink>
    </RowActionsMenu>
  );

  return (
    <ListPageLayout
      topBar={<ServiceHubNav />}
      filters={
        <>
          <StatCards
            columns={4}
            cards={[
              { key: "total", label: "Total", value: complaintsTotal, sub: "all matching", muted: complaintsTotal === 0 },
              { key: "open", label: "Open", value: totalOpen, sub: "active cases", tone: totalOpen > 0 ? "warn" : undefined, muted: totalOpen === 0 },
              { key: "resolved", label: "Resolved", value: (byStatus["RESOLVED"] ?? 0) + (byStatus["CLOSED"] ?? 0), sub: "resolved + closed", muted: (byStatus["RESOLVED"] ?? 0) + (byStatus["CLOSED"] ?? 0) === 0 },
              { key: "ack", label: "Acknowledged", value: byStatus["ACKNOWLEDGED"] ?? 0, sub: "in progress", muted: (byStatus["ACKNOWLEDGED"] ?? 0) === 0 },
            ]}
          />
          {/* What clients said after delivery, and how fast complaints end. */}
          <div className="dc-card flex flex-wrap items-baseline gap-x-6 gap-y-1 px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
            <p className="font-semibold text-[var(--ink)]">Last {feedback.days} days</p>
            {feedback.ratings > 0 ? (
              <p>
                Clients rated us <span className="font-bold tabular-nums text-[var(--ink)]">{feedback.average} out of 5</span> across {feedback.ratings} {feedback.ratings === 1 ? "job" : "jobs"}
                {feedback.low > 0 ? <span className="font-semibold text-red-600 dark:text-red-400"> · {feedback.low} rated 1 or 2</span> : null}
              </p>
            ) : (
              <p>No ratings yet. Clients are asked to rate each job when it is completed.</p>
            )}
            {feedback.averageDaysToResolve !== null ? (
              <p>
                {feedback.resolved} {feedback.resolved === 1 ? "complaint" : "complaints"} resolved, in <span className="font-bold tabular-nums text-[var(--ink)]">{feedback.averageDaysToResolve} {feedback.averageDaysToResolve === 1 ? "day" : "days"}</span> on average
              </p>
            ) : null}
            {feedback.reopened > 0 ? <p className="font-semibold text-amber-700 dark:text-amber-400">{feedback.reopened} reopened by the client</p> : null}
          </div>
          {/* Toolbar: search and the feedback form link, then underline status tabs. */}
          <div className="dc-card">
            <div className="flex items-center gap-2 px-3 pt-3">
              <form method="GET" action="/complaints" className="relative w-full max-w-sm">
                {filterStatus && <input type="hidden" name="status" value={filterStatus} />}
                {pageSize !== PAGE_SIZE ? <input type="hidden" name="size" value={String(pageSize)} /> : null}
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
                </svg>
                <input
                  name="q"
                  defaultValue={qSearch}
                  aria-label="Search complaints"
                  placeholder="Search client or ref"
                  className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
                />
              </form>
              {qSearch ? (
                <Link href={filterStatus ? `/complaints?status=${filterStatus}` : "/complaints"} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
              ) : null}
              <a
                href="/feedback"
                target="_blank"
                rel="noreferrer"
                className="ml-auto shrink-0 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                Feedback form ↗
              </a>
            </div>
            <nav aria-label="Filter by status" className="mt-2 flex items-center gap-x-0.5 overflow-x-auto border-b border-[var(--line)] px-2 [scrollbar-width:none]">
              {[
                { label: "All", key: "", n: Object.values(byStatus).reduce((a, b) => a + Number(b), 0) },
                ...STATUSES.map((st) => ({ label: COMPLAINT_STATUS_LABELS[st], key: st as string, n: Number(byStatus[st] ?? 0) })),
              ].map(({ label, key, n }) => {
                const active = (filterStatus ?? "") === key;
                const href = (() => {
                  const sp = new URLSearchParams();
                  if (key) sp.set("status", key);
                  if (qSearch) sp.set("q", qSearch);
                  const qs = sp.toString();
                  return qs ? `/complaints?${qs}` : "/complaints";
                })();
                return (
                  <Link
                    key={key || "all"}
                    href={href}
                    className={`relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
                      active
                        ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                        : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {label}
                    {n > 0 ? (
                      <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>{n}</span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>
          </div>
        </>
      }
    >
      <DataTable stickyHeader
        rows={complaints}
        getRowKey={(c) => c.id}
        empty={
          qSearch || filterStatus ? (
            "No complaints match this view."
          ) : (
            <div className="space-y-2">
              <p>No complaints yet. Customers raise them from your feedback form, and you can log one there for a customer who calls in.</p>
              <a href="/feedback" target="_blank" rel="noreferrer" className="inline-block text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">
                Open the feedback form ↗
              </a>
            </div>
          )
        }
        className="panel-shadow"
        renderMobileCard={(c) => {
          const sla = slaStatus(c);
          return (
            <Link href={`/complaints?edit=${c.id}`} className="block px-4 py-3 active:bg-[var(--panel-strong)]/50">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate font-semibold text-[var(--ink)]">{c.clientName}</p>
                <StatusBadge tone={toneFor(STATUS_TONES, c.status)} className="shrink-0">
                  {COMPLAINT_STATUS_LABELS[c.status]}
                </StatusBadge>
              </div>
              <p className="mt-0.5 truncate text-[0.8125rem] text-[var(--ink-muted)]">
                <span className="mono">{c.complaintNumber}</span>
                {" · "}{COMPLAINT_CATEGORY_LABELS[c.category]}
                {sla === "overdue-ack" ? <span className="font-semibold text-red-600 dark:text-red-400"> · Not acknowledged in time</span> : null}
                {sla === "overdue-res" ? <span className="font-semibold text-amber-700 dark:text-amber-400"> · Resolution overdue</span> : null}
              </p>
            </Link>
          );
        }}
        columns={[
          {
            key: "client",
            header: "Client",
            cell: (c) => (
              <>
                <p className="font-semibold text-[var(--ink)]">{c.clientName}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">
                  <span className="mono">{c.complaintNumber}</span> · {new Date(c.createdAt).toLocaleDateString()}
                </p>
              </>
            ),
          },
          {
            key: "status",
            header: "Status / SLA",
            cell: (c) => {
              const sla = slaStatus(c);
              return (
                <>
                  <StatusBadge tone={toneFor(STATUS_TONES, c.status)}>{COMPLAINT_STATUS_LABELS[c.status]}</StatusBadge>
                  {sla === "overdue-ack" && <p className="mt-1 text-[0.75rem] font-semibold text-red-600 dark:text-red-400">Not acknowledged in time</p>}
                  {sla === "overdue-res" && <p className="mt-1 text-[0.75rem] font-semibold text-amber-700 dark:text-amber-400">Resolution overdue</p>}
                  {c.ratedAt && c.satisfactionRating ? <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Client: {c.satisfactionRating} out of 5</p> : null}
                </>
              );
            },
          },
          {
            key: "category",
            header: "Category",
            cell: (c) => (
              <>
                <p className="text-[var(--ink)]">{COMPLAINT_CATEGORY_LABELS[c.category]}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{enumLabel(c.channel)}{c.clientPhone ? ` · ${c.clientPhone}` : ""}</p>
              </>
            ),
          },
          {
            key: "description",
            header: "Description",
            className: "max-w-[200px]",
            cell: (c) => (
              <p className="line-clamp-3 text-[var(--ink-muted)]" title={c.description}>{c.description}</p>
            ),
          },
          {
            key: "job",
            header: "Job",
            cell: (c) =>
              c.job
                ? <Link href={`/jobs/${linkRef(c.job.jobNumber, c.job.id)}`} className="mono text-[var(--ink-muted)] hover:text-[var(--ink)] hover:underline">{c.job.jobNumber}</Link>
                : <span className="text-[var(--ink-muted)]">—</span>,
          },
        ]}
        actions={(c) => updateMenu(c)}
      />

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="complaints"
        hrefForPage={complaintsHref}
          pageSize={pageSize}
          hrefForSize={complaintsHrefSize}
      />

      {editComplaint ? (
        <EditDialog title={`Update · ${editComplaint.complaintNumber}`} closeHref="/complaints">
          <form action={updateStatusAction} className="space-y-3">
            <input type="hidden" name="id" value={editComplaint.id} />
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Status
              <select name="status" defaultValue={editComplaint.status} className="mt-1 h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm outline-none focus:border-[var(--accent)]/50">
                {STATUSES.map((s) => <option key={s} value={s}>{COMPLAINT_STATUS_LABELS[s]}</option>)}
              </select>
            </label>
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Resolution (shown to client)
              <textarea name="resolution" defaultValue={editComplaint.resolution ?? ""} rows={3} className="mt-1 w-full resize-none rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]/50" />
            </label>
            <label className="block text-[0.8125rem] font-medium text-[var(--ink-muted)]">Internal notes
              <textarea name="internalNotes" defaultValue={editComplaint.internalNotes ?? ""} rows={3} className="mt-1 w-full resize-none rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-sm outline-none focus:border-[var(--accent)]/50" />
            </label>
            <SubmitButton bare className="btn-premium h-10 w-full rounded-lg px-3 text-sm font-bold">Save</SubmitButton>
          </form>
        </EditDialog>
      ) : null}
    </ListPageLayout>
  );
}

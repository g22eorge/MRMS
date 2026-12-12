import { pageAdmits } from "@/lib/nav/page-guards";
import { serviceFeedbackSummary } from "@/lib/feedback/summary";
import { complaintResolved } from "@/lib/complaint-loop";
import { linkRef, shortId } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { withBranchParam } from "@/lib/branches/keep-branch";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireModule, OrgModule, assertModule } from "@/lib/module-access";
import type { ComplaintStatus } from "@prisma/client";
import {
  COMPLAINT_CATEGORY_LABELS,
  COMPLAINT_STATUS_LABELS,
  COMPLAINT_STATUSES,
  SLA_HOURS,
} from "@/lib/complaints";
import { RowActionsMenu, MenuActionLink, MenuSection } from "@/components/shared/RowActionsMenu";
import { ContactMenuItems } from "@/components/shared/ContactMenuItems";
import { PhoneLinks } from "@/components/shared/PhoneLinks";
import { EditDialog } from "@/components/ui/EditDialog";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { ServiceHubNav } from "@/components/service/ServiceHubNav";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { StatCards } from "@/components/ui/StatCards";
import { enumLabel } from "@/lib/labels";
import { formatEATDate } from "@/lib/date-eat";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";

import { SubmitButton } from "@/components/ui/SubmitButton";
export const dynamic = "force-dynamic";

const STATUSES = COMPLAINT_STATUSES as unknown as ComplaintStatus[];
const ALLOWED_ROLES = ["ADMIN", "MANAGER", "TECH_MANAGER", "OPS"] as const;

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";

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
  await assertModule(orgId, "COMPLAINTS");
  if (!pageAdmits("/complaints", user)) {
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
    await assertModule(orgId, "COMPLAINTS");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (!(ALLOWED_ROLES as readonly string[]).includes(user.role)) return;

    const id = String(formData.get("id") ?? "");
    const status = String(formData.get("status") ?? "") as ComplaintStatus;
    const resolution = String(formData.get("resolution") ?? "").trim();
    const internalNotes = String(formData.get("internalNotes") ?? "").trim();

    if (!id || !STATUSES.includes(status)) return;

    const now = new Date();
    const before = await prisma.complaint.findFirst({ where: { id, orgId, ...branchWhere(user) }, select: { status: true } });
    if (!before) return;
    // Resolved now, and was not a moment ago: the client is told, once, and
    // may answer whether it is settled (again, if an earlier answer reopened it).
    const becameResolved = status === "RESOLVED" && before.status !== "RESOLVED";
    await prisma.complaint.updateMany({
      where: { id, orgId, ...branchWhere(user) },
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
    redirect(withBranchParam("/complaints", formData));
  }

  const qSearch = params.q?.trim() ?? "";
  // Someone limited to a branch sees that branch's complaints only (ADR-012);
  // anyone else may narrow the list to one branch with ?branch=<id>.
  const branchView = await resolveBranchView(orgId, user, params.branch);
  const complaintsWhere = {
    orgId,
    ...branchView.where,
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
        clientEmail: true,
        clientId: true,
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
      where: { orgId, ...branchView.where },
    }).catch(() => [] as Array<{ status: ComplaintStatus; _count: { status: number } }>),
  ]);

  const feedback = await serviceFeedbackSummary(orgId, undefined, branchView.where.branchId);
  const pageView = paginationView(page, complaintsTotal, pageSize);
  const complaintsHrefFilters = { status: filterStatus ?? "", q: qSearch,
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const complaintsHref = pageHrefBuilder("/complaints", complaintsHrefFilters);
  const complaintsHrefSize = sizeHrefBuilder("/complaints", complaintsHrefFilters);

  const byStatus = Object.fromEntries(counts.map((c) => [c.status, c._count?.status ?? 0]));
  const now = new Date();

  // Update-dialog target: loaded only when ?edit= is set.
  const editComplaint = editId
    ? await prisma.complaint.findFirst({
        where: { id: editId, orgId, ...branchWhere(user) },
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
    <RowActionsMenu label={`Actions for ${c.complaintNumber}`}>
      <ContactMenuItems phone={c.clientPhone} email={c.clientEmail} />
      <MenuSection label="Next step" />
      <div className="py-1 text-left">
        <MenuActionLink href={`/complaints?edit=${c.id}${branchQuery(branchView)}`} icon="open" tone="accent">Update or resolve</MenuActionLink>
        {c.job ? <MenuActionLink href={`/jobs/${linkRef(c.job.jobNumber, c.job.id)}`} icon="job">Open job {c.job.jobNumber}</MenuActionLink> : null}
        {c.clientId ? <MenuActionLink href={`/clients/${shortId(c.clientId)}`} icon="person">Open client</MenuActionLink> : null}
      </div>
    </RowActionsMenu>
  );

  const resolvedCount = (byStatus["RESOLVED"] ?? 0) + (byStatus["CLOSED"] ?? 0);
  const acknowledgedCount = byStatus["ACKNOWLEDGED"] ?? 0;
  const tabHref = (key: string) => {
    const sp = new URLSearchParams();
    if (key) sp.set("status", key);
    if (qSearch) sp.set("q", qSearch);
    if (branchView.picked) sp.set("branch", branchView.picked);
    const qs = sp.toString();
    return qs ? `/complaints?${qs}` : "/complaints";
  };
  const feedbackLink = (
    <a
      href="/feedback"
      target="_blank"
      rel="noreferrer"
      className="inline-flex h-9 items-center rounded-[10px] border border-[var(--line)] bg-[var(--panel)] px-3 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
    >
      Feedback form
    </a>
  );

  return (
    <ListPageLayout
      topBar={<ServiceHubNav viewer={{ role: user.role, permissions: user.permissions ?? [] }} />}
      filters={
        <>
          {branchView.showPicker ? (
            <div className="flex justify-end max-sm:justify-stretch">
              <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
            </div>
          ) : branchView.showLimitNote && branchView.branchName ? (
            <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
          ) : null}
          <StatCards
            columns={4}
            cards={[
              { key: "total", label: "Complaints", value: complaintsTotal, sub: filterStatus || qSearch ? "In this view" : undefined, muted: complaintsTotal === 0 },
              { key: "open", label: "Open", value: totalOpen, sub: "Still being handled", tone: totalOpen > 0 ? "warn" : undefined, muted: totalOpen === 0 },
              { key: "resolved", label: "Resolved", value: resolvedCount, sub: "Including closed", muted: resolvedCount === 0 },
              { key: "ack", label: "Acknowledged", value: acknowledgedCount, sub: "Waiting to be looked into", muted: acknowledgedCount === 0 },
            ]}
          />
          {/* What clients said after delivery, and how fast complaints end. */}
          <div className={cardClass}>
            <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Last {feedback.days} days</p>
            <div className="flex flex-wrap gap-x-6 gap-y-1 px-4 py-3 text-[0.8125rem] text-[var(--ink-muted)]">
              {feedback.ratings > 0 ? (
                <p>
                  Clients rated us <span className="font-bold tabular-nums text-[var(--ink)]">{feedback.average} out of 5</span> across {feedback.ratings} {feedback.ratings === 1 ? "job" : "jobs"}
                </p>
              ) : (
                <p>No ratings yet. Clients are asked to rate each job when it is completed.</p>
              )}
              {feedback.ratings > 0 && feedback.low > 0 ? (
                <p className="font-semibold text-red-600 dark:text-red-400">{feedback.low} rated 1 or 2</p>
              ) : null}
              {feedback.averageDaysToResolve !== null ? (
                <p>
                  {feedback.resolved} {feedback.resolved === 1 ? "complaint" : "complaints"} resolved, in <span className="font-bold tabular-nums text-[var(--ink)]">{feedback.averageDaysToResolve} {feedback.averageDaysToResolve === 1 ? "day" : "days"}</span> on average
                </p>
              ) : null}
              {feedback.reopened > 0 ? <p className="font-semibold text-amber-700 dark:text-amber-400">{feedback.reopened} reopened by the client</p> : null}
            </div>
          </div>
          {/* Complaints come in through the feedback form, so there is no New button. */}
          <DocListToolbar
            action="/complaints"
            q={qSearch}
            hidden={{
              status: filterStatus ?? "",
              size: pageSize !== PAGE_SIZE ? String(pageSize) : "",
              branch: branchView.picked ?? "",
            }}
            clearHref={filterStatus ? `/complaints?status=${filterStatus}${branchQuery(branchView)}` : `/complaints${branchQuery(branchView, "?")}`}
            label="Search complaints"
            placeholder="Search client or complaint number"
            phonePlaceholder="Search complaints"
            tabs={[
              { label: "All", key: "", n: Object.values(byStatus).reduce((a, b) => a + Number(b), 0) },
              ...STATUSES.map((st) => ({ label: COMPLAINT_STATUS_LABELS[st], key: st as string, n: Number(byStatus[st] ?? 0) })),
            ].map(({ label, key, n }) => ({
              key: key || "all",
              label,
              href: tabHref(key),
              count: n,
              active: (filterStatus ?? "") === key,
            }))}
            extra={feedbackLink}
          />
          {/* The toolbar shows this on a laptop only; a phone gets it here. */}
          <div className="flex lg:hidden">{feedbackLink}</div>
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
                Open the feedback form
              </a>
            </div>
          )
        }
        className="panel-shadow"
        renderMobileCard={(c) => {
          const sla = slaStatus(c);
          return (
            <div className="relative">
            <Link href={`/complaints?edit=${c.id}${branchQuery(branchView)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/50">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate font-semibold text-[var(--ink)]">{c.clientName}</p>
                <StatusBadge tone={toneFor(STATUS_TONES, c.status)} className="shrink-0">
                  {COMPLAINT_STATUS_LABELS[c.status]}
                </StatusBadge>
              </div>
              <p className="mt-0.5 flex flex-wrap gap-x-2 text-[0.8125rem] text-[var(--ink-muted)]">
                <span className="mono">{c.complaintNumber}</span>
                <span>{COMPLAINT_CATEGORY_LABELS[c.category]}</span>
                {sla === "overdue-ack" ? <span className="font-semibold text-red-600 dark:text-red-400">Not acknowledged in time</span> : null}
                {sla === "overdue-res" ? <span className="font-semibold text-amber-700 dark:text-amber-400">Resolution overdue</span> : null}
              </p>
            </Link>
            {c.clientPhone ? (
              <div className="-mt-2 px-4 pb-2 pr-14">
                <PhoneLinks phone={c.clientPhone} />
              </div>
            ) : null}
            <div className="absolute right-2 top-1/2 -translate-y-1/2">{updateMenu(c)}</div>
            </div>
          );
        }}
        columns={[
          {
            key: "client",
            header: "Client",
            cell: (c) => (
              <>
                <Link href={`/complaints?edit=${c.id}${branchQuery(branchView)}`} className="font-semibold text-[var(--ink)] hover:underline">{c.clientName}</Link>
                <p className="flex flex-wrap gap-x-2 text-[0.75rem] text-[var(--ink-muted)]">
                  <span className="mono">{c.complaintNumber}</span>
                  <span>{formatEATDate(c.createdAt)}</span>
                </p>
                {c.clientPhone ? <PhoneLinks phone={c.clientPhone} /> : null}
              </>
            ),
          },
          {
            key: "status",
            header: "Status",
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
                <p className="flex flex-wrap gap-x-2 text-[0.75rem] text-[var(--ink-muted)]">
                  <span>{enumLabel(c.channel)}</span>
                </p>
              </>
            ),
          },
          {
            key: "description",
            header: "What they said",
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
        <EditDialog title={`Update ${editComplaint.complaintNumber}`} closeHref={`/complaints${branchQuery(branchView, "?")}`}>
          <form action={updateStatusAction} className="space-y-3">
            <input type="hidden" name="id" value={editComplaint.id} />
            {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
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

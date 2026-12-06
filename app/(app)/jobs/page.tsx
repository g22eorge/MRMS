export const dynamic = "force-dynamic";

import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { JobTable, JobRow } from "@/components/jobs/JobTable";
import { JobsAttentionStrip } from "@/components/jobs/JobsAttentionStrip";
import { UI_JOB_STATUSES, JobStatus, normalizeJobStatus, COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { getClientBill, getExternalTechBill } from "@/lib/billing";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { can } from "@/lib/permissions";
import { prisma, type Row } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { PAGE_SIZE, pageHrefBuilder, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";

import { clientDisplayName } from "@/lib/client-name";
import { icontains } from "@/lib/db/search";
import { eatDayEnd, eatDayStart } from "@/lib/date-eat";
import { NEED_FILTER_LABEL, needFilterWhere, parseNeedFilter } from "@/lib/dashboard/needs-action-filters";
import { OVERDUE_FALLBACK_DAYS, overdueJobWhere } from "@/lib/jobs/overdue";
import { FilterDisclosure } from "@/app/(app)/payout-followups/toolbar-parts";
import { DocListToolbar, type DocListTab } from "@/app/(app)/documents/invoices/DocListToolbar";
type SearchParams = {
  status?: string;
  pricing?: string;
  payout?: string;
  deviceType?: string;
  repairPath?: string;
  assignedToId?: string;
  q?: string;
  from?: string;
  to?: string;
  dateField?: "receivedAt" | "completedAt";
  page?: string;
  size?: string;
  sort?: string;
  adv?: string;
  overdue?: string;
  /** A "Needs action" row from the dashboard: stuck, unassigned, uncontacted, unpaid. */
  need?: string;
  mine?: string;
  error?: string;
};

const jobListSelect = {
  id: true, jobNumber: true, status: true, repairPath: true,
  receivedAt: true, updatedAt: true, completedAt: true,
  clientBill: true, clientPaid: true, externalPaid: true,
  externalTechFee: true, externalTechBill: true,
  deviceType: true, brand: true, model: true, serialOrImei: true,
  clientId: true, deviceId: true, assignedToId: true,
  issueDescription: true, diagnosisNotes: true,
  client:     { select: { id: true, fullName: true, phone: true, organization: true } },
  assignedTo: { select: { id: true, name: true } },
  device:     { select: { id: true, deviceType: true, brand: true, model: true } },
} as const;

// External technicians must never receive client PII or client pricing from the
// server (AGENTS.md invariant). Drop `client` and `clientBill` from their query;
// they keep only their own payout fields (externalTechFee/externalTechBill).
const jobListSelectExternalTech = {
  id: true, jobNumber: true, status: true, repairPath: true,
  receivedAt: true, updatedAt: true, completedAt: true,
  clientPaid: true, externalPaid: true,
  externalTechFee: true, externalTechBill: true,
  deviceType: true, brand: true, model: true, serialOrImei: true,
  clientId: true, deviceId: true, assignedToId: true,
  issueDescription: true, diagnosisNotes: true,
  assignedTo: { select: { id: true, name: true } },
  device:     { select: { id: true, deviceType: true, brand: true, model: true } },
} as const;

type JobWithClient = Row<typeof prisma.job, {
  select: typeof jobListSelect;
}> & {
  oneTimeExternalAssignment?: { technicianName: string } | null;
};
type JobWithoutClient = Row<typeof prisma.job, {
  select: typeof jobListSelectExternalTech;
}> & {
  oneTimeExternalAssignment?: { technicianName: string } | null;
};

/**
 * Orders the job list can take, by URL value. Column headers in the table
 * link to these; "received_desc" (newest first) is the default. Age runs the
 * other way to the received date: oldest first is the biggest age.
 */
const JOB_SORTS = {
  received_desc: [{ receivedAt: "desc" }],
  received_asc: [{ receivedAt: "asc" }],
  age_desc: [{ receivedAt: "asc" }],
  age_asc: [{ receivedAt: "desc" }],
  job_number_desc: [{ jobNumber: "desc" }],
  job_number_asc: [{ jobNumber: "asc" }],
  device_asc: [{ brand: "asc" }, { model: "asc" }],
  device_desc: [{ brand: "desc" }, { model: "desc" }],
  client_asc: [{ client: { fullName: "asc" } }, { receivedAt: "desc" }],
  client_desc: [{ client: { fullName: "desc" } }, { receivedAt: "desc" }],
  status_asc: [{ status: "asc" }, { receivedAt: "desc" }],
  status_desc: [{ status: "desc" }, { receivedAt: "desc" }],
} satisfies Record<string, Prisma.JobOrderByWithRelationInput[]>;

function splitSort(value: string): [string, "asc" | "desc"] {
  const i = value.lastIndexOf("_");
  return [value.slice(0, i), value.slice(i + 1) === "asc" ? "asc" : "desc"];
}

const statusOptionLabel: Record<ReturnType<typeof normalizeJobStatus>, string> = {
  RECEIVED: "Received",
  DIAGNOSING: "Diagnosing",
  REFERRED: "Sent to another technician",
  AWAITING_APPROVAL: "Awaiting approval",
  IN_REPAIR: "In repair",
  READY_FOR_PICKUP: "Ready for pickup",
  COMPLETED: "Completed",
  CLOSED: "Closed",
};

const UI_TO_DB_STATUSES: Record<ReturnType<typeof normalizeJobStatus>, JobStatus[]> = {
  RECEIVED: ["RECEIVED"],
  DIAGNOSING: ["DIAGNOSING"],
  REFERRED: ["REFERRED", "PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL"],
  AWAITING_APPROVAL: ["AWAITING_APPROVAL"],
  IN_REPAIR: ["IN_REPAIR", "IN_EXTERNAL_REPAIR", "WAITING_FOR_PARTS", "RETURNED_FROM_EXTERNAL"],
  READY_FOR_PICKUP: ["READY_FOR_PICKUP"],
  COMPLETED: ["COMPLETED", "DELIVERED"],
  CLOSED: ["CLOSED"],
};

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { session, user, orgId, org } = await requireOrgSession();
  const filters = await searchParams;
  const jobsError = (filters.error ?? "").trim();
  const q = (filters.q ?? "").trim();
  const statusValueRaw = (filters.status ?? "").split(",")[0]?.trim() ?? "";
  const statusValue = (UI_JOB_STATUSES as readonly string[]).includes(statusValueRaw) ? statusValueRaw : "";
  const statuses = (filters.status ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  const uiStatuses = statuses.filter((status) => (UI_JOB_STATUSES as readonly string[]).includes(status));
  const dbStatusesRaw = uiStatuses.length
    ? Array.from(
        new Set(
          uiStatuses.flatMap((status) => UI_TO_DB_STATUSES[status as ReturnType<typeof normalizeJobStatus>] ?? []),
        ),
      )
    : [];

  const dbStatuses = dbStatusesRaw as JobStatus[];
  const pricingFilter = filters.pricing === "needs" || filters.pricing === "priced" ? filters.pricing : "";
  const payoutFilter = filters.payout === "due" || filters.payout === "paid" ? filters.payout : "";
  const page = Math.max(Number(filters.page ?? "1") || 1, 1);
  // Mobile gets a large batch for continuous scroll; desktop uses pages
  const pageSize = parsePageSize(filters.size);
  const sort = (filters.sort && filters.sort in JOB_SORTS ? filters.sort : "received_desc") as keyof typeof JOB_SORTS;
  const need = parseNeedFilter(filters.need);
  // Stuck jobs read oldest first: the one waiting longest is the one to act on.
  const orderBy = sort === "received_desc" && need === "stuck"
    ? [{ receivedAt: "asc" as const }]
    : JOB_SORTS[sort];
  // The column a header click sorted by, for its arrow; none for the default.
  const [sortKey, sortDir] = sort === "received_desc" ? [null, "desc" as const] : splitSort(sort);
  // The same rule as the job page (jobs/[id]/page.tsx), so every row a
  // technician sees is one they can open. This used can.searchJobs, which is
  // true for every in-house role: technicians got the whole organisation's
  // list, with client names and phones, and most rows then refused to open.
  const internalCanSearchAll =
    user.role === "TECHNICIAN_INTERNAL"
    && (user.permissions.includes("can_view_external_updates")
      || user.permissions.includes("can_view_external_quotes")
      || can.approveInvoices(user));

  const assignedScopeFilter =
    filters.assignedToId === "unassigned"
      ? { assignedToId: null as string | null }
      : filters.assignedToId
        ? { assignedToId: filters.assignedToId }
        : {};

  const salesOwnedServiceScopeFilter: Prisma.JobWhereInput =
    ["SALES", "SALES_CORPORATE", "SALES_RETAIL"].includes(user.role)
      ? {
          OR: [{ assignedToId: session.user.id }, { createdById: session.user.id }],
          serviceType: { in: ["SOFTWARE", "BOTH"] },
        }
      : {};

  const roleScopeFilter =
    user.role === "TECHNICIAN_EXTERNAL" || (user.role === "TECHNICIAN_INTERNAL" && !internalCanSearchAll)
      ? { assignedToId: session.user.id }
      : salesOwnedServiceScopeFilter;

  // "Mine" chip — filter to jobs assigned to the current user
  const mineFilter = filters.mine === "1" ? { assignedToId: session.user.id } : {};

  const whereBase = {
    orgId,
    ...mineFilter,
    ...(dbStatuses.length > 0 ? { status: { in: dbStatuses } } : {}),
    ...(pricingFilter === "needs"
      ? {
          clientBill: null,
        status: { in: ["AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP"] as JobStatus[] },
        }
      : pricingFilter === "priced"
        ? { clientBill: { not: null } }
        : {}),
    ...(payoutFilter === "due"
      ? {
          repairPath: "EXTERNAL" as const,
          clientBill: { not: null },
          externalPaid: false,
          status: { in: [...COMPLETED_JOB_STATUSES] as JobStatus[] },
        }
      : payoutFilter === "paid"
        ? {
            repairPath: "EXTERNAL" as const,
            externalPaid: true,
            status: { in: [...COMPLETED_JOB_STATUSES] as JobStatus[] },
          }
        : {}),
    ...(filters.deviceType ? { device: { deviceType: filters.deviceType as never } } : {}),
    ...(filters.repairPath ? { repairPath: filters.repairPath as never } : {}),
    ...(filters.from || filters.to
      ? {
          [filters.dateField === "completedAt" ? "completedAt" : "receivedAt"]: {
            // Whole days in East Africa Time. These were midnight UTC, which
            // started the range at 03:00 and, as the upper bound, left out
            // the whole of the last day picked.
            ...(eatDayStart(filters.from, org.timezone) ? { gte: eatDayStart(filters.from, org.timezone) as Date } : {}),
            ...(eatDayEnd(filters.to, org.timezone) ? { lte: eatDayEnd(filters.to, org.timezone) as Date } : {}),
          },
        }
      : {}),
    ...assignedScopeFilter,
    ...roleScopeFilter,
    // Last, and as an AND, so it narrows whatever else is set rather than
    // overwriting a status or assignee condition with its own.
    ...(need ? { AND: [needFilterWhere(need)] } : {}),
  };

  const filteredWhere: Prisma.JobWhereInput =
    user.role === "TECHNICIAN_EXTERNAL"
      ? {
          ...whereBase,
          ...(q
            ? {
                OR: [
                  { jobNumber: icontains(q) },
                  // External techs can still search by device details.
                  { brand: icontains(q) },
                  { model: icontains(q) },
                  { device: { brand: icontains(q) } },
                  { device: { model: icontains(q) } },
                  { serialOrImei: icontains(q) },
                ],
              }
            : {}),
        }
      : {
          ...whereBase,
          ...(q
            ? {
                OR: [
                  { jobNumber: icontains(q) },
                  { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } },
                  { client: { phone: icontains(q) } },
                  // Support both the legacy Job.brand/model fields and the newer Device relation.
                  { brand: icontains(q) },
                  { model: icontains(q) },
                  { device: { brand: icontains(q) } },
                  { device: { model: icontains(q) } },
                  { serialOrImei: icontains(q) },
                  { issueDescription: icontains(q) },
                ],
              }
            : {}),
        };

  // "Overdue": past the promised time, or over seven days with no promise
  // (lib/jobs/overdue). Worked out once, for this person's own jobs or the
  // whole business as their role allows, and used by the card, the tab count
  // and the list, so the number is the number of jobs it opens. ANDed on, so
  // it narrows a chosen status or date range instead of replacing it.
  const overdueWhere = await overdueJobWhere(prisma, { orgId, ...roleScopeFilter });
  const where: Prisma.JobWhereInput =
    filters.overdue === "1" ? { AND: [filteredWhere, overdueWhere] } : filteredWhere;

  const externalTechRole = user.role === "TECHNICIAN_EXTERNAL";
  const listSelect = {
    ...(externalTechRole ? jobListSelectExternalTech : jobListSelect),
    oneTimeExternalAssignment: { select: { technicianName: true } },
  };

  // No fallback: a failed list query is an error page, not a reload with no
  // select. That reload returned every Job column, pricing included, even to
  // an external technician, and looked up clients, assignees and devices with
  // no org filter.
  const [jobsResult, total] = await Promise.all([
    prisma.job.findMany({
      where,
      select: listSelect,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.job.count({ where }),
  ]);
  const jobs = jobsResult as Array<JobWithClient | JobWithoutClient>;

  // Status counts for mobile chip labels
  const statusCountsRaw = await prisma.job.groupBy({
    by: ["status"],
    where: { orgId, ...roleScopeFilter },
    _count: { status: true },
  }).catch(() => [] as Array<{ status: string; _count: { status: number } }>);

  // Build map from DB status → count, then aggregate into UI statuses
  const dbStatusCountMap = new Map<string, number>(
    statusCountsRaw.map((r) => [r.status, r._count.status]),
  );
  const uiStatusCountMap = new Map<string, number>();
  for (const [uiStatus, dbStatusList] of Object.entries(UI_TO_DB_STATUSES)) {
    const total = dbStatusList.reduce((sum, s) => sum + (dbStatusCountMap.get(s) ?? 0), 0);
    if (total > 0) uiStatusCountMap.set(uiStatus, total);
  }

  // Unfiltered total for the "All" chip. `total` is the count of the CURRENT
  // query, so while a filter is applied it understates — the chip that clears
  // every filter should say how many jobs it will show, not how many are showing.
  const allJobsCount = [...dbStatusCountMap.values()].reduce((sum, n) => sum + n, 0);

  // Attention counts — aggregate counts only (no rows), scoped to org + role.
  const [overdueCount, completedUnpaidCount] = await Promise.all([
    prisma.job.count({ where: { orgId, ...roleScopeFilter, AND: [overdueWhere] } }).catch(() => 0),
    prisma.job.count({ where: { orgId, ...roleScopeFilter, AND: [needFilterWhere("unpaid")] } }).catch(() => 0),
  ]);

  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  const pageStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const pageEnd = Math.min(page * pageSize, total);
  const isPrevDisabled = page <= 1;
  const isNextDisabled = page >= totalPages;
  const isExternalTech = user.role === "TECHNICIAN_EXTERNAL";
  const lookupByPhone = can.viewClientInfo(user);

  async function deleteJobAction(formData: FormData) {
    "use server";
    const { user, orgId: deleteOrgId, org } = await requireOrgSession();
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    if (user.role !== "ADMIN") redirect("/dashboard");
    const id = String(formData.get("id") ?? "");
    if (!id) return;

    // Job -> Invoice -> Payment/Refund all cascade, so deleting a job that has
    // been paid silently destroys the record of money actually received. The
    // ledger keeps its cash posting (journal rows reference payments by string,
    // not by FK), so the books would permanently overstate cash with nothing
    // left to reconcile against. Cancel the job instead.
    const paidLinks = await prisma.payment.count({
      where: { orgId: deleteOrgId, invoice: { jobId: id } },
    });
    if (paidLinks > 0) {
      redirect(
        `/jobs?error=${encodeURIComponent(
          "This job has payments recorded against it, so deleting it would erase them. Void the invoice or set the job to Cancelled instead.",
        )}`,
      );
    }

    // The job's history is kept (its link to the job is cleared by the
    // database), and the deletion itself is written down.
    const doomed = await prisma.job.findFirst({
      where: { id, orgId: deleteOrgId },
      select: { jobNumber: true, status: true },
    });
    if (!doomed) return;
    await prisma.job.delete({ where: { id, orgId: deleteOrgId } });
    await writeSystemAuditEvent({
      orgId: deleteOrgId,
      actorUserId: user.id,
      entityType: "Job",
      entityId: id,
      action: "JOB_DELETED",
      summary: `Deleted job ${doomed.jobNumber}`,
      before: { jobNumber: doomed.jobNumber, status: doomed.status },
    });
    revalidatePath("/jobs");
  }

  // Quick-advance action: tap button on card → advance to DIAGNOSING without opening job
  // What is actually owed per job: its invoice after credit notes and payments
  // (lib/commercial/amount-owed), in base currency. Never for external techs.
  const owedByJob = new Map<string, number>();
  if (!externalTechRole && jobs.length > 0) {
    const invoices = await prisma.invoice.findMany({
      where: { orgId, jobId: { in: jobs.map((job) => job.id) }, status: { not: "VOID" } },
      select: {
        jobId: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true,
        creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
      },
    }).catch(() => []);
    for (const invoice of invoices) {
      if (invoice.jobId) owedByJob.set(invoice.jobId, documentOwed(invoice, org.baseCurrency).base.owed);
    }
  }

  const rows: JobRow[] = jobs.map((job) => {
    const withWorkflow = job as typeof job & { workflowReason?: JobRow["workflowReason"] };
    const fallbackFields = job as typeof job & {
      deviceType?: string;
      brand?: string | null;
      model?: string | null;
    };
    return {
      id: job.id,
      jobNumber: job.jobNumber,
      status: job.status,
      deviceType: job.device?.deviceType ?? fallbackFields.deviceType ?? "OTHER",
      brand: job.device?.brand ?? fallbackFields.brand ?? "",
      model: job.device?.model ?? fallbackFields.model ?? "",
      clientName: "client" in job ? clientDisplayName(job.client, "") || undefined : undefined,
      clientPhone: "client" in job ? job.client?.phone ?? null : null,
      issue: job.issueDescription ?? null,
      assignedTo: job.assignedTo?.name ?? job.oneTimeExternalAssignment?.technicianName,
      receivedAt: job.receivedAt,
      updatedAt: job.updatedAt,
      externalTechBill: getExternalTechBill(job),
      clientBill: externalTechRole ? null : getClientBill(job),
      clientPaid: (job as { clientPaid?: boolean | null }).clientPaid ?? null,
      clientOwed: externalTechRole ? null : owedByJob.get(job.id) ?? null,
      repairTimeline: (job as typeof job & { repairTimeline?: string | null }).repairTimeline ?? null,
      workflowReason: withWorkflow.workflowReason ?? null,
    };
  });

  const preserved = Object.fromEntries(
    Object.entries(filters).filter(([, value]) => typeof value === "string" && value.length > 0),
  ) as Record<string, string>;
  const returnToQuery = new URLSearchParams(preserved).toString();
  const returnTo = returnToQuery ? `/jobs?${returnToQuery}` : "/jobs";

  const hasAdvancedFilters = Boolean(filters.deviceType || filters.repairPath || filters.pricing || filters.from || filters.to || sort === "job_number_desc");
  const hasAnyFilter = Boolean(filters.q || filters.status || filters.overdue || need || hasAdvancedFilters);
  const showAdv = filters.adv === "1" || hasAdvancedFilters;

  const ctrlClass = "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/60 focus:ring-2 focus:ring-[var(--accent)]/15";
  const filterLabelClass = "block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";

  const preservedWithoutStatus = Object.fromEntries(
    Object.entries(preserved).filter(([key]) => key !== "status" && key !== "page"),
  ) as Record<string, string>;
  function statusChipHref(nextStatus: string) {
    const params = new URLSearchParams(preservedWithoutStatus);
    if (nextStatus) params.set("status", nextStatus);
    const query = params.toString();
    return query ? `/jobs?${query}` : "/jobs";
  }

  const advToggleHref = (() => {
    const params = new URLSearchParams(preserved);
    if (filters.adv === "1") params.delete("adv"); else params.set("adv", "1");
    const qs = params.toString();
    return qs ? `/jobs?${qs}` : "/jobs";
  })();

  const overdueChipHref = (() => {
    const params = new URLSearchParams(Object.fromEntries(
      Object.entries(preserved).filter(([k]) => k !== "page" && k !== "overdue"),
    ));
    if (filters.overdue !== "1") params.set("overdue", "1");
    const qs = params.toString();
    return qs ? `/jobs?${qs}` : "/jobs";
  })();

  const clearNeedHref = (() => {
    const p = new URLSearchParams(Object.fromEntries(Object.entries(preserved).filter(([k]) => k !== "need" && k !== "page")));
    const qs = p.toString();
    return qs ? `/jobs?${qs}` : "/jobs";
  })();

  const clearSearchHref = (() => {
    const p = new URLSearchParams(preserved);
    p.delete("q");
    p.delete("page");
    const qs = p.toString();
    return qs ? `/jobs?${qs}` : "/jobs";
  })();

  // "My jobs" is a phone control: jobs assigned to the person signed in.
  // "All" and "My jobs" are one choice. "All" drops everything that picks out
  // some of the jobs (status, mine, overdue, a dashboard row) and keeps the
  // search and the extra filters; "My jobs" turns itself on, and off again
  // when it is already on. Both used statusChipHref(""), which carried
  // mine=1 along, so neither could clear the other.
  const isMine = filters.mine === "1";
  const allHref = (() => {
    const p = new URLSearchParams(Object.fromEntries(
      Object.entries(preservedWithoutStatus).filter(([k]) => k !== "mine" && k !== "overdue" && k !== "need"),
    ));
    const qs = p.toString();
    return qs ? `/jobs?${qs}` : "/jobs";
  })();
  const mineHref = (() => {
    const p = new URLSearchParams(preservedWithoutStatus);
    if (isMine) p.delete("mine"); else p.set("mine", "1");
    const qs = p.toString();
    return qs ? `/jobs?${qs}` : "/jobs";
  })();
  // The overdue filter also arrives from the dashboard as ?overdue=1. "All" is
  // only the lit tab when nothing else is narrowing the list.
  const isOverdue = filters.overdue === "1";

  // Short names keep the tabs on one line at laptop widths.
  const TAB_LABEL: Partial<Record<string, string>> = { AWAITING_APPROVAL: "Awaiting", READY_FOR_PICKUP: "Ready", REFERRED: "Sent out" };
  const MAIN_TABS = ["RECEIVED", "DIAGNOSING", "AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP", "COMPLETED"] as const;
  const tabStatuses = [
    ...MAIN_TABS,
    ...UI_JOB_STATUSES.filter((st) => !(MAIN_TABS as readonly string[]).includes(st)),
  ];
  const tabs: DocListTab[] = [
    { key: "all", label: "All", href: allHref, count: allJobsCount || (total ?? 0), active: !statusValue && !isMine && !isOverdue && !need },
    ...tabStatuses.map((st) => ({
      key: st,
      label: TAB_LABEL[st] ?? statusOptionLabel[st],
      href: statusChipHref(st),
      count: uiStatusCountMap.get(st) ?? 0,
      active: statusValue === st,
    })),
    { key: "overdue", label: "Overdue", href: overdueChipHref, count: overdueCount, active: isOverdue, danger: true },
  ];

  const canFilterByPrice = !isExternalTech && can.approveInvoices(user);

  // The extra filters, written once: a card on a laptop, a "Filters" panel on
  // a phone. Each is its own form, so only one copy is ever sent.
  const advancedFilterFields = (
    <>
      {filters.q ? <input type="hidden" name="q" value={filters.q} /> : null}
      {filters.status ? <input type="hidden" name="status" value={filters.status} /> : null}
      <label className={filterLabelClass}>
        Device
        <select name="deviceType" defaultValue={filters.deviceType} className={ctrlClass}>
          <option value="">All devices</option>
          <option value="PHONE_ANDROID">Android phone</option>
          <option value="PHONE_IPHONE">iPhone</option>
          <option value="TABLET">Tablet</option>
          <option value="WINDOWS_PC">Windows PC</option>
          <option value="MAC">Mac</option>
          <option value="OTHER">Other</option>
        </select>
      </label>
      <label className={filterLabelClass}>
        Repaired by
        <select name="repairPath" defaultValue={filters.repairPath} className={ctrlClass}>
          <option value="">Anyone</option>
          <option value="IN_HOUSE">Our workshop</option>
          <option value="EXTERNAL">Outside technician</option>
        </select>
      </label>
      {canFilterByPrice ? (
        <label className={filterLabelClass}>
          Price
          <select name="pricing" defaultValue={pricingFilter} className={ctrlClass}>
            <option value="">Any</option>
            <option value="needs">No price yet</option>
            <option value="priced">Has a price</option>
          </select>
        </label>
      ) : null}
      <label className={filterLabelClass}>
        Order
        <select name="sort" defaultValue={sort} className={ctrlClass}>
          <option value="received_desc">Newest first</option>
          <option value="job_number_desc">Highest job number first</option>
        </select>
      </label>
      <label className={filterLabelClass}>
        From
        <input type="date" name="from" defaultValue={filters.from} className={ctrlClass} />
      </label>
      <label className={filterLabelClass}>
        To
        <input type="date" name="to" defaultValue={filters.to} className={ctrlClass} />
      </label>
      {filters.dateField ? <input type="hidden" name="dateField" value={filters.dateField} /> : null}
    </>
  );

  return (
    <section className="space-y-4 pb-[calc(env(safe-area-inset-bottom)+5.25rem)] sm:pb-4">

      {jobsError && (
        <p
          role="alert"
          className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-red-600 dark:text-red-400"
        >
          {jobsError}
        </p>
      )}

      {/* A dashboard "Needs action" row, named, at every width. */}
      {need ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-4 py-2.5 text-[0.8125rem]">
          <span className="text-[var(--ink)]">
            Showing: <span className="font-semibold">{NEED_FILTER_LABEL[need]}</span>
            <span className="text-[var(--ink-muted)]"> ({total ?? 0} {(total ?? 0) === 1 ? "job" : "jobs"})</span>
          </span>
          <Link
            href={clearNeedHref}
            className="shrink-0 text-[0.75rem] font-semibold text-[var(--accent)] hover:underline"
          >
            Clear
          </Link>
        </div>
      ) : null}

      {/* External technicians get no cards: the counts are the shop's, not theirs. */}
      {isExternalTech ? (
        <p className="rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-2.5 text-[0.8125rem] text-[var(--ink-muted)]">
          Open a job to add your diagnosis and updates.
        </p>
      ) : (
        <JobsAttentionStrip
          cards={[
            { key: "overdue", label: "Overdue", count: overdueCount, sub: `Past the promised time, or over ${OVERDUE_FALLBACK_DAYS} days`, tone: "crit", href: overdueChipHref },
            { key: "awaiting", label: "Awaiting approval", count: uiStatusCountMap.get("AWAITING_APPROVAL") ?? 0, sub: "The client has not answered yet", tone: "warn", href: statusChipHref("AWAITING_APPROVAL") },
            { key: "ready", label: "Ready for pickup", count: uiStatusCountMap.get("READY_FOR_PICKUP") ?? 0, sub: "Remind the client to collect", tone: "good", href: statusChipHref("READY_FOR_PICKUP") },
            // Money: only for roles that can act on it. Opens the jobs it
            // counts (needFilterWhere("unpaid")), not every completed job.
            ...(can.viewFinancials(user)
              ? [{ key: "unpaid", label: "Finished, not paid", count: completedUnpaidCount, sub: "Money still to collect", tone: "accent" as const, href: "/jobs?need=unpaid" }]
              : []),
          ]}
        />
      )}

      <DocListToolbar
        action="/jobs"
        q={q}
        hidden={Object.fromEntries(Object.entries(preserved).filter(([k]) => k !== "q" && k !== "page"))}
        clearHref={clearSearchHref}
        label="Search jobs"
        placeholder={isExternalTech ? "Search job number" : lookupByPhone ? "Search job number, client or phone" : "Search job number"}
        phonePlaceholder="Search jobs"
        navLabel="Show jobs"
        tabs={tabs}
        extra={
          !isExternalTech ? (
            <Link
              href={advToggleHref}
              aria-expanded={showAdv}
              className={`rounded-[10px] border px-3 py-2 text-[0.8125rem] font-semibold transition ${
                hasAdvancedFilters
                  ? "border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)]"
                  : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              Filters
            </Link>
          ) : undefined
        }
        primary={
          can.createJob(user) ? (
            <Link href="/jobs/new" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">
              New job
            </Link>
          ) : undefined
        }
        phonePrimary={
          can.createJob(user) ? (
            <Link href="/jobs/new" className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold">
              New job
            </Link>
          ) : undefined
        }
      />

      {/* Phone only: the controls the toolbar has no room for. */}
      <div className="relative flex flex-wrap items-center gap-2 lg:hidden">
        <Link
          href={mineHref}
          aria-current={isMine ? "true" : undefined}
          className={`rounded-lg border px-3 py-1.5 text-[0.8125rem] font-semibold ${
            isMine
              ? "border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)]"
              : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink-muted)]"
          }`}
        >
          My jobs
        </Link>
        {q ? (
          <Link href={clearSearchHref} className="px-1 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)]">
            Clear search
          </Link>
        ) : null}
        {/* The extra filters, as Expenses and Payables show theirs on a phone.
            They were in a panel only a laptop could open. */}
        {!isExternalTech ? (
          <div className="ml-auto">
            <FilterDisclosure active={hasAdvancedFilters}>
              <form method="GET" action="/jobs" className="space-y-2">
                {filters.mine === "1" ? <input type="hidden" name="mine" value="1" /> : null}
                {advancedFilterFields}
                <div className="flex items-center gap-3 pt-1">
                  <button type="submit" className="btn-premium-secondary rounded-lg px-3.5 py-1.5 text-[0.8125rem] font-semibold">Apply</button>
                  {hasAnyFilter ? <Link href="/jobs" className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear filters</Link> : null}
                </div>
              </form>
            </FilterDisclosure>
          </div>
        ) : null}
      </div>

      {/* More filters, on a laptop, when opened or in use. */}
      {showAdv && !isExternalTech ? (
        <form className={`${cardClass} hidden gap-3 p-3 lg:grid ${canFilterByPrice ? "lg:grid-cols-6" : "lg:grid-cols-5"}`}>
          {advancedFilterFields}
          <div className="col-span-full flex items-center gap-3">
            <button type="submit" className="btn-premium-secondary rounded-lg px-3.5 py-1.5 text-[0.8125rem] font-semibold">Apply</button>
            {hasAnyFilter ? <Link href="/jobs" className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear filters</Link> : null}
          </div>
        </form>
      ) : null}
      {filters.dateField === "completedAt" && (filters.from || filters.to) ? (
        <p className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-4 py-2.5 text-[0.8125rem] text-[var(--ink)]">
          These dates are the day each job was finished.
        </p>
      ) : null}

      {/* ── Results ── */}
      {rows.length === 0 ? (
        <div className={`${cardClass} flex flex-col items-center gap-2 px-4 py-14 text-center`}>
          <p className="text-[0.875rem] font-semibold text-[var(--ink)]">No jobs found</p>
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            {hasAnyFilter ? "Try another tab, or clear the filters." : "New jobs will show here."}
          </p>
          {hasAnyFilter && (
            <Link href="/jobs" className="mt-1 text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">
              Show all jobs
            </Link>
          )}
        </div>
      ) : (
        <JobTable
          jobs={rows}
          baseCurrency={org.baseCurrency}
          role={user.role}
          permissions={user.permissions}
          canDelete={user.role === "ADMIN"}
          deleteAction={deleteJobAction}
          returnTo={returnTo}
          pageStart={pageStart}
          pageEnd={pageEnd}
          total={total}
          page={page}
          pageSize={pageSize}
          totalPages={totalPages}
          isPrevDisabled={isPrevDisabled}
          isNextDisabled={isNextDisabled}
          hrefForPage={pageHrefBuilder("/jobs", {
            ...preservedWithoutStatus,
            status: filters.status,
            size: pageSize !== PAGE_SIZE ? pageSize : "",
          })}
          hrefForSize={sizeHrefBuilder("/jobs", {
            ...preservedWithoutStatus,
            status: filters.status,
          })}
          sort={{
            key: sortKey,
            dir: sortDir,
            hrefFor: (key, dir) => {
              const params = new URLSearchParams(preserved);
              params.delete("page");
              const value = `${key}_${dir}`;
              if (value === "received_desc") params.delete("sort");
              else params.set("sort", value);
              const qs = params.toString();
              return qs ? `/jobs?${qs}` : "/jobs";
            },
          }}
        />
      )}
    </section>
  );
}

export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { JobTable, JobRow } from "@/components/jobs/JobTable";
import { JobsAttentionStrip } from "@/components/jobs/JobsAttentionStrip";
import { JobBoardView } from "@/components/jobs/JobBoardView";
import { UI_JOB_STATUSES, JobStatus, normalizeJobStatus } from "@/lib/job-status";
import { filterSupportedJobStatuses } from "@/lib/job-status-server";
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
  view?: string;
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

const supportsOneTimeExternal = Boolean(
  Prisma.dmmf.datamodel.models
    .find((model) => model.name === "Job")
    ?.fields.some((field) => field.name === "oneTimeExternalAssignment"),
);
const supportsServiceType = Boolean(
  Prisma.dmmf.datamodel.models
    .find((model) => model.name === "Job")
    ?.fields.some((field) => field.name === "serviceType"),
);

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
  REFERRED: "Referred",
  AWAITING_APPROVAL: "Awaiting Approval",
  IN_REPAIR: "In Repair",
  READY_FOR_PICKUP: "Ready for Pickup",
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

  const dbStatuses = filterSupportedJobStatuses(dbStatusesRaw) as JobStatus[];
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
          ...(supportsServiceType ? { serviceType: { in: ["SOFTWARE", "BOTH"] } } : {}),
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
          status: { in: ["DELIVERED", "COMPLETED"] as JobStatus[] },
        }
      : payoutFilter === "paid"
        ? {
            repairPath: "EXTERNAL" as const,
            externalPaid: true,
            status: { in: ["DELIVERED", "COMPLETED"] as JobStatus[] },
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
            ...(eatDayStart(filters.from) ? { gte: eatDayStart(filters.from) as Date } : {}),
            ...(eatDayEnd(filters.to) ? { lte: eatDayEnd(filters.to) as Date } : {}),
          },
        }
      : {}),
    // "Overdue" is the dashboard's "Stuck over 7 days": one definition, so the
    // chip, the tile and the dashboard row show the same number.
    ...(filters.overdue === "1" ? needFilterWhere("stuck") : {}),
    ...assignedScopeFilter,
    ...roleScopeFilter,
    // Last, and as an AND, so it narrows whatever else is set rather than
    // overwriting a status or assignee condition with its own.
    ...(need ? { AND: [needFilterWhere(need)] } : {}),
  };

  const where =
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

  const externalTechRole = user.role === "TECHNICIAN_EXTERNAL";
  const roleAwareSelect = externalTechRole ? jobListSelectExternalTech : jobListSelect;
  const selectWithOneTime = supportsOneTimeExternal
    ? { ...roleAwareSelect, oneTimeExternalAssignment: { select: { technicianName: true } } }
    : roleAwareSelect;

  let jobs: Array<JobWithClient | JobWithoutClient> = [];
  let total = 0;

  try {
    const jobsResult = await prisma.job.findMany({
      where,
      select: selectWithOneTime,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const totalResult = await prisma.job.count({ where });
    jobs = jobsResult as Array<JobWithClient | JobWithoutClient>;
    total = totalResult;
  } catch (error) {
    console.error("[jobs] failed to load jobs list", error);
    const bareJobs = await prisma.job.findMany({
      where,
      orderBy,
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const canLoadClientRows = user.role !== "TECHNICIAN_EXTERNAL";
    const clientIds = canLoadClientRows
      ? Array.from(
          new Set(bareJobs.map((job) => job.clientId).filter((id): id is string => Boolean(id))),
        )
      : [];
    const assigneeIds = Array.from(
      new Set(bareJobs.map((job) => job.assignedToId).filter((id): id is string => Boolean(id))),
    );
    const deviceIds = Array.from(
      new Set(bareJobs.map((job) => job.deviceId).filter((id): id is string => Boolean(id))),
    );

    const [clientRows, assigneeRows, deviceRows] = await Promise.all([
      canLoadClientRows
        ? prisma.client.findMany({
            where: { id: { in: clientIds } },
            select: { id: true, fullName: true, phone: true, organization: true },
          })
        : Promise.resolve([]),
      prisma.user.findMany({
        where: { id: { in: assigneeIds } },
        select: { id: true, name: true },
      }),
      prisma.device.findMany({
        where: { id: { in: deviceIds } },
        select: { id: true, deviceType: true, brand: true, model: true },
      }),
    ]);

    const clientMap = new Map(clientRows.map((client) => [client.id, client]));
    const assigneeMap = new Map(assigneeRows.map((assignee) => [assignee.id, assignee]));
    const deviceMap = new Map(deviceRows.map((device) => [device.id, device]));

    jobs = bareJobs.map((job) => ({
      ...job,
      ...(canLoadClientRows ? { client: clientMap.get(job.clientId) } : {}),
      assignedTo: job.assignedToId ? assigneeMap.get(job.assignedToId) : null,
      device: job.deviceId ? deviceMap.get(job.deviceId) : undefined,
      oneTimeExternalAssignment: null,
    })) as Array<JobWithClient | JobWithoutClient>;

    try {
      total = await prisma.job.count({ where });
    } catch {
      total = bareJobs.length;
    }
  }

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
    prisma.job.count({ where: { orgId, ...roleScopeFilter, AND: [needFilterWhere("stuck")] } }).catch(() => 0),
    prisma.job.count({ where: { orgId, ...roleScopeFilter, AND: [needFilterWhere("unpaid")] } }).catch(() => 0),
  ]);

  const isBoard = filters.view === "board";

  // Board view: load all active jobs (up to 200) without pagination.
  let boardRows: JobRow[] = [];
  if (isBoard) {
    const boardActiveDbStatuses = uiStatuses.length
      ? dbStatuses
      : (filterSupportedJobStatuses([
          "RECEIVED", "DIAGNOSING", "REFERRED",
          "PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL",
          "AWAITING_APPROVAL", "IN_REPAIR",
          "IN_EXTERNAL_REPAIR", "WAITING_FOR_PARTS", "RETURNED_FROM_EXTERNAL",
        ]) as JobStatus[]);
    const boardWhere = { ...where, status: { in: boardActiveDbStatuses } };
    const rawBoard = await prisma.job.findMany({ where: boardWhere, select: selectWithOneTime, orderBy: { receivedAt: "desc" }, take: 200 });
    const fallbackFields = (j: (typeof rawBoard)[0]) => j as typeof j & { deviceType?: string; brand?: string | null; model?: string | null };
    boardRows = rawBoard.map((job) => ({
      id: job.id,
      jobNumber: job.jobNumber,
      status: job.status,
      deviceType: job.device?.deviceType ?? fallbackFields(job).deviceType ?? "OTHER",
      brand: job.device?.brand ?? fallbackFields(job).brand ?? "",
      model: job.device?.model ?? fallbackFields(job).model ?? "",
      clientName: "client" in job ? clientDisplayName((job as { client?: { fullName?: string; organization?: string | null } }).client, "") || undefined : undefined,
      assignedTo: job.assignedTo?.name ?? (job as { oneTimeExternalAssignment?: { technicianName: string } }).oneTimeExternalAssignment?.technicianName,
      receivedAt: job.receivedAt,
      externalTechBill: getExternalTechBill(job),
      clientBill: externalTechRole ? null : getClientBill(job),
      clientPaid: (job as { clientPaid?: boolean | null }).clientPaid ?? null,
      workflowReason: (job as { workflowReason?: JobRow["workflowReason"] }).workflowReason ?? null,
    }));
  }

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

    await prisma.job.delete({ where: { id, orgId: deleteOrgId } });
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

  const ctrlClass = "rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/60 focus:ring-2 focus:ring-[var(--accent)]/15";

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

  return (
    <div className="space-y-4 pb-[calc(env(safe-area-inset-bottom)+5.25rem)] sm:pb-4">

      {jobsError && (
        <p
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400"
        >
          {jobsError}
        </p>
      )}

      {/* ── New Job shortcut — desktop only; mobile uses Quick Actions on home ── */}
      {can.createJob(user) ? (
        <Link href="/jobs/new" className="hidden" aria-label="New Job" />
      ) : null}

      {/* A dashboard "Needs action" row, named, at every width. */}
      {need ? (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3.5 py-2.5 text-[0.8125rem]">
          <span className="text-[var(--ink)]">
            Showing: <span className="font-semibold">{NEED_FILTER_LABEL[need]}</span>
            <span className="text-[var(--ink-muted)]"> · {total ?? 0} {(total ?? 0) === 1 ? "job" : "jobs"}</span>
          </span>
          <Link
            href={(() => {
              const p = new URLSearchParams(Object.fromEntries(Object.entries(preserved).filter(([k]) => k !== "need" && k !== "page")));
              const qs = p.toString();
              return qs ? `/jobs?${qs}` : "/jobs";
            })()}
            className="shrink-0 text-[0.75rem] font-semibold text-[var(--accent)] hover:underline"
          >
            Clear
          </Link>
        </div>
      ) : null}
      {/* ═══ MOBILE header + chips ═══════════════════════════════════════ */}
      <div className="lg:hidden -mx-4 px-4">

        {/* Row 1: title, count, and New job within thumb reach */}
        <div className="flex items-center gap-2 pb-3">
          <h2 className="text-[1.25rem] font-bold tracking-[-0.01em] text-[var(--ink)]">Repairs</h2>
          {total > 0 && (
            <span className="text-[0.875rem] font-semibold tabular-nums text-[var(--ink-muted)]">{total}</span>
          )}
          {can.createJob(user) ? (
            <Link
              href="/jobs/new"
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[0.8125rem] font-semibold text-black active:opacity-80"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              New
            </Link>
          ) : null}
        </div>

        {/* Row 2: Always-visible search bar */}
        <form method="GET" action="/jobs" className="mb-3 flex items-center gap-2">
          {filters.status ? <input type="hidden" name="status" value={filters.status} /> : null}
          {filters.view ? <input type="hidden" name="view" value={filters.view} /> : null}
          {filters.deviceType ? <input type="hidden" name="deviceType" value={filters.deviceType} /> : null}
          {filters.repairPath ? <input type="hidden" name="repairPath" value={filters.repairPath} /> : null}
          {filters.pricing ? <input type="hidden" name="pricing" value={filters.pricing} /> : null}
          {sort !== "received_desc" ? <input type="hidden" name="sort" value={sort} /> : null}
          {filters.from ? <input type="hidden" name="from" value={filters.from} /> : null}
          {filters.to ? <input type="hidden" name="to" value={filters.to} /> : null}
          <div className="relative flex-1">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]/50" aria-hidden="true">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input
              type="search"
              name="q"
              defaultValue={filters.q}
              placeholder={isExternalTech ? "Search job #…" : lookupByPhone ? "Name, phone or job #…" : "Search job #…"}
              className="h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-4 text-[0.8125rem] text-[var(--ink)] placeholder:text-[var(--ink-muted)]/50 outline-none focus:border-[var(--accent)]/60 focus:ring-2 focus:ring-[var(--accent)]/14"
            />
            {filters.q ? (
              <a href={`/jobs?${new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([k]) => k !== "q") as [string,string][])).toString()}`} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]/50 hover:text-[var(--ink-muted)]" aria-label="Clear search">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </a>
            ) : null}
          </div>
          {/* Filter toggle — desktop only; chips handle mobile filtering */}
          {!isExternalTech ? (
            <Link
              href={advToggleHref}
              aria-label="Filters"
              className={`relative hidden lg:flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
                hasAdvancedFilters
                  ? "border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)]"
                  : "border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)]"
              }`}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="4" y1="6" x2="20" y2="6"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="11" y1="18" x2="13" y2="18"/>
              </svg>
              {hasAdvancedFilters ? (
                <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
              ) : null}
            </Link>
          ) : null}
        </form>

        {/* Row 3: key status chips */}
        {(() => {
          const isMine = filters.mine === "1";
          const mineHref = isMine ? statusChipHref("") : (() => {
            const p = new URLSearchParams(preservedWithoutStatus);
            p.set("mine", "1"); p.delete("status");
            return `/jobs?${p.toString()}`;
          })();
          // The overdue filter arrives from the dashboard as ?overdue=1. Without a
          // chip for it, mobile showed "All" highlighted over a filtered list —
          // so a shop with 34 jobs looked like it had 20, with no way to clear it.
          const isOverdue = filters.overdue === "1";
          const KEY_CHIPS = [
            { href: statusChipHref(""),                  label: "All",      count: allJobsCount || (total ?? 0),                   active: !statusValue && !isMine && !isOverdue && !need },
            { href: mineHref,                            label: "Mine",     count: null,                                           active: isMine                  },
            { href: overdueChipHref,                     label: "Overdue",  count: overdueCount,                                   active: isOverdue               },
            { href: statusChipHref("AWAITING_APPROVAL"), label: "Awaiting", count: uiStatusCountMap.get("AWAITING_APPROVAL") ?? 0,  active: statusValue === "AWAITING_APPROVAL" },
            { href: statusChipHref("IN_REPAIR"),         label: "In Repair",count: uiStatusCountMap.get("IN_REPAIR") ?? 0,          active: statusValue === "IN_REPAIR" },
            { href: statusChipHref("READY_FOR_PICKUP"),  label: "Ready",    count: uiStatusCountMap.get("READY_FOR_PICKUP") ?? 0,   active: statusValue === "READY_FOR_PICKUP" },
          ];
          return (
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2">
              {KEY_CHIPS.map(({ href, label, count, active }) => (
                <Link key={label} href={href}
                  className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-center text-[0.8125rem] font-semibold transition ${
                    active
                      ? "bg-[var(--ink)] text-[var(--page-bg)]"
                      : "bg-[var(--panel-strong)] text-[var(--ink-muted)] active:bg-[var(--panel)]"
                  }`}
                >
                  {label}
                  {count !== null && count > 0 ? (
                    <span className={`tabular-nums ${active ? "opacity-70" : label === "Overdue" ? "text-red-400" : "text-[var(--ink-muted)]/70"}`}>{count}</span>
                  ) : null}
                </Link>
              ))}
            </div>
          );
        })()}

        {/* Advanced filters — desktop only (chips handle mobile) */}
        {showAdv ? (
          <form method="GET" className="mb-3 hidden lg:block overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] divide-y divide-[var(--line)]">
            {filters.q ? <input type="hidden" name="q" value={filters.q} /> : null}
            {filters.status ? <input type="hidden" name="status" value={filters.status} /> : null}
            <input type="hidden" name="adv" value="1" />
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-[0.8125rem] font-medium text-[var(--ink-muted)]">Device</span>
              <select name="deviceType" defaultValue={filters.deviceType}
                className="border-0 bg-transparent text-right text-[0.8125rem] font-semibold text-[var(--ink)] outline-none">
                <option value="">All</option>
                <option value="PHONE_ANDROID">Android</option>
                <option value="PHONE_IPHONE">iPhone</option>
                <option value="TABLET">Tablet</option>
                <option value="WINDOWS_PC">Windows PC</option>
                <option value="MAC">Mac</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-[0.8125rem] font-medium text-[var(--ink-muted)]">Path</span>
              <select name="repairPath" defaultValue={filters.repairPath}
                className="border-0 bg-transparent text-right text-[0.8125rem] font-semibold text-[var(--ink)] outline-none">
                <option value="">All</option>
                <option value="IN_HOUSE">In-house</option>
                <option value="EXTERNAL">External</option>
              </select>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-[0.8125rem] font-medium text-[var(--ink-muted)]">Sort</span>
              <select name="sort" defaultValue={sort}
                className="border-0 bg-transparent text-right text-[0.8125rem] font-semibold text-[var(--ink)] outline-none">
                <option value="received_desc">Newest first</option>
                <option value="job_number_desc">Job # desc</option>
              </select>
            </div>
            {!isExternalTech && can.approveInvoices(user) ? (
              <div className="flex items-center justify-between px-4 py-2.5">
                <span className="text-[0.8125rem] font-medium text-[var(--ink-muted)]">Pricing</span>
                <select name="pricing" defaultValue={pricingFilter}
                  className="border-0 bg-transparent text-right text-[0.8125rem] font-semibold text-[var(--ink)] outline-none">
                  <option value="">All</option>
                  <option value="needs">Needs pricing</option>
                  <option value="priced">Priced</option>
                </select>
              </div>
            ) : null}
            {/* Footer: Apply + optional Clear */}
            <div className="flex items-center gap-3 px-4 py-2.5">
              <button type="submit" className="btn-premium rounded-xl px-5 py-1.5 text-[0.8125rem] font-semibold">Apply</button>
              {hasAdvancedFilters && (
                <Link href="/jobs?adv=1" className="text-[0.8125rem] font-medium text-[var(--ink-muted)]">Clear</Link>
              )}
            </div>
          </form>
        ) : null}

      </div>
      {/* ═══ END mobile header ═══════════════════════════════════════════ */}

      {/* ── External tech notice ── */}
      {isExternalTech ? (
        <div className="flex items-center gap-2 rounded-lg border border-[var(--accent)]/25 bg-[var(--accent)]/8 px-3 py-2 text-xs text-[var(--accent)]">
          <svg viewBox="0 0 16 16" fill="currentColor" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
            <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 2.5a.75.75 0 1 1 0 1.5.75.75 0 0 1 0-1.5ZM7.25 6h1.5v5h-1.5V6Z"/>
          </svg>
          Diagnosis and updates are inside each work order.      </div>
      ) : null}

      {/* ── Attention strip (desktop) — action-first cards ── */}
      {!isExternalTech ? (
        <JobsAttentionStrip
          cards={[
            { key: "overdue", label: "Overdue", count: overdueCount, sub: "past promised date", tone: "crit", href: overdueChipHref },
            { key: "awaiting", label: "Awaiting approval", count: uiStatusCountMap.get("AWAITING_APPROVAL") ?? 0, sub: "quotes pending", tone: "warn", href: statusChipHref("AWAITING_APPROVAL") },
            { key: "ready", label: "Ready for pickup", count: uiStatusCountMap.get("READY_FOR_PICKUP") ?? 0, sub: "nudge the client", tone: "good", href: statusChipHref("READY_FOR_PICKUP") },
            // Money: only for roles that can act on it.
            ...(can.viewFinancials(user)
              ? [{ key: "unpaid", label: "Completed · unpaid", count: completedUnpaidCount, sub: "awaiting payment", tone: "accent" as const, href: statusChipHref("COMPLETED") }]
              : []),
          ]}
        />
      ) : null}

      {/* ── Desktop filter bar (hidden on mobile) ──
          Two rows: tools (search, view, filters, New job) and then status tabs.
          The tabs used to share one row with everything and ran off the edge;
          the less-used statuses now sit under "More". */}
      <div className="dc-card hidden lg:block">
        <div className="flex items-center gap-2 px-3 pt-3">
          <form method="GET" action="/jobs" className="relative w-full max-w-sm">
            {Object.entries(preserved)
              .filter(([k]) => k !== "q" && k !== "page")
              .map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="text"
              name="q"
              defaultValue={filters.q}
              aria-label="Search jobs"
              placeholder={isExternalTech ? "Search job #" : lookupByPhone ? "Search job #, client or phone" : "Search job #"}
              className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
            />
          </form>
          {filters.q ? (
            <Link href={(() => { const p = new URLSearchParams(preserved); p.delete("q"); p.delete("page"); const qs = p.toString(); return qs ? `/jobs?${qs}` : "/jobs"; })()} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">
              Clear
            </Link>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {/* View toggle */}
            <div className="flex items-center rounded-lg bg-[var(--panel-strong)] p-0.5">
              {(["table", "board"] as const).map((v) => {
                const active = v === (isBoard ? "board" : "table");
                const params = new URLSearchParams({ ...preserved, view: v === "table" ? "" : v });
                if (v === "table") params.delete("view");
                return (
                  <Link
                    key={v}
                    href={`/jobs?${params.toString()}`}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[0.8125rem] font-semibold transition ${
                      active ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    }`}
                  >
                    {v === "table" ? (
                      <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3" aria-hidden="true">
                        <path d="M0 3a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1V3zm0 5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1V8zm1 4a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1H1z"/>
                      </svg>
                    ) : (
                      <svg viewBox="0 0 16 16" fill="currentColor" className="h-3 w-3" aria-hidden="true">
                        <path d="M1 2a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2zm5 0a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V2zm5 0a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1V2z"/>
                      </svg>
                    )}
                    {v === "table" ? "Table" : "Board"}
                  </Link>
                );
              })}
            </div>

            {!isExternalTech ? (
              <Link
                href={advToggleHref}
                aria-label="Toggle advanced filters"
                className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border transition ${
                  hasAdvancedFilters
                    ? "border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)]"
                    : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
                  <path d="M2 4h12M4 8h8M6 12h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
                {hasAdvancedFilters ? <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--accent)]" /> : null}
              </Link>
            ) : null}
            {can.createJob(user) ? (
              <Link href="/jobs/new" className="btn-premium hidden rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold sm:inline-flex">
                + New Job
              </Link>
            ) : null}
          </div>
        </div>

        {/* Status tabs */}
        <nav aria-label="Filter by status" className="mt-2 flex flex-wrap items-center gap-x-0.5 border-b border-[var(--line)] px-2">
          {(() => {
            const MAIN = ["RECEIVED", "DIAGNOSING", "AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP", "COMPLETED"] as const;
            // Short names keep the tabs on one line at laptop widths.
            const TAB_LABEL: Partial<Record<string, string>> = { AWAITING_APPROVAL: "Awaiting", READY_FOR_PICKUP: "Ready" };
            const rest = UI_JOB_STATUSES.filter((st) => !(MAIN as readonly string[]).includes(st));
            const restActive = rest.find((st) => st === statusValue);
            const tab = (active: boolean) =>
              `relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
                active
                  ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`;
            const count = (n: number, active: boolean) =>
              n > 0 ? <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>{n}</span> : null;
            const allActive = !statusValue && filters.overdue !== "1";
            return (
              <>
                <Link href={statusChipHref("")} className={tab(allActive)}>All {count(allJobsCount || (total ?? 0), allActive)}</Link>
                {MAIN.map((st) => {
                  const active = statusValue === st;
                  return (
                    <Link key={st} href={statusChipHref(st)} className={tab(active)}>
                      {TAB_LABEL[st] ?? statusOptionLabel[st]} {count(uiStatusCountMap.get(st) ?? 0, active)}
                    </Link>
                  );
                })}
                {rest.length > 0 ? (
                  <details className="group relative">
                    <summary className={`${tab(Boolean(restActive))} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                      {restActive ? statusOptionLabel[restActive] : "More"}
                      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="transition group-open:rotate-180"><path d="M5 7 1.5 3h7z" fill="currentColor" /></svg>
                    </summary>
                    <div className="absolute left-0 top-full z-20 mt-1 min-w-[11rem] rounded-xl border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg">
                      {rest.map((st) => (
                        <Link key={st} href={statusChipHref(st)} className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-[0.8125rem] hover:bg-[var(--panel-strong)] ${statusValue === st ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>
                          {statusOptionLabel[st]}
                          <span className="tabular-nums">{uiStatusCountMap.get(st) ?? 0}</span>
                        </Link>
                      ))}
                    </div>
                  </details>
                ) : null}
                <span className="mx-1 h-4 w-px bg-[var(--line)]" aria-hidden="true" />
                <Link href={overdueChipHref} className={`${tab(filters.overdue === "1")} ${filters.overdue === "1" ? "" : "hover:!text-red-500"}`}>
                  Overdue {overdueCount > 0 ? <span className="rounded-full bg-red-500/10 px-1.5 text-[0.6875rem] tabular-nums text-red-500">{overdueCount}</span> : null}
                </Link>
              </>
            );
          })()}
        </nav>

        {/* Advanced filters — only when toggled or active */}
        {showAdv ? (
          <form className={`rounded-b-[12px] border-t border-[var(--line)] bg-[var(--panel-strong)]/50 p-3 grid grid-cols-2 gap-2 sm:grid-cols-3 ${
            !isExternalTech && can.approveInvoices(user) ? "lg:grid-cols-6" : "lg:grid-cols-5"
          }`}>
            {filters.q ? <input type="hidden" name="q" value={filters.q} /> : null}
            {filters.status ? <input type="hidden" name="status" value={filters.status} /> : null}
            {filters.view ? <input type="hidden" name="view" value={filters.view} /> : null}
            <select name="deviceType" defaultValue={filters.deviceType} className={ctrlClass}>
              <option value="">All devices</option>
              <option value="PHONE_ANDROID">Android Phone</option>
              <option value="PHONE_IPHONE">iPhone</option>
              <option value="TABLET">Tablet</option>
              <option value="WINDOWS_PC">Windows PC</option>
              <option value="MAC">Mac</option>
              <option value="OTHER">Other</option>
            </select>
            <select name="repairPath" defaultValue={filters.repairPath} className={ctrlClass}>
              <option value="">All paths</option>
              <option value="IN_HOUSE">In-house</option>
              <option value="EXTERNAL">External</option>
            </select>
            {!isExternalTech && can.approveInvoices(user) ? (
              <select name="pricing" defaultValue={pricingFilter} className={ctrlClass}>
                <option value="">All pricing</option>
                <option value="needs">Needs pricing</option>
                <option value="priced">Priced</option>
              </select>
            ) : null}
            <select name="sort" defaultValue={sort} className={ctrlClass}>
              <option value="received_desc">Newest first</option>
              <option value="job_number_desc">Job # desc</option>
            </select>
            <input type="date" name="from" defaultValue={filters.from} className={ctrlClass} />
            <input type="date" name="to" defaultValue={filters.to} className={ctrlClass} />
            {filters.dateField ? <input type="hidden" name="dateField" value={filters.dateField} /> : null}
            <div className="col-span-2 flex items-center gap-2 sm:col-span-3 lg:col-span-full">
              <button type="submit" className="btn-premium rounded-lg px-3.5 py-1.5 text-[0.8125rem] font-semibold">Apply</button>
              {hasAnyFilter ? <Link href="/jobs" className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link> : null}
            </div>
          </form>
        ) : null}
        {filters.dateField === "completedAt" && (filters.from || filters.to) ? (
          <p className="border-t border-[var(--line)] bg-[var(--accent)]/10 px-3 py-1.5 text-[0.8125rem] text-[var(--accent)]">
            Date range is filtering by <strong>completion date</strong>.
          </p>
        ) : null}
      </div>

      {/* ── Results ── */}
      {isBoard ? (
        boardRows.length === 0 ? (
          <div className="dc-card flex flex-col items-center gap-2 py-14 text-center">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-8 w-8 text-[var(--ink-muted)]/40" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25Z" />
            </svg>
            <p className="text-sm font-medium text-[var(--ink-muted)]">No active jobs found</p>
            {hasAnyFilter && (
              <Link href="/jobs?view=board" className="mt-1 text-xs text-[var(--accent)] underline-offset-2 hover:underline">Clear filters</Link>
            )}
          </div>
        ) : (
          <JobBoardView jobs={boardRows} showClient={!isExternalTech} />
        )
      ) : rows.length === 0 ? (
        <div className="dc-card flex flex-col items-center gap-3 py-16 text-center">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="h-10 w-10 text-[var(--ink-muted)] opacity-30" aria-hidden><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
          <p className="text-[0.875rem] font-semibold text-[var(--ink-muted)]">No repairs found</p>
          <p className="text-[0.75rem] text-[var(--ink-muted)]">
            {hasAnyFilter ? "Try a different status or clear filters" : "New jobs will appear here"}
          </p>
          {hasAnyFilter && (
            <Link href="/jobs" className="mt-1 inline-flex rounded-full border border-[var(--accent)]/40 px-4 py-1.5 text-[0.75rem] font-semibold text-[var(--accent)]">
              Clear filters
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
    </div>
  );
}

export const dynamic = "force-dynamic";

import { loadScreenWords } from "@/lib/trades/screen-words";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { FilterDisclosure } from "@/app/(app)/payout-followups/toolbar-parts";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { JobTable, JobRow } from "@/components/jobs/JobTable";
import { isJobOverdue } from "@/lib/jobs/overdue";
import { JobsAttentionStrip } from "@/components/jobs/JobsAttentionStrip";
import { UI_JOB_STATUSES } from "@/lib/job-status";
import { getClientBill, getExternalTechBill } from "@/lib/billing";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { can } from "@/lib/permissions";
import { prisma, type Row } from "@/lib/prisma";
import { cancelPendingJobMessages } from "@/lib/notifications/whatsapp-outbox";
import { requireOrgSession } from "@/lib/org-context";
import { deleteStoredFiles } from "@/lib/blob-storage";
import { photoFiles, unusedFiles } from "@/lib/workspace/stored-files";
import { assertModule } from "@/lib/module-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { PAGE_SIZE, pageHrefBuilder, parsePageSize, sizeHrefBuilder } from "@/lib/pagination";

import { clientContactName, clientDisplayName } from "@/lib/client-name";
import { NEED_FILTER_LABEL, needFilterWhere, parseNeedFilter } from "@/lib/dashboard/needs-action-filters";
import { JOB_LIST_FILTER_KEYS, UI_TO_DB_STATUSES, jobListWhere } from "@/lib/jobs/list-where";
import { DocListToolbar, type DocListFilter, type DocListTab } from "@/app/(app)/documents/invoices/DocListToolbar";
import { StatusSelect } from "@/components/shared/StatusFilter";
import { listHref } from "@/lib/documents/list-query";
import { activeJobDateChoice, jobDateChoices } from "@/lib/jobs/date-choices";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { readFailed } from "@/lib/read-failed";
import { staffStatusWords } from "@/lib/trades/status-words";
import { loadOrgTrade } from "@/lib/trades/org-trade";
import { stageCounts } from "@/lib/trades/stage-filter";
import type { JobStatus } from "@/lib/job-status";
import { tradeLook } from "@/lib/trades/look";
import { TradeIcon } from "@/components/trades/TradeIcon";
import { currentStage } from "@/lib/trades/stage-moves";
type SearchParams = {
  branch?: string;
  status?: string;
  /** One of the business's trade stages (lib/trades/stage-filter). */
  stage?: string;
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
  id: true, jobNumber: true, status: true, stageKey: true, repairPath: true,
  receivedAt: true, updatedAt: true, completedAt: true,
  clientBill: true, clientPaid: true, externalPaid: true,
  externalTechFee: true, externalTechBill: true,
  deviceType: true, brand: true, model: true, serialOrImei: true,
  clientId: true, deviceId: true, assignedToId: true,
  issueDescription: true, diagnosisNotes: true,
  timelineMinMinutes: true, timelineMaxMinutes: true,
  client:     { select: { id: true, fullName: true, phone: true, email: true, organization: true } },
  assignedTo: { select: { id: true, name: true } },
  device:     { select: { id: true, deviceType: true, brand: true, model: true } },
} as const;

// External technicians must never receive client PII or client pricing from the
// server (AGENTS.md invariant). Drop `client` and `clientBill` from their query;
// they keep only their own payout fields (externalTechFee/externalTechBill).
const jobListSelectExternalTech = {
  id: true, jobNumber: true, status: true, stageKey: true, repairPath: true,
  receivedAt: true, updatedAt: true, completedAt: true,
  clientPaid: true, externalPaid: true,
  externalTechFee: true, externalTechBill: true,
  deviceType: true, brand: true, model: true, serialOrImei: true,
  clientId: true, deviceId: true, assignedToId: true,
  issueDescription: true, diagnosisNotes: true,
  timelineMinMinutes: true, timelineMaxMinutes: true,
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


export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { session, user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  // Repair's status words, or a staged trade's phase words (lib/trades).
  const statusOptionLabel = staffStatusWords(org.tradeKey);
  const orgTrade = await loadOrgTrade(orgId);
  const filters = await searchParams;
  const jobsError = (filters.error ?? "").trim();
  const q = (filters.q ?? "").trim();
  const statusValueRaw = (filters.status ?? "").split(",")[0]?.trim() ?? "";
  const statusValue = (UI_JOB_STATUSES as readonly string[]).includes(statusValueRaw) ? statusValueRaw : "";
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
  // Which jobs the list shows: lib/jobs/list-where, shared with the
  // spreadsheet download so the file holds the jobs on screen.
  // ADR-012: someone who sees every branch may narrow the list to one, as on
  // the Dashboard; the id is checked against this business's branches.
  const branchView = await resolveBranchView(orgId, user, filters.branch);
  const { where, roleScopeFilter, overdueWhere, pricingFilter } = await jobListWhere(prisma, {
    orgId,
    zone: org.timezone,
    user: { id: session.user.id, role: user.role, permissions: user.permissions, branchId: user.branchId },
    filters: { ...filters, branch: branchView.picked ?? undefined },
    stages: orgTrade.stages,
  });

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

  // A business with trade stages counts its jobs by stage, for its tabs.
  const stageCountMap = orgTrade.stages
    ? stageCounts(
        orgTrade.stages,
        (await prisma.job.groupBy({
          by: ["status", "stageKey"],
          where: { orgId, ...roleScopeFilter },
          _count: { _all: true },
        }).catch(() => [] as Array<{ status: JobStatus; stageKey: string | null; _count: { _all: number } }>))
          .map((r) => ({ status: r.status, stageKey: r.stageKey, n: r._count._all })),
      )
    : null;

  // Unfiltered total for the "All" chip. `total` is the count of the CURRENT
  // query, so while a filter is applied it understates — the chip that clears
  // every filter should say how many jobs it will show, not how many are showing.
  const allJobsCount = [...dbStatusCountMap.values()].reduce((sum, n) => sum + n, 0);

  // Attention counts — aggregate counts only (no rows), scoped to org + role.
  const [overdueCount, completedUnpaidCount] = await Promise.all([
    prisma.job.count({ where: { orgId, ...roleScopeFilter, AND: [overdueWhere] } }).catch(readFailed("(app)/jobs/page.tsx", 0)),
    prisma.job.count({ where: { orgId, ...roleScopeFilter, AND: [needFilterWhere("unpaid")] } }).catch(readFailed("(app)/jobs/page.tsx", 0)),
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
    await assertModule(deleteOrgId, "JOBS");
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

    // Technician payouts are money paid out with ledger entries of their own,
    // and held parts are stock set aside: deleting the job would erase the
    // first and strand the second (finding 71).
    const [payouts, held] = await Promise.all([
      prisma.technicianPayout.count({ where: { orgId: deleteOrgId, jobId: id } }),
      prisma.partReservation.count({ where: { jobId: id, status: "RESERVED" } }),
    ]);
    if (payouts > 0 || held > 0) {
      redirect(
        `/jobs?error=${encodeURIComponent(
          payouts > 0
            ? `This job has ${(await loadScreenWords(deleteOrgId)).worker} payouts recorded, so deleting it would erase them. Close the job instead.`
            : "This job is holding parts. Release them first, or close the job instead.",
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
    // Nothing queued for it goes out after it is gone (finding 78).
    await cancelPendingJobMessages(deleteOrgId, id, "Job deleted");
    const files = await photoFiles(prisma, { jobId: id, job: { orgId: deleteOrgId } });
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
    // Last, so slow storage cannot keep the deletion from being written down.
    // What could not be deleted is named: nothing else points at it any more.
    if (files.length > 0) {
      const filesLeft = await unusedFiles(prisma, files).then(deleteStoredFiles).then((result) => result.left, (error) => {
        console.error("[jobs] photo files of a deleted job:", error);
        return files;
      });
      if (filesLeft.length > 0) {
        await writeSystemAuditEvent({
          orgId: deleteOrgId,
          actorUserId: user.id,
          entityType: "Job",
          entityId: id,
          action: "JOB_FILES_LEFT",
          summary: `Job ${doomed.jobNumber} was deleted; ${filesLeft.length} photo files not confirmed deleted`,
          after: { filesLeft },
        });
      }
    }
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
    }).catch(readFailed("(app)/jobs/page.tsx", []));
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
      // A staged trade's rows name the stage (lib/trades); repair rows name the status.
      stageLabel: orgTrade.stages && job.status !== "CLOSED" ? currentStage(orgTrade.stages, job)?.label ?? null : null,
      stageKey: job.stageKey ?? null,
      deviceType: job.device?.deviceType ?? fallbackFields.deviceType ?? "OTHER",
      brand: job.device?.brand ?? fallbackFields.brand ?? "",
      model: job.device?.model ?? fallbackFields.model ?? "",
      clientName: "client" in job ? clientDisplayName(job.client, "") || undefined : undefined,
      clientPhone: "client" in job ? job.client?.phone ?? null : null,
      clientEmail: "client" in job ? job.client?.email ?? null : null,
      // The person to ask for, when the client is a business.
      clientContact: "client" in job ? clientContactName(job.client) : null,
      issue: job.issueDescription ?? null,
      assignedTo: job.assignedTo?.name ?? job.oneTimeExternalAssignment?.technicianName,
      receivedAt: job.receivedAt,
      updatedAt: job.updatedAt,
      overdue: isJobOverdue(job),
      externalTechBill: externalTechRole || can.viewCosts(user) ? getExternalTechBill(job) : null,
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
  // The download holds the jobs the list is showing: the same filters, every page.
  const exportQuery = new URLSearchParams({
    type: "jobs",
    ...Object.fromEntries(JOB_LIST_FILTER_KEYS.filter((key) => preserved[key]).map((key) => [key, preserved[key]])),
  }).toString();
  const returnTo = returnToQuery ? `/jobs?${returnToQuery}` : "/jobs";

  const hasAdvancedFilters = Boolean(filters.deviceType || filters.repairPath || filters.pricing || filters.from || filters.to || sort === "job_number_desc");
  const hasAnyFilter = Boolean(filters.q || filters.status || filters.stage || filters.overdue || need || hasAdvancedFilters);

  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";

  const preservedWithoutStatus = Object.fromEntries(
    Object.entries(preserved).filter(([key]) => key !== "status" && key !== "stage" && key !== "page"),
  ) as Record<string, string>;
  // A status tab and "My jobs" are tabs of one row, so one turns the other off.
  function statusChipHref(nextStatus: string, nextStage = "") {
    const params = new URLSearchParams(preservedWithoutStatus);
    params.delete("mine");
    if (nextStatus) params.set("status", nextStatus);
    if (nextStage) params.set("stage", nextStage);
    const query = params.toString();
    return query ? `/jobs?${query}` : "/jobs";
  }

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

  // The tiles above use these names too. Overdue is a tile, not a tab: the
  // tab said the same thing again and wrapped onto a row of its own at 1280.
  const TAB_LABEL: Partial<Record<string, string>> = { REFERRED: "Sent out" };
  const MAIN_TABS = ["RECEIVED", "DIAGNOSING", "AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP", "COMPLETED"] as const;
  const tabStatuses = [
    ...MAIN_TABS,
    ...UI_JOB_STATUSES.filter((st) => !(MAIN_TABS as readonly string[]).includes(st)),
  ];
  // A trade's tabs are its own stages, then its cancelled jobs.
  const stageValue = orgTrade.stages?.some((st) => st.key === filters.stage) ? (filters.stage as string) : "";
  const statusTabs: DocListTab[] = orgTrade.stages && stageCountMap
    ? [
        ...orgTrade.stages.map((st) => ({
          key: `stage-${st.key}`,
          label: st.label,
          href: statusChipHref("", st.key),
          count: stageCountMap.get(st.key) ?? 0,
          active: stageValue === st.key,
        })),
        { key: "CLOSED", label: statusOptionLabel.CLOSED, href: statusChipHref("CLOSED"), count: uiStatusCountMap.get("CLOSED") ?? 0, active: statusValue === "CLOSED" && !stageValue },
      ]
    : tabStatuses.map((st) => ({
        key: st,
        label: TAB_LABEL[st] ?? statusOptionLabel[st],
        href: statusChipHref(st),
        count: uiStatusCountMap.get(st) ?? 0,
        active: statusValue === st,
      }));
  const tabs: DocListTab[] = [
    { key: "all", label: "All", href: allHref, count: allJobsCount || (total ?? 0), active: !statusValue && !stageValue && !isMine && !isOverdue && !need },
    ...statusTabs,
    ...(isExternalTech ? [] : [{ key: "mine", label: "My jobs", href: mineHref, active: isMine }]),
  ];

  const canFilterByPrice = !isExternalTech && can.approveInvoices(user);

  // Dropdowns, as the document lists have (design review AA2d): each one is
  // a link that keeps every other choice.
  const listCurrent = Object.fromEntries(
    Object.entries(preserved).filter(([k]) => k !== "page" && k !== "adv"),
  ) as Record<string, string>;
  const jobsHref = (change: Record<string, string>) => listHref("/jobs", listCurrent, change);
  const dropdown = (label: string, param: string, active: string, options: [string, string][]): DocListFilter => ({
    label,
    active: active || "all",
    options: options.map(([key, text]) => ({ key: key || "all", label: text, href: jobsHref({ [param]: key }) })),
  });
  const dateChoices = jobDateChoices();
  const activeDate = activeJobDateChoice(dateChoices, filters.from ?? "", filters.to ?? "");
  // A trade's jobs carry no device type (every one is Other), so the device
  // filter is repair's alone.
  const tradeJobs = org.tradeKey !== "repair";
  const listFilters: DocListFilter[] = isExternalTech ? [] : [
    ...(tradeJobs ? [] : [dropdown("Device", "deviceType", filters.deviceType ?? "", [
      ["", "All devices"], ["PHONE_ANDROID", "Android phone"], ["PHONE_IPHONE", "iPhone"], ["TABLET", "Tablet"],
      ["WINDOWS_PC", "Windows PC"], ["MAC", "Mac"], ["OTHER", "Other"],
    ])]),
    dropdown(tradeJobs ? "Done by" : "Repaired by", "repairPath", filters.repairPath ?? "", [
      ["", tradeJobs ? "Anyone" : "Any repairer"], ["IN_HOUSE", "Our workshop"], ["EXTERNAL", tradeJobs ? `Outside ${orgTrade.template.words.worker}` : "Outside technician"],
    ]),
    ...(canFilterByPrice
      ? [dropdown("Price", "pricing", pricingFilter ?? "", [["", "Any price"], ["needs", "No price yet"], ["priced", "Has a price"]])]
      : []),
    {
      label: "Date",
      active: activeDate,
      options: [
        ...dateChoices.map((c) => ({ key: c.key, label: c.label, href: jobsHref({ from: c.from, to: c.to }) })),
        ...(activeDate === "other"
          ? [{ key: "other", label: `${filters.from || "…"} to ${filters.to || "today"}`, href: jobsHref({}) }]
          : []),
      ],
    },
  ];
  // Phones have no column headings to sort by.
  const orderOptions = [
    { key: "received_desc", label: "Newest first", href: jobsHref({ sort: "" }) },
    { key: "job_number_desc", label: "Highest job number first", href: jobsHref({ sort: "job_number_desc" }) },
  ];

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

      {branchView.showPicker && user.role !== "TECHNICIAN_EXTERNAL" ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}

      {/* A dashboard "Needs action" row, named, at every width. */}
      {need || isOverdue ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-4 py-2.5 text-[0.8125rem]">
          <span className="text-[var(--ink)]">
            Showing: <span className="font-semibold">{need ? NEED_FILTER_LABEL[need] : "Overdue"}</span>
            <span className="text-[var(--ink-muted)]"> ({total ?? 0} {(total ?? 0) === 1 ? "job" : "jobs"})</span>
          </span>
          <Link
            href={need ? clearNeedHref : overdueChipHref}
            className="shrink-0 text-[0.75rem] font-semibold text-[var(--accent)] hover:underline"
          >
            Clear
          </Link>
        </div>
      ) : null}

      {/* External technicians get no cards: the counts are the shop's, not theirs. */}
      {isExternalTech ? null : (
        <JobsAttentionStrip
          cards={[
            { key: "overdue", label: "Overdue", count: overdueCount, tone: "crit", href: overdueChipHref },
            { key: "awaiting", label: statusOptionLabel.AWAITING_APPROVAL, count: uiStatusCountMap.get("AWAITING_APPROVAL") ?? 0, tone: "warn", href: statusChipHref("AWAITING_APPROVAL") },
            { key: "ready", label: statusOptionLabel.READY_FOR_PICKUP, count: uiStatusCountMap.get("READY_FOR_PICKUP") ?? 0, tone: "good", href: statusChipHref("READY_FOR_PICKUP") },
            // Money: only for roles that can act on it. Opens the jobs it
            // counts (needFilterWhere("unpaid")), not every completed job.
            ...(can.viewFinancials(user)
              ? [{ key: "unpaid", label: "Finished, not paid", count: completedUnpaidCount, tone: "accent" as const, href: `/jobs?need=unpaid${branchQuery(branchView)}` }]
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
        filters={listFilters}
        phoneFiltersInExtra
        phoneExtra={
          // On a phone the dropdowns and the order sit behind a Filters
          // button; in the open they filled a third of the screen (AM1).
          <FilterDisclosure active={hasAdvancedFilters}>
            <div className="space-y-2">
              {[...listFilters, { label: "Order", active: sort === "job_number_desc" ? "job_number_desc" : "received_desc", options: orderOptions }].map((f) => (
                <label key={f.label} className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                  {f.label}
                  <StatusSelect label={f.label} active={f.active} options={f.options} className="mt-1 w-full" />
                </label>
              ))}
              {hasAdvancedFilters ? (
                <Link href="/jobs" className="inline-block pt-1 text-[0.8125rem] font-semibold text-[var(--ink-muted)]">Clear filters</Link>
              ) : null}
            </div>
          </FilterDisclosure>
        }
        extra={
          !isExternalTech ? (
            <>
            {can.exportData(user) ? <a href={`/api/lists/export?${exportQuery}`} className="px-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]" title="Download the jobs in this list as a spreadsheet file">Export</a> : null}
            </>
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

      {/* Phone only: clearing a search. */}
      {q ? (
        <div className="flex flex-wrap items-center gap-2 lg:hidden">
          <Link href={clearSearchHref} className="px-1 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink-muted)]">
            Clear search
          </Link>
        </div>
      ) : null}
      {hasAdvancedFilters ? (
        <div className="hidden justify-end lg:flex">
          <Link href="/jobs" className="text-[0.8125rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear filters</Link>
        </div>
      ) : null}
      {filters.dateField === "completedAt" && (filters.from || filters.to) ? (
        <p className="rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-4 py-2.5 text-[0.8125rem] text-[var(--ink)]">
          These dates are the day each job was finished.
        </p>
      ) : null}

      {/* ── Results ── */}
      {rows.length === 0 && !hasAnyFilter && tradeLook(org.tradeKey) ? (
        // A trade's first look at an empty list (lib/trades/look): its icon,
        // what to book first, and the button to book it.
        <div className={`${cardClass} flex flex-col items-center gap-2 px-4 py-14 text-center`}>
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent-muted)] text-[var(--accent-fg)]">
            <TradeIcon shapes={tradeLook(org.tradeKey)!.icon} size={26} />
          </span>
          <p className="text-[0.875rem] font-semibold text-[var(--ink)]">{tradeLook(org.tradeKey)!.emptyJobs.title}</p>
          <p className="max-w-sm text-[0.8125rem] text-[var(--ink-muted)]">{tradeLook(org.tradeKey)!.emptyJobs.body}</p>
          {can.createJob(user) ? (
            <Link href="/jobs/new" className="btn-premium mt-1 rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">New job</Link>
          ) : null}
        </div>
      ) : rows.length === 0 ? (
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
          staged={org.tradeKey !== "repair"}
          stages={orgTrade.stages}
          itemLabel={orgTrade.template.words.item.charAt(0).toUpperCase() + orgTrade.template.words.item.slice(1)}
          workerLabel={orgTrade.template.words.worker.charAt(0).toUpperCase() + orgTrade.template.words.worker.slice(1)}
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

import { JobStatus as JobStatusValues, type Prisma } from "@prisma/client";
import { stageWhere } from "@/lib/trades/stage-filter";
import type { TradeStage } from "@/lib/trades/templates";

import { COMPLETED_JOB_STATUSES, UI_JOB_STATUSES, type JobStatus, type normalizeJobStatus } from "@/lib/job-status";
import { can } from "@/lib/permissions";
import { icontains } from "@/lib/db/search";
import { eatDayEnd, eatDayStart } from "@/lib/date-eat";
import { needFilterWhere, parseNeedFilter } from "@/lib/dashboard/needs-action-filters";
import { overdueJobWhere } from "@/lib/jobs/overdue";
import { TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import type { Db } from "@/lib/prisma";
import { branchWhere } from "@/lib/branches/scope";

/**
 * Which jobs the Jobs list shows, from its filters and the person looking.
 *
 * The list page and its spreadsheet download both call this, so the file
 * holds exactly the jobs on screen (all pages of them). It was inline in
 * app/(app)/jobs/page.tsx; nothing about the rule changed in the move.
 */

export type JobListFilters = {
  status?: string;
  pricing?: string;
  payout?: string;
  deviceType?: string;
  repairPath?: string;
  assignedToId?: string;
  q?: string;
  from?: string;
  to?: string;
  dateField?: string;
  overdue?: string;
  need?: string;
  mine?: string;
  /** A branch picked by someone who sees every branch (ADR-012); never widens a limit. */
  branch?: string;
  /** One of the business's trade stages (lib/trades/stage-filter). */
  stage?: string;
};

/** The filter names above: what a link to the download carries. */
export const JOB_LIST_FILTER_KEYS = [
  "status", "pricing", "payout", "deviceType", "repairPath", "assignedToId",
  "q", "from", "to", "dateField", "overdue", "need", "mine", "branch", "stage",
] as const satisfies ReadonlyArray<keyof JobListFilters>;

type UiStatus = ReturnType<typeof normalizeJobStatus>;

export const UI_TO_DB_STATUSES: Record<UiStatus, JobStatus[]> = {
  RECEIVED: ["RECEIVED"],
  DIAGNOSING: ["DIAGNOSING"],
  REFERRED: ["REFERRED", "PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL"],
  AWAITING_APPROVAL: ["AWAITING_APPROVAL"],
  IN_REPAIR: ["IN_REPAIR", "IN_EXTERNAL_REPAIR", "WAITING_FOR_PARTS", "RETURNED_FROM_EXTERNAL"],
  READY_FOR_PICKUP: ["READY_FOR_PICKUP"],
  COMPLETED: ["COMPLETED", "DELIVERED"],
  CLOSED: ["CLOSED"],
};

/**
 * The branch a person is limited to on the Jobs list (ADR-012). The session
 * user carries `branchId`; a caller that leaves it out gets it read from this
 * business's user row, so no caller can skip the limit by omission. A person
 * who is not a user of this business (a platform admin looking in) has no
 * branch here and sees every branch, as before.
 */
async function listBranchWhere(
  db: Pick<Db, "user">,
  orgId: string,
  user: { id: string; role: string; branchId?: string | null },
  picked?: string | null,
) {
  if (user.branchId !== undefined) return branchWhere(user, picked);
  const row = await db.user.findFirst({ where: { id: user.id, orgId }, select: { branchId: true } });
  return branchWhere({ role: user.role, branchId: row?.branchId ?? null }, picked);
}

export async function jobListWhere(
  db: Pick<Db, "job" | "user">,
  input: {
    orgId: string;
    /** The org's time zone, for whole-day date ranges. */
    zone?: string | null;
    user: { id: string; role: string; permissions: string[]; branchId?: string | null };
    filters: JobListFilters;
    /** The business's trade stages, for the stage filter; none for repair. */
    stages?: readonly TradeStage[] | null;
  },
) {
  const { orgId, user, filters } = input;
  const permissionUser = user as Parameters<typeof can.approveInvoices>[0];
  const q = (filters.q ?? "").trim();
  const statuses = (filters.status ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const uiStatuses = statuses.filter((status) => (UI_JOB_STATUSES as readonly string[]).includes(status));
  const dbStatuses = Array.from(
    new Set(uiStatuses.flatMap((status) => UI_TO_DB_STATUSES[status as UiStatus] ?? [])),
  ) as JobStatus[];
  const pricingFilter = filters.pricing === "needs" || filters.pricing === "priced" ? filters.pricing : "";
  const payoutFilter = filters.payout === "due" || filters.payout === "paid" ? filters.payout : "";
  const need = parseNeedFilter(filters.need);

  // The same rule as the job page (jobs/[id]/page.tsx), so every row a
  // technician sees is one they can open. This used can.searchJobs, which is
  // true for every in-house role: technicians got the whole organisation's
  // list, with client names and phones, and most rows then refused to open.
  const internalCanSearchAll =
    user.role === "TECHNICIAN_INTERNAL"
    && (user.permissions.includes("can_view_external_updates")
      || user.permissions.includes("can_view_external_quotes")
      || can.approveInvoices(permissionUser));

  const assignedScopeFilter =
    filters.assignedToId === "unassigned"
      ? { assignedToId: null as string | null }
      : filters.assignedToId
        ? { assignedToId: filters.assignedToId }
        : {};

  const salesOwnedServiceScopeFilter: Prisma.JobWhereInput =
    ["SALES", "SALES_CORPORATE", "SALES_RETAIL"].includes(user.role)
      ? {
          OR: [{ assignedToId: user.id }, { createdById: user.id }],
          serviceType: { in: ["SOFTWARE", "BOTH"] },
        }
      : {};

  // The branch limit rides with the role limit, so every count the page makes
  // from roleScopeFilter (status chips, overdue, unpaid) covers the same jobs
  // as the list. It only ever narrows: a branch never widens what a role sees.
  const roleScopeFilter: Prisma.JobWhereInput = {
    ...(await listBranchWhere(db, orgId, user, filters.branch)),
    ...(user.role === "TECHNICIAN_EXTERNAL" || (user.role === "TECHNICIAN_INTERNAL" && !internalCanSearchAll)
      ? { assignedToId: user.id }
      : salesOwnedServiceScopeFilter),
  };

  // "Overdue": past the promised time, or over seven days with no promise
  // (lib/jobs/overdue). Worked out once, for this person's own jobs or the
  // whole business as their role allows, and used by the card, the tab count,
  // the list and the "stuck" need, so the number is the number of jobs it
  // opens. ANDed on, so it narrows a chosen status or date range instead of
  // replacing it.
  const overdueWhere = await overdueJobWhere(db, { orgId, ...roleScopeFilter });

  // "Mine" chip: jobs assigned to the current user.
  const mineFilter = filters.mine === "1" ? { assignedToId: user.id } : {};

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
          // Technician cost due, by the Payables rule (lib/finance/payables.ts).
          repairPath: "EXTERNAL" as const,
          externalPaid: false,
          status: { in: [...TECH_COST_DUE_STATUSES] as JobStatus[] },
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
            ...(eatDayStart(filters.from, input.zone) ? { gte: eatDayStart(filters.from, input.zone) as Date } : {}),
            ...(eatDayEnd(filters.to, input.zone) ? { lte: eatDayEnd(filters.to, input.zone) as Date } : {}),
          },
        }
      : {}),
    ...assignedScopeFilter,
    ...roleScopeFilter,
    // Last, and as an AND, so it narrows whatever else is set rather than
    // overwriting a status or assignee condition with its own. "stuck" is the
    // overdue rule (lib/jobs/overdue.ts). A payout is due only where a cost is set.
    ...(need || payoutFilter === "due"
      ? {
          AND: [
            ...(payoutFilter === "due" ? [{ OR: [{ externalTechFee: { gt: 0 } }, { externalTechBill: { gt: 0 } }] }] : []),
            ...(need ? [need === "stuck" ? overdueWhere : needFilterWhere(need)] : []),
          ],
        }
      : {}),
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

  const onStage = input.stages && filters.stage
    ? stageWhere(input.stages, filters.stage, Object.values(JobStatusValues) as JobStatus[])
    : null;
  const listed: Prisma.JobWhereInput =
    filters.overdue === "1" ? { AND: [filteredWhere, overdueWhere] } : filteredWhere;
  const where: Prisma.JobWhereInput = onStage ? { AND: [listed, onStage] } : listed;

  return { where, roleScopeFilter, overdueWhere, need, pricingFilter };
}

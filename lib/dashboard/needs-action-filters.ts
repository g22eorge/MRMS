import type { Prisma } from "@prisma/client";

import { ACTIVE_JOB_STATUSES, ACTIVE_STATUSES_EXPECTING_CONTACT, type JobStatus } from "@/lib/job-status";
import { filterSupportedJobStatuses } from "@/lib/job-status-server";

/**
 * The job conditions behind the dashboard's "Needs action" rows.
 *
 * The dashboard counts them and the job list filters by them (`/jobs?need=`),
 * from this one definition, so the number on a row is the number of jobs the
 * row opens. They used to be written twice and drifted: the "Overdue jobs"
 * row and the list's overdue filter disagreed on which statuses counted.
 */

export const STUCK_AFTER_DAYS = 7;
export const LONG_STUCK_DAYS = 90;

const DAY_MS = 86_400_000;

/** Active work the shop itself still has to do: not waiting on the customer to collect. */
const WORK_STATUSES = ACTIVE_JOB_STATUSES.filter((s) => s !== "READY_FOR_PICKUP");

export type NeedFilter = "stuck" | "unassigned" | "uncontacted" | "unpaid";

export const NEED_FILTERS: readonly NeedFilter[] = ["stuck", "unassigned", "uncontacted", "unpaid"];

export function parseNeedFilter(value: string | null | undefined): NeedFilter | null {
  return NEED_FILTERS.includes(value as NeedFilter) ? (value as NeedFilter) : null;
}

export const NEED_FILTER_LABEL: Record<NeedFilter, string> = {
  stuck: `Stuck over ${STUCK_AFTER_DAYS} days`,
  unassigned: "No technician",
  uncontacted: "Client never updated",
  unpaid: "Completed, unpaid",
};

export function needFilterWhere(need: NeedFilter, now: Date = new Date()): Prisma.JobWhereInput {
  switch (need) {
    case "stuck":
      return {
        status: { in: filterSupportedJobStatuses(WORK_STATUSES) as JobStatus[] },
        receivedAt: { lt: new Date(now.getTime() - STUCK_AFTER_DAYS * DAY_MS) },
      };
    case "unassigned":
      return {
        status: { in: filterSupportedJobStatuses(WORK_STATUSES) as JobStatus[] },
        assignedToId: null,
      };
    case "uncontacted":
      return {
        status: { in: filterSupportedJobStatuses(ACTIVE_STATUSES_EXPECTING_CONTACT) as JobStatus[] },
        lastClientContactAt: null,
      };
    case "unpaid":
      return { status: "COMPLETED", clientBill: { gt: 0 }, clientPaid: false };
  }
}

/** Start of the window "long stuck" counts from. */
export function longStuckBefore(now: Date = new Date()): Date {
  return new Date(now.getTime() - LONG_STUCK_DAYS * DAY_MS);
}

import type { Prisma } from "@prisma/client";

import { ACTIVE_JOB_STATUSES, ACTIVE_STATUSES_EXPECTING_CONTACT, type JobStatus, COMPLETED_JOB_STATUSES } from "@/lib/job-status";

/**
 * The job conditions behind the dashboard's "Needs action" rows.
 *
 * The dashboard counts them and the job list filters by them (`/jobs?need=`),
 * from this one definition, so the number on a row is the number of jobs the
 * row opens. They used to be written twice and drifted: the "Overdue jobs"
 * row and the list's overdue filter disagreed on which statuses counted.
 */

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
  stuck: "Overdue",
  unassigned: "No technician",
  uncontacted: "Client never updated",
  unpaid: "Completed, unpaid",
};

/**
 * "stuck" is the overdue rule (lib/jobs/overdue.ts, owner 2026-12-08): past
 * the promised time, or a week in the shop with no promise. It needs a read,
 * so it is `overdueJobWhere`, not this function.
 */
export function needFilterWhere(need: Exclude<NeedFilter, "stuck">, now: Date = new Date()): Prisma.JobWhereInput {
  void now;
  switch (need) {
    case "unassigned":
      return {
        status: { in: WORK_STATUSES as JobStatus[] },
        assignedToId: null,
      };
    case "uncontacted":
      return {
        status: { in: ACTIVE_STATUSES_EXPECTING_CONTACT as JobStatus[] },
        lastClientContactAt: null,
      };
    case "unpaid":
      return { status: { in: [...COMPLETED_JOB_STATUSES] }, clientBill: { gt: 0 }, clientPaid: false };
  }
}

/** Start of the window "long stuck" counts from. */
export function longStuckBefore(now: Date = new Date()): Date {
  return new Date(now.getTime() - LONG_STUCK_DAYS * DAY_MS);
}

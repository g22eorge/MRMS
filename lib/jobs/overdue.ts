import type { Prisma } from "@prisma/client";

import { ACTIVE_JOB_STATUSES, type JobStatus } from "@/lib/job-status";
import type { Db } from "@/lib/prisma";

/**
 * When a job is overdue (owner's decision, 2026-12-06).
 *
 * A job is overdue when its promised time has passed. A job with no promised
 * time is overdue once it has been in the shop for more than seven days.
 *
 * Job has no promised date of its own. The promise is the longest time the
 * technician said the repair would take (`timelineMaxMinutes`, or
 * `timelineMinMinutes` when only that is set), counted from `receivedAt`.
 *
 * Only work the shop still has to do counts: a job waiting for the client to
 * collect it, or finished, is never overdue.
 *
 * `isJobOverdue` is the rule. The database cannot add minutes held in one
 * column to a date held in another inside a Prisma `where`, so
 * `overdueJobWhere` keeps the two in step this way: jobs with a promise are
 * read (three small columns) and put through `isJobOverdue` itself, and jobs
 * with no promise are matched by `overdueFallbackBefore`, the same cutoff
 * `isJobOverdue` uses. tests/unit/job-overdue.test.ts holds both to one answer.
 */

export const OVERDUE_FALLBACK_DAYS = 7;

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** Statuses in which a job can be overdue: active work, not waiting for pickup. */
export const OVERDUE_STATUSES: readonly JobStatus[] = ACTIVE_JOB_STATUSES.filter(
  (s) => s !== "READY_FOR_PICKUP",
);

export type OverdueFacts = {
  status: string;
  receivedAt: Date;
  timelineMinMinutes?: number | null;
  timelineMaxMinutes?: number | null;
};

/** The columns `isJobOverdue` needs, plus the id. None is client or price data. */
export const OVERDUE_FACTS_SELECT = {
  id: true,
  status: true,
  receivedAt: true,
  timelineMinMinutes: true,
  timelineMaxMinutes: true,
} as const;

/** The time the job was promised for, or null when nobody gave one. */
export function promisedAt(job: OverdueFacts): Date | null {
  const minutes = job.timelineMaxMinutes ?? job.timelineMinMinutes ?? null;
  if (minutes === null || !(minutes > 0)) return null;
  return new Date(job.receivedAt.getTime() + minutes * MINUTE_MS);
}

/** Jobs with no promise received before this are overdue. */
export function overdueFallbackBefore(now: Date = new Date()): Date {
  return new Date(now.getTime() - OVERDUE_FALLBACK_DAYS * DAY_MS);
}

export function isJobOverdue(job: OverdueFacts, now: Date = new Date()): boolean {
  if (!(OVERDUE_STATUSES as readonly string[]).includes(job.status)) return false;
  const promised = promisedAt(job);
  if (promised) return promised.getTime() < now.getTime();
  return job.receivedAt.getTime() < overdueFallbackBefore(now).getTime();
}

/**
 * The rule as a `where`, given the ids of the jobs with a promise that
 * `isJobOverdue` already called overdue.
 */
export function overdueWhereFor(overduePromisedIds: string[], now: Date = new Date()): Prisma.JobWhereInput {
  return {
    status: { in: OVERDUE_STATUSES as JobStatus[] },
    OR: [
      { timelineMaxMinutes: null, timelineMinMinutes: null, receivedAt: { lt: overdueFallbackBefore(now) } },
      { id: { in: overduePromisedIds } },
    ],
  };
}

/**
 * The overdue jobs inside `scope`, as a `where` to AND onto a count or a list.
 * `scope` must carry the caller's `orgId` and role limits: it is the only
 * thing that bounds the read of jobs with a promise.
 */
export async function overdueJobWhere(
  db: Pick<Db, "job">,
  scope: Prisma.JobWhereInput,
  now: Date = new Date(),
): Promise<Prisma.JobWhereInput> {
  const promised = await db.job.findMany({
    where: {
      AND: [
        scope,
        { status: { in: OVERDUE_STATUSES as JobStatus[] } },
        { OR: [{ timelineMaxMinutes: { not: null } }, { timelineMinMinutes: { not: null } }] },
      ],
    },
    select: OVERDUE_FACTS_SELECT,
  });
  return overdueWhereFor(promised.filter((job) => isJobOverdue(job, now)).map((job) => job.id), now);
}

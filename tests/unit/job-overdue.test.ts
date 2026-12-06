import { readFileSync } from "node:fs";
import { describe, expect, it } from "bun:test";

import {
  OVERDUE_FALLBACK_DAYS,
  isJobOverdue,
  overdueFallbackBefore,
  overdueJobWhere,
  overdueWhereFor,
  promisedAt,
  type OverdueFacts,
} from "@/lib/jobs/overdue";

const now = new Date("2026-12-06T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(now.getTime() - ms);

describe("overdue jobs: past the promised time, else seven days", () => {
  it("takes the promise as the longest time given, counted from the day received", () => {
    const receivedAt = new Date("2026-12-01T09:00:00Z");
    expect(promisedAt({ status: "IN_REPAIR", receivedAt, timelineMinMinutes: 60, timelineMaxMinutes: 180 })?.toISOString())
      .toBe("2026-12-01T12:00:00.000Z");
    expect(promisedAt({ status: "IN_REPAIR", receivedAt, timelineMinMinutes: 60, timelineMaxMinutes: null })?.toISOString())
      .toBe("2026-12-01T10:00:00.000Z");
    expect(promisedAt({ status: "IN_REPAIR", receivedAt })).toBeNull();
    expect(promisedAt({ status: "IN_REPAIR", receivedAt, timelineMaxMinutes: 0 })).toBeNull();
  });

  it("is overdue once the promised time has passed, however new the job", () => {
    // Promised in 2 hours, received 3 hours ago.
    expect(isJobOverdue({ status: "IN_REPAIR", receivedAt: ago(3 * HOUR), timelineMaxMinutes: 120 }, now)).toBe(true);
    // Promised in 2 hours, received 1 hour ago.
    expect(isJobOverdue({ status: "IN_REPAIR", receivedAt: ago(1 * HOUR), timelineMaxMinutes: 120 }, now)).toBe(false);
  });

  it("is not overdue before the promised time, however old the job", () => {
    // Promised in 30 days, received 10 days ago: the 7-day rule does not apply.
    expect(isJobOverdue({ status: "DIAGNOSING", receivedAt: ago(10 * DAY), timelineMaxMinutes: 30 * 24 * 60 }, now)).toBe(false);
  });

  it("falls back to more than seven days when no time was promised", () => {
    expect(OVERDUE_FALLBACK_DAYS).toBe(7);
    expect(isJobOverdue({ status: "RECEIVED", receivedAt: ago(7 * DAY + 1) }, now)).toBe(true);
    expect(isJobOverdue({ status: "RECEIVED", receivedAt: ago(7 * DAY) }, now)).toBe(false);
    expect(isJobOverdue({ status: "RECEIVED", receivedAt: ago(2 * DAY), timelineMaxMinutes: null, timelineMinMinutes: null }, now)).toBe(false);
  });

  it("never calls a job overdue when the shop has no work left on it", () => {
    for (const status of ["READY_FOR_PICKUP", "COMPLETED", "DELIVERED", "CLOSED"]) {
      expect(isJobOverdue({ status, receivedAt: ago(60 * DAY), timelineMaxMinutes: 60 }, now)).toBe(false);
    }
  });
});

describe("overdue jobs: the count and the list give the answer the rule gives", () => {
  type Stored = OverdueFacts & { id: string };
  const jobs: Stored[] = [
    { id: "late-promise", status: "IN_REPAIR", receivedAt: ago(3 * HOUR), timelineMinMinutes: 60, timelineMaxMinutes: 120 },
    { id: "in-time-promise", status: "IN_REPAIR", receivedAt: ago(10 * DAY), timelineMinMinutes: 60, timelineMaxMinutes: 30 * 24 * 60 },
    { id: "min-only-late", status: "DIAGNOSING", receivedAt: ago(2 * DAY), timelineMinMinutes: 60, timelineMaxMinutes: null },
    { id: "zero-promise-old", status: "DIAGNOSING", receivedAt: ago(9 * DAY), timelineMinMinutes: null, timelineMaxMinutes: 0 },
    { id: "no-promise-old", status: "RECEIVED", receivedAt: ago(8 * DAY), timelineMinMinutes: null, timelineMaxMinutes: null },
    { id: "no-promise-new", status: "RECEIVED", receivedAt: ago(1 * DAY), timelineMinMinutes: null, timelineMaxMinutes: null },
    { id: "ready-old", status: "READY_FOR_PICKUP", receivedAt: ago(30 * DAY), timelineMinMinutes: null, timelineMaxMinutes: null },
    { id: "done-late-promise", status: "COMPLETED", receivedAt: ago(30 * DAY), timelineMinMinutes: 60, timelineMaxMinutes: 60 },
  ];

  /** What the database would return for the `where` overdueWhereFor builds. */
  function matches(job: Stored, where: ReturnType<typeof overdueWhereFor>) {
    const w = where as {
      status: { in: string[] };
      OR: [
        { timelineMaxMinutes: null; timelineMinMinutes: null; receivedAt: { lt: Date } },
        { id: { in: string[] } },
      ];
    };
    if (!w.status.in.includes(job.status)) return false;
    const noPromise = job.timelineMaxMinutes == null && job.timelineMinMinutes == null
      && job.receivedAt.getTime() < w.OR[0].receivedAt.lt.getTime();
    return noPromise || w.OR[1].id.in.includes(job.id);
  }

  it("builds a where that picks exactly the jobs isJobOverdue picks", async () => {
    let asked: unknown = null;
    // Stands in for the database: returns the jobs with a promise, as the
    // query asks, and records the query.
    const db = {
      job: {
        findMany: async (args: unknown) => {
          asked = args;
          return jobs.filter((j) =>
            j.timelineMaxMinutes != null || j.timelineMinMinutes != null,
          ).filter((j) => !["READY_FOR_PICKUP", "COMPLETED"].includes(j.status));
        },
      },
    };
    const scope = { orgId: "org_1", assignedToId: "tech_1" };
    const where = await overdueJobWhere(db as never, scope, now);

    const byWhere = jobs.filter((j) => matches(j, where)).map((j) => j.id).sort();
    const byRule = jobs.filter((j) => isJobOverdue(j, now)).map((j) => j.id).sort();
    expect(byWhere).toEqual(byRule);
    expect(byRule).toEqual(["late-promise", "min-only-late", "no-promise-old", "zero-promise-old"]);

    // The read of jobs with a promise stays inside the caller's org and role.
    const query = asked as { where: { AND: unknown[] }; select: Record<string, boolean> };
    expect(query.where.AND[0]).toEqual(scope);
    expect(Object.keys(query.select).sort()).toEqual(["id", "receivedAt", "status", "timelineMaxMinutes", "timelineMinMinutes"]);
  });

  it("uses the same seven-day cutoff in the where as in the rule", () => {
    const where = overdueWhereFor([], now) as { OR: [{ receivedAt: { lt: Date } }, unknown] };
    expect(where.OR[0].receivedAt.lt.toISOString()).toBe(overdueFallbackBefore(now).toISOString());
    expect(where.OR[0].receivedAt.lt.toISOString()).toBe("2026-11-29T12:00:00.000Z");
  });

  it("is the one rule behind the Jobs card, tab and list, and the Technicians page", () => {
    const jobsPage = readFileSync("app/(app)/jobs/page.tsx", "utf8");
    // The list's filter lives in lib/jobs/list-where, which the page and its
    // spreadsheet download both call; it hands the page the same overdueWhere.
    const listWhere = readFileSync("lib/jobs/list-where.ts", "utf8");
    expect(jobsPage).toContain("const { where, roleScopeFilter, overdueWhere, pricingFilter } = await jobListWhere(prisma, {");
    expect(listWhere).toContain("const overdueWhere = await overdueJobWhere(db, { orgId, ...roleScopeFilter });");
    expect(jobsPage).toContain("prisma.job.count({ where: { orgId, ...roleScopeFilter, AND: [overdueWhere] } })");
    expect(listWhere).toContain('filters.overdue === "1" ? { AND: [filteredWhere, overdueWhere] } : filteredWhere');
    const technicians = readFileSync("app/(app)/technicians/page.tsx", "utf8");
    expect(technicians).toContain("isJobOverdue(job, now)");
    expect(technicians).not.toContain("STUCK_AFTER_DAYS");
  });
});

import { loadScreenWords } from "@/lib/trades/screen-words";
import { loadOrgZone } from "@/lib/org-zone";
import { startOfDayIn } from "@/lib/date-ranges";
import Link from "next/link";

import { StickyKpiRow } from "@/components/mobile/StickyKpiRow";
import { JobStatus, COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { routeLabel } from "@/lib/nav/registry";
import { prisma } from "@/lib/prisma";

import type { BranchScope } from "./data";
import { DashboardHero } from "./shared";

export async function TechFieldDashboard({ userId, orgId, branch = {} }: { userId: string; orgId?: string | null; branch?: BranchScope }) {
  const todayStart = startOfDayIn(new Date(), await loadOrgZone(orgId));
  const sw = await loadScreenWords(orgId);

  const [assignedJobs, completedToday] = await Promise.all([
    prisma.job.count({
      where: {
        ...branch,
        assignedToId: userId,
        status: {
          in: ["RECEIVED", "DIAGNOSING", "IN_REPAIR"] as JobStatus[],
        },
      },
    }),
    prisma.job.count({
      where: {
        ...branch,
        assignedToId: userId,
        status: { in: [...COMPLETED_JOB_STATUSES] },
        completedAt: { gte: todayStart },
      },
    }),
  ]);

  return (
    <div className="space-y-4">
      <DashboardHero
        title={`Field ${sw.Worker}`}
        summary="View your assigned jobs and complete field visits."
        primaryHref="/jobs"
        primaryLabel={routeLabel("/jobs")}
      />

      <StickyKpiRow
        items={[
          { label: "Assigned", value: String(assignedJobs), href: "/jobs", tone: "brand" },
          { label: "Completed Today", value: String(completedToday), href: "/jobs?status=COMPLETED", tone: "success" },
        ]}
      />

      <div className="grid gap-3 grid-cols-2">
        <Link href="/jobs" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Assigned Jobs</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{assignedJobs}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">View queue →</p>
        </Link>
        <Link href="/jobs?status=COMPLETED" className="dc-card px-3 py-2.5 transition hover:-translate-y-[2px] sm:p-5">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Completed Today</p>
          <p className="mt-1 text-xl font-semibold text-[var(--accent)]">{completedToday}</p>
          <p className="mt-2 text-xs font-medium text-[var(--accent)]">View completed →</p>
        </Link>
      </div>
    </div>
  );
}

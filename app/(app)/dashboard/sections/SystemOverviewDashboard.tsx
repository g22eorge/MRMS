import Link from "next/link";

import { ACTIVE_JOB_STATUSES, COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { routeLabel } from "@/lib/nav/registry";
import { prisma } from "@/lib/prisma";

import type { BranchScope } from "./data";
import { DashboardHero } from "./shared";
import { keepBranchLink } from "@/lib/reports/branch-view";

/** Fallback dashboard for roles without a dedicated view. */
export async function SystemOverviewDashboard({ orgId, branch = {} }: { orgId: string; branch?: BranchScope }) {
  const [totalJobs, openJobs, completedJobs] = await Promise.all([
    prisma.job.count({ where: { ...branch, orgId } }),
    prisma.job.count({
      where: {
        orgId,
        ...branch,
        status: { in: [...ACTIVE_JOB_STATUSES] },
      },
    }),
    prisma.job.count({ where: { orgId, ...branch, status: { in: [...COMPLETED_JOB_STATUSES] } } }),
  ]);

  return (
    <div className="space-y-4">
      <DashboardHero
        title="System Overview"
        summary={`${totalJobs} total jobs · ${openJobs} open · ${completedJobs} completed`}
        primaryHref={keepBranchLink("/jobs", branch)}
        primaryLabel={routeLabel("/jobs")}
        secondaryHref="/reports"
        secondaryLabel={routeLabel("/reports")}
        icon={<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="black" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>}
      />

      {/* Quick-link row */}
      <div className="dc-card grid grid-cols-3 divide-x divide-[var(--line)] overflow-hidden">
        {[
          { label: "Total Jobs",  value: String(totalJobs),    href: keepBranchLink("/jobs", branch),                                                                              color: "text-[var(--ink)]" },
          { label: "Open",        value: String(openJobs),     href: keepBranchLink("/jobs?status=RECEIVED,DIAGNOSING,AWAITING_APPROVAL,IN_REPAIR,READY_FOR_PICKUP", branch),       color: "text-[var(--accent)]" },
          { label: "Completed",   value: String(completedJobs),href: keepBranchLink("/jobs?status=COMPLETED", branch),                                                              color: "text-emerald-600" },
        ].map((item) => (
          <Link key={item.label} href={item.href} className="flex flex-col items-center justify-center gap-0.5 py-3 transition hover:bg-[var(--panel-strong)]">
            <p className={`text-lg font-bold ${item.color}`}>{item.value}</p>
            <p className="text-[0.75rem] text-[var(--ink-muted)]">{item.label}</p>
          </Link>
        ))}
      </div>

    </div>
  );
}

import Link from "next/link";

import { SEVERITY } from "@/components/insights/severity";
import { countJobsThisMonth, getLimitsForOrg, isNearLimit } from "@/lib/plan-limits";

async function load(orgId: string) {
  const { maxJobsPerMonth: limit } = await getLimitsForOrg(orgId);
  if (limit === Infinity) return null;
  const used = await countJobsThisMonth(orgId);
  return isNearLimit(used, limit) ? { used, limit } : null;
}

/**
 * Tells an administrator that the plan's jobs for the month are running out,
 * before the front desk finds out with a client waiting. Shown only from 80%.
 */
export async function JobLimitLine({ orgId }: { orgId: string }) {
  // One line must never take the dashboard down with it.
  const usage = await load(orgId).catch((err) => {
    console.error("[dashboard] the job limit line could not be worked out:", err);
    return null;
  });
  if (!usage) return null;
  const { used, limit } = usage;
  const full = used >= limit;

  return (
    <section aria-label="Jobs on your plan" className="mb-5 flex min-h-[3.25rem] flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[var(--dc-line)] bg-[var(--dc-panel)] px-4 py-3">
      <p className="min-w-0 flex-1 basis-64 text-[0.875rem] text-[var(--dc-ink)]">
        <span className={`mr-2 inline-block h-2 w-2 rounded-full ${SEVERITY[full ? "critical" : "serious"].dot}`} aria-hidden />
        <span className="sr-only">{full ? "Limit reached" : "Running low"}: </span>
        {used} of {limit} jobs used this month.{full ? " New jobs are refused until next month." : null}
      </p>
      <Link href="/settings/billing#plans" className="text-[0.8125rem] font-semibold text-[var(--dc-ink)] underline underline-offset-2">See plans</Link>
    </section>
  );
}

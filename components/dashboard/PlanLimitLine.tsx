import Link from "next/link";

import { SEVERITY } from "@/components/insights/severity";
import { countDocumentsThisMonth, countJobsThisMonth, getLimitsForOrg, isNearLimit } from "@/lib/plan-limits";

const KINDS = {
  jobs: { name: "Jobs on your plan", words: "jobs", refused: "New jobs", field: "maxJobsPerMonth", count: countJobsThisMonth },
  documents: { name: "Documents on your plan", words: "quotations and invoices", refused: "New ones, except from a job or a quotation,", field: "maxDocumentsPerMonth", count: (orgId: string) => countDocumentsThisMonth(orgId) },
} as const;

async function load(orgId: string, kind: keyof typeof KINDS) {
  const limit = (await getLimitsForOrg(orgId))[KINDS[kind].field];
  if (limit === Infinity) return null;
  const used = await KINDS[kind].count(orgId);
  return isNearLimit(used, limit) ? { used, limit } : null;
}

/**
 * Says that the plan's jobs, or quotations and invoices, for the month are
 * running out, before somebody finds out with a client waiting. Shown only
 * from 80%. `seePlans` is for an administrator, who can change the plan.
 */
export async function PlanLimitLine({ orgId, kind, seePlans, className = "" }: { orgId: string; kind: keyof typeof KINDS; seePlans: boolean; className?: string }) {
  // One line must never take the page down with it.
  const usage = await load(orgId, kind).catch((err) => {
    console.error(`[plan limits] the ${kind} line could not be worked out:`, err);
    return null;
  });
  if (!usage) return null;
  const { used, limit } = usage;
  const full = used >= limit;
  const { name, words, refused } = KINDS[kind];

  return (
    <section aria-label={name} className={`flex min-h-[3.25rem] flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl border border-[var(--dc-line)] bg-[var(--dc-panel)] px-4 py-3 ${className}`}>
      <p className="min-w-0 flex-1 basis-64 text-[0.875rem] text-[var(--dc-ink)]">
        <span className={`mr-2 inline-block h-2 w-2 rounded-full ${SEVERITY[full ? "critical" : "serious"].dot}`} aria-hidden />
        <span className="sr-only">{full ? "Limit reached" : "Running low"}: </span>
        {used} of {limit} {words} used this month.{full ? ` ${refused} are refused until next month.` : null}
      </p>
      {seePlans ? <Link href="/settings/billing#plans" className="text-[0.8125rem] font-semibold text-[var(--dc-ink)] underline underline-offset-2">See plans</Link> : null}
    </section>
  );
}

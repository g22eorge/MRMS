import Link from "next/link";
import { OrgPlan } from "@prisma/client";

import { PLAN_LABELS, UPGRADE_PLAN, type PlanLimits } from "@/lib/plan-limits";

type Props = {
  plan: OrgPlan;
  limits: PlanLimits;
  usage: {
    users: number;
    jobsThisMonth: number;
    documentsThisMonth: number;
    parts: number;
  };
};

function UsageBar({ current, max, label }: { current: number; max: number; label: string }) {
  const pct = max === Infinity ? 0 : Math.min(100, Math.round((current / max) * 100));
  const isNear = pct >= 80;
  const isHit = pct >= 100;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--ink-muted)]">{label}</span>
        <span className={isHit ? "font-semibold text-red-700 dark:text-red-400" : isNear ? "font-semibold text-amber-800 dark:text-amber-400" : "text-[var(--ink-muted)]"}>
          {max === Infinity ? `${current} / ∞` : `${current} / ${max}`}
        </span>
      </div>
      {max !== Infinity && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
          <div
            className={`h-full rounded-full ${isHit ? "bg-red-500" : isNear ? "bg-amber-500" : "bg-[var(--accent)]"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function PlanBanner({ plan, limits, usage }: Props) {
  const upgradeTo = UPGRADE_PLAN[plan];
  // The free plan has no stock module, so there is nothing to count.
  const hasStock = plan !== "STARTER";
  const isAtAnyLimit =
    (limits.maxUsers !== Infinity && usage.users >= limits.maxUsers) ||
    (limits.maxJobsPerMonth !== Infinity && usage.jobsThisMonth >= limits.maxJobsPerMonth) ||
    (limits.maxDocumentsPerMonth !== Infinity && usage.documentsThisMonth >= limits.maxDocumentsPerMonth) ||
    (hasStock && limits.maxParts !== Infinity && usage.parts >= limits.maxParts);

  return (
    <section className="dc-card p-4 space-y-3">
      <div className="flex items-center justify-between">
        {/* The plan itself is named once, in the card above this one. */}
        <p className="font-semibold text-[var(--ink)]">What you are using</p>
        {upgradeTo && (
          <Link
            href="/settings/billing#plans"
            className="btn-premium rounded-lg px-3 py-1.5 text-xs text-white"
          >
            Upgrade to {PLAN_LABELS[upgradeTo]}
          </Link>
        )}
      </div>

      <div className="space-y-2.5">
        <UsageBar current={usage.users} max={limits.maxUsers} label="Team members" />
        <UsageBar current={usage.jobsThisMonth} max={limits.maxJobsPerMonth} label="Jobs this month" />
        {limits.maxDocumentsPerMonth !== Infinity ? (
          <UsageBar current={usage.documentsThisMonth} max={limits.maxDocumentsPerMonth} label="Quotations and invoices this month" />
        ) : null}
        {hasStock ? <UsageBar current={usage.parts} max={limits.maxParts} label="Stock items" /> : null}
      </div>

      {isAtAnyLimit && upgradeTo && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-400">
          You&apos;ve reached one or more plan limits.{" "}
          <Link href="/settings/billing#plans" className="font-semibold underline underline-offset-2">
            Upgrade to {PLAN_LABELS[upgradeTo]}
          </Link>{" "}
          to continue growing.
        </p>
      )}
    </section>
  );
}

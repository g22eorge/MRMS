import Link from "next/link";

import type { OnboardingStatus } from "@/lib/onboarding-checklist";

/**
 * First-run guidance for a new workspace.
 *
 * Steps are derived from real data (see lib/onboarding-checklist.ts), so this
 * needs no dismiss state: it disappears on its own once every step is done, or
 * after the org's first 30 days.
 */
export function OnboardingChecklist({ status }: { status: OnboardingStatus }) {
  if (!status.show) return null;

  const next = status.steps.find((s) => !s.done);

  return (
    <section className="dc-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--dc-line)] px-5 py-3.5">
        <p className="text-[0.875rem] font-bold text-[var(--dc-ink)]">Get started</p>
        <div className="flex items-center gap-2.5">
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--dc-line)]" role="presentation">
            <div
              className="h-full rounded-full bg-[var(--dc-accent)] transition-[width]"
              style={{ width: `${Math.round((status.doneCount / status.totalCount) * 100)}%` }}
            />
          </div>
          <span className="text-[0.75rem] font-semibold tabular-nums text-[var(--dc-ink-2)]">
            {status.doneCount} of {status.totalCount}
          </span>
        </div>
      </div>

      <ul className="divide-y divide-[var(--dc-line)]">
        {/* Finished steps drop off; the count above says how many. */}
        {status.steps.filter((step) => !step.done).map((step) => (
          <li key={step.id} className="flex items-center gap-3 px-5 py-3">
            <span aria-hidden="true" className="h-5 w-5 shrink-0 rounded-full border border-[var(--dc-line)]" />
            <div className="min-w-0 flex-1">
              <p className="text-[0.8125rem] font-semibold text-[var(--dc-ink)]">{step.title}</p>
              <p className="text-[0.75rem] text-[var(--dc-ink-3)] max-sm:hidden">{step.description}</p>
            </div>
            <Link
              href={step.href}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold transition ${
                step.id === next?.id
                  ? "dc-btn"
                  : "border border-[var(--dc-line)] text-[var(--dc-ink-2)] hover:text-[var(--dc-ink)]"
              }`}
            >
              {step.cta}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

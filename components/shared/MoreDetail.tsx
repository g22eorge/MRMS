import type { ReactNode } from "react";

/**
 * The lesser parts of a page, closed until asked for. A page shows its few
 * figures and one table; everything else waits here, so it reads at a glance.
 */
export function MoreDetail({ title = "More detail", children, className = "" }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <details className={`group ${className}`}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 text-sm font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)] [&::-webkit-details-marker]:hidden">
        {title}
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-[var(--ink-muted)] transition-transform group-open:rotate-90">
          <path d="m9 6 6 6-6 6" />
        </svg>
      </summary>
      <div className="mt-4 space-y-4">{children}</div>
    </details>
  );
}

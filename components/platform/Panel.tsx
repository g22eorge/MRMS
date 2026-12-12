import type { ReactNode } from "react";

/** A titled card on the console, the same card Settings uses. */
export function Panel({
  id,
  title,
  description,
  aside,
  flush = false,
  children,
}: {
  id?: string;
  title: string;
  description?: ReactNode;
  /** Right of the title: a count or a badge. */
  aside?: ReactNode;
  /** No padding round the content, for a table or a divided list. */
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-[0.8125rem] font-semibold text-[var(--ink)]">{title}</h2>
          {description ? <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{description}</p> : null}
        </div>
        {aside}
      </div>
      <div className={flush ? "" : "space-y-3 px-4 py-3"}>{children}</div>
    </section>
  );
}

/** One figure or fact with its label. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.75rem] text-[var(--ink-muted)]">{label}</dt>
      <dd className="mt-0.5 text-[0.8125rem] font-medium text-[var(--ink)] [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export const platformSelectClass =
  "h-9 min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
export const platformLabelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

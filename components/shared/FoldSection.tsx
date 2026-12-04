import { useId, type ReactNode } from "react";

/**
 * A less-used part of a long page. On a phone it starts closed behind its
 * title so the page is a few screens, not seven; tapping the title opens it.
 * On a laptop there is room, so it is always open and the title row is hidden
 * (the section keeps its own heading), unless `always` is set. Plain CSS: nothing moves after load.
 */
export function FoldSection({
  title,
  hint,
  open = false,
  id: anchor,
  always = false,
  children,
  className = "",
}: {
  title: string;
  /** A few words on what is inside, shown beside the title. */
  hint?: string;
  /** Start open on a phone: for the first of several equal parts. */
  open?: boolean;
  /** Fold on a laptop too: for a page whose parts are used one at a time. */
  always?: boolean;
  /** An address other pages link to (#id); arriving by it opens the part. */
  id?: string;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div id={anchor} className={className}>
      <input id={id} type="checkbox" defaultChecked={open} className={`peer sr-only ${always ? "" : "lg:hidden"}`} aria-label={`Show ${title}`} />
      <label
        htmlFor={id}
        className={`flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-sm font-semibold text-[var(--ink)] ${always ? "peer-checked:rounded-b-none peer-checked:border-b-0 peer-checked:bg-[var(--panel-strong)]/50" : "peer-checked:mb-3"} peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-[var(--accent)] peer-checked:[&>svg]:rotate-90 ${always ? "" : "lg:hidden"}`}
      >
        <span className="min-w-0">
          {title}
          {hint ? <span className="ml-2 font-normal text-[var(--ink-muted)]">{hint}</span> : null}
        </span>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--ink-muted)] transition-transform">
          <path d="m9 6 6 6-6 6" />
        </svg>
      </label>
      <div className={`hidden peer-checked:block [:target>&]:block ${always ? "[&>*:first-child]:rounded-t-none" : "lg:block"}`}>{children}</div>
    </div>
  );
}

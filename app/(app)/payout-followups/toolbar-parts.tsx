import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Jobs-style list toolbar pieces shared by Collections, Payables and Expenses:
 * an always-visible GET search field, underline tabs with count bubbles, and a
 * quiet "Filters" disclosure for the less-used options.
 */

export function ToolbarSearch({
  action,
  q,
  hidden,
  placeholder,
  label,
}: {
  action: string;
  q?: string;
  /** Other params to carry along (page is never carried). */
  hidden: Record<string, string | undefined>;
  placeholder: string;
  label: string;
}) {
  return (
    <form method="GET" action={action} className="relative w-full max-w-sm">
      {Object.entries(hidden)
        .filter(([k, v]) => k !== "q" && k !== "page" && v)
        .map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
        <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
      </svg>
      <input
        type="text"
        name="q"
        defaultValue={q}
        aria-label={label}
        placeholder={placeholder}
        className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
      />
    </form>
  );
}

export function tabClass(active: boolean) {
  return `relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
    active
      ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
      : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
  }`;
}

export function TabCount({ n, active }: { n: number; active: boolean }) {
  if (!(n > 0)) return null;
  return (
    <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"}`}>
      {n}
    </span>
  );
}

export function UnderlineTabs({
  label,
  tabs,
  trailing,
}: {
  label: string;
  tabs: { key: string; label: string; href: string; count?: number; active: boolean }[];
  trailing?: ReactNode;
}) {
  return (
    // One row that scrolls on a phone; wrapped, "Tech payouts" sat alone on a
    // second line under its siblings.
    <nav aria-label={label} className="flex items-center gap-x-0.5 overflow-x-auto whitespace-nowrap border-b border-[var(--line)] px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={t.active ? "page" : undefined} className={tabClass(t.active)}>
          {t.label} {typeof t.count === "number" ? <TabCount n={t.count} active={t.active} /> : null}
        </Link>
      ))}
      {trailing ? <div className="ml-auto flex items-center gap-2 py-1.5 pr-1">{trailing}</div> : null}
    </nav>
  );
}

/** Quiet "Filters" button that opens a small panel; marks itself when a filter is on. */
export function FilterDisclosure({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <details data-popup-menu className="group relative max-sm:static">
      <summary
        className={`flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-[10px] border px-3 text-[0.8125rem] font-medium transition [&::-webkit-details-marker]:hidden ${
          active
            ? "border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)]"
            : "border-[var(--line)] bg-[var(--panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
        }`}
      >
        <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
          <path d="M2 4h12M4 8h8M6 12h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        Filters
      </summary>
      {/* On a phone the button is rarely at the right edge, so a panel hung
          from it ran off the left of the screen. There the panel is not tied
          to the button: it keeps its place under it and spans the width of
          whatever holds the toolbar. */}
      <div className="absolute right-0 top-full z-20 mt-1 w-64 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3 shadow-lg max-sm:inset-x-3 max-sm:top-auto max-sm:w-auto">
        {children}
      </div>
    </details>
  );
}

export const filterCtrl =
  "h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

export const quietLink =
  "inline-flex h-9 items-center whitespace-nowrap px-1.5 text-[0.8125rem] font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink)]";

/** One quiet line of related pages. */
export function RelatedLinks({ links }: { links: { label: string; href: string }[] }) {
  if (links.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.75rem] text-[var(--ink-muted)]">
      <span>Related:</span>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className="font-medium underline-offset-2 hover:text-[var(--ink)] hover:underline">
          {l.label}
        </Link>
      ))}
    </p>
  );
}

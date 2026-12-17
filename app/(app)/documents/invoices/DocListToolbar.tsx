import Link from "next/link";
import type { ReactNode } from "react";
import { StatusSelect } from "@/components/shared/StatusFilter";

/** A second choice beside the status tabs (date range, method, type): a dropdown everywhere. */
export type DocListFilter = {
  label: string;
  active: string | null;
  options: { key: string; href: string; label: string }[];
};

export type DocListTab = {
  key: string;
  label: string;
  href: string;
  active: boolean;
  count?: number;
  /** Red bubble and hover, for an Overdue-style tab. */
  danger?: boolean;
};

/**
 * The Jobs toolbar for document lists (invoices, quotations, receipts):
 * desktop gets a visible search field, the primary button on the right and
 * underline status tabs with count bubbles; phones get search, the button and
 * one status dropdown. `hidden` carries the other filters through a search submit.
 */
export function DocListToolbar({
  action,
  q,
  hidden,
  clearHref,
  placeholder,
  phonePlaceholder,
  label,
  tabs,
  primary,
  phonePrimary,
  extra,
  phoneExtra,
  filters = [],
  phoneFiltersInExtra = false,
  navLabel = "Filter by status",
}: {
  action: string;
  q: string;
  hidden: Record<string, string>;
  clearHref: string;
  placeholder: string;
  phonePlaceholder?: string;
  label: string;
  tabs: DocListTab[];
  primary?: ReactNode;
  phonePrimary?: ReactNode;
  /** Optional controls between the search and the primary button (desktop). */
  extra?: ReactNode;
  /** The same controls on a phone: beside the status dropdown, not on a row of their own. */
  phoneExtra?: ReactNode;
  /** Dropdowns shown beside the search on a laptop and under it on a phone. */
  filters?: DocListFilter[];
  /** On a phone, leave the dropdowns out of the toolbar: the page puts them
   *  behind a Filters button in phoneExtra instead (AM1). */
  phoneFiltersInExtra?: boolean;
  navLabel?: string;
}) {
  const phoneFilters = phoneFiltersInExtra ? [] : filters;
  const hiddenInputs = Object.entries(hidden)
    .filter(([, v]) => v)
    .map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const searchIcon = (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-muted)]" aria-hidden="true">
      <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
    </svg>
  );
  const tabClass = (t: DocListTab) =>
    `relative inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2.5 text-[0.8125rem] font-medium transition-colors ${
      t.active
        ? "text-[var(--ink)] after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
        : `text-[var(--ink-muted)] ${t.danger ? "hover:text-red-500" : "hover:text-[var(--ink)]"}`
    }`;
  const bubble = (t: DocListTab) =>
    t.count && t.count > 0 ? (
      <span className={`rounded-full px-1.5 text-[0.6875rem] tabular-nums ${
        t.danger ? "bg-red-500/10 text-red-700 dark:text-red-400" : t.active ? "bg-[var(--accent)]/15 text-[var(--accent)]" : "bg-[var(--panel-strong)]"
      }`}>{t.count}</span>
    ) : null;

  return (
    <>
      <div className="dc-card hidden lg:block">
        <div className="flex items-center gap-2 px-3 pt-3">
          <form method="GET" action={action} className="relative w-full max-w-sm">
            {hiddenInputs}
            {searchIcon}
            <input
              type="text"
              name="q"
              defaultValue={q}
              aria-label={label}
              placeholder={placeholder}
              className="h-9 w-full rounded-[10px] border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.8125rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
            />
          </form>
          {q ? (
            <Link href={clearHref} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {filters.map((f) => (
              <StatusSelect key={f.label} label={f.label} active={f.active} options={f.options} className="!h-9 text-[0.8125rem] font-medium" />
            ))}
            {extra}
            {primary}
          </div>
        </div>
        <nav aria-label={navLabel} className="mt-2 flex flex-wrap items-center gap-x-0.5 border-b border-[var(--line)] px-2">
          {tabs.map((t) => (
            <Link key={t.key} href={t.href} className={tabClass(t)} aria-current={t.active ? "page" : undefined}>
              {t.label} {bubble(t)}
            </Link>
          ))}
        </nav>
      </div>

      <div className="space-y-2 lg:hidden">
        <div className="flex items-center gap-2">
          <form method="GET" action={action} className="relative min-w-0 flex-1">
            {hiddenInputs}
            {searchIcon}
            <input
              type="text"
              name="q"
              defaultValue={q}
              aria-label={label}
              placeholder={phonePlaceholder ?? placeholder}
              className="h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] pl-9 pr-3 text-[0.875rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50"
            />
          </form>
          {phonePrimary}
        </div>
        <div className={phoneExtra ? "relative flex items-center gap-2" : undefined}>
          <div className={`${phoneExtra ? "min-w-0 flex-1" : ""} ${phoneFilters.length ? "grid grid-cols-2 gap-2" : ""}`.trim() || undefined}>
            <StatusSelect
              label={navLabel}
              className="w-full"
              active={tabs.find((t) => t.active)?.key ?? null}
              options={tabs.map((t) => ({ key: t.key, href: t.href, label: t.count ? `${t.label} (${t.count})` : t.label }))}
            />
            {phoneFilters.map((f) => (
              <StatusSelect key={f.label} label={f.label} active={f.active} options={f.options} className="w-full" />
            ))}
          </div>
          {phoneExtra ? <div className="flex shrink-0 items-center gap-2">{phoneExtra}</div> : null}
        </div>
      </div>
    </>
  );
}

/**
 * A sort order as one of the toolbar's dropdowns: it applies on choosing,
 * like every other dropdown, and keeps the list's other choices.
 */
export function sortChoice({
  path,
  keep,
  active,
  defaultKey,
  options,
}: {
  path: string;
  keep: Record<string, string | null | undefined>;
  active: string;
  defaultKey: string;
  options: { key: string; label: string }[];
}): DocListFilter {
  const href = (key: string) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(keep)) if (v && k !== "sort") p.set(k, v);
    if (key !== defaultKey) p.set("sort", key);
    const qs = p.toString();
    return qs ? `${path}?${qs}` : path;
  };
  return { label: "Sort", active, options: options.map((o) => ({ ...o, href: href(o.key) })) };
}

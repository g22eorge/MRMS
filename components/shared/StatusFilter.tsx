"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

export type StatusFilterOption = { key: string; label: string; href: string };

/**
 * The status choices above a list. A laptop has room for them as a row of
 * pills; a phone already has the section tabs as one row, so there they fold
 * into a single dropdown and the page keeps one row of navigation.
 */
export function StatusFilter({
  options,
  active,
  label = "Show",
}: {
  options: StatusFilterOption[];
  active: string;
  label?: string;
}) {
  return (
    <>
      <StatusSelect options={options} active={active} label={label} className="min-w-0 flex-1 sm:hidden" />
      <div className="hidden flex-wrap gap-1.5 sm:flex">
        {options.map((option) => (
          <Link
            key={option.key}
            href={option.href}
            aria-current={active === option.key ? "true" : undefined}
            className={`rounded-full px-3 py-1 text-[0.75rem] font-semibold transition-colors ${
              active === option.key
                ? "border border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]"
                : "border border-transparent text-[var(--ink-muted)] hover:border-[var(--line)] hover:text-[var(--ink)]"
            }`}
          >
            {option.label}
          </Link>
        ))}
      </div>
    </>
  );
}

/**
 * The dropdown on its own, for lists whose laptop layout draws its own tabs.
 * `active` may match no option (a filter reached from elsewhere); the list
 * then says so instead of showing the first choice as if it were selected.
 */
export function StatusSelect({
  options,
  active,
  label = "Show",
  className = "",
}: {
  options: StatusFilterOption[];
  active: string | null;
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const known = active !== null && options.some((option) => option.key === active);
  return (
    <select
      aria-label={label}
      value={known ? (active as string) : ""}
      onChange={(event) => {
        const next = options.find((option) => option.key === event.target.value);
        if (next) router.push(next.href);
      }}
      className={`h-11 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 text-sm font-semibold text-[var(--ink)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 ${className}`}
    >
      {known ? null : <option value="">Other filter</option>}
      {options.map((option) => (
        <option key={option.key} value={option.key}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

import Link from "next/link";
import { shownDeviceName } from "@/lib/jobs/device-name";

/**
 * A short, clickable list on a role home: a title with its full count, up to a
 * handful of rows, and a link to the whole list. Rows say what the reader will
 * act on; the tone on the right marks what is late.
 */
export type WorkRow = {
  key: string;
  href: string;
  title: string;
  sub?: string | null;
  right?: string | null;
  rightSub?: string | null;
  tone?: "crit" | "warn" | "good" | null;
};

const TONE: Record<NonNullable<WorkRow["tone"]>, string> = {
  crit: "text-[var(--dc-crit)]",
  warn: "text-[var(--dc-warn)]",
  good: "text-emerald-700 dark:text-emerald-400",
};

export function WorkList({
  title,
  count,
  rows,
  href,
  hrefLabel = "See all",
  empty,
  className = "",
}: {
  title: string;
  count?: number;
  rows: WorkRow[];
  href?: string;
  hrefLabel?: string;
  empty: string;
  className?: string;
}) {
  const more = count != null && count > rows.length;
  return (
    <section className={`dc-card min-w-0 overflow-hidden ${className}`}>
      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
        <h3 className="text-[0.875rem] font-semibold text-[var(--ink)]">
          {title}
          {count != null ? <span className="ml-1.5 font-normal tabular-nums text-[var(--ink-muted)]">{count}</span> : null}
        </h3>
        {href && rows.length > 0 ? (
          <Link href={href} className="shrink-0 text-[0.75rem] font-semibold text-[var(--accent)]">
            {more ? `${hrefLabel} (${count})` : hrefLabel}
          </Link>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-[0.8125rem] text-[var(--ink-muted)]">{empty}</p>
      ) : (
        <ul className="divide-y divide-[var(--line)]/60">
          {rows.map((row) => (
            <li key={row.key}>
              <Link href={row.href} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-[var(--panel-strong)]/50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.8125rem] font-semibold text-[var(--ink)]">{row.title}</span>
                  {row.sub ? <span className="block text-[0.75rem] text-[var(--ink-muted)] sm:truncate">{row.sub}</span> : null}
                </span>
                {row.right || row.rightSub ? (
                  <span className="shrink-0 text-right">
                    {row.right ? (
                      <span className={`block text-[0.8125rem] font-semibold tabular-nums ${row.tone ? TONE[row.tone] : "text-[var(--ink)]"}`}>{row.right}</span>
                    ) : null}
                    {row.rightSub ? <span className="block text-[0.75rem] text-[var(--ink-muted)]">{row.rightSub}</span> : null}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Tiles across the top of a role home; numbers in plain ink unless something is late. */
export function HomeTiles({
  tiles,
}: {
  tiles: { label: string; value: string | number; href: string; sub?: string; tone?: "crit" | "warn" | null }[];
}) {
  return (
    <div className={`grid grid-cols-2 gap-3 ${tiles.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
      {tiles.map((t) => (
        <Link key={t.label} href={t.href} className="dc-card block px-4 py-3.5 transition hover:border-[var(--accent)]/40">
          <p className="text-[0.75rem] text-[var(--ink-muted)]">{t.label}</p>
          <p className={`mt-1 text-[1.375rem] font-bold tabular-nums tracking-[-0.02em] ${t.tone ? TONE[t.tone] : "text-[var(--ink)]"}`}>{t.value}</p>
          {t.sub ? <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">{t.sub}</p> : null}
        </Link>
      ))}
    </div>
  );
}

const DAY_MS = 86_400_000;

/** "today", "1 day", "5 days" since a moment. */
export function daysSince(from: Date, now: Date = new Date()): { days: number; label: string } {
  const days = Math.max(0, Math.floor((now.getTime() - from.getTime()) / DAY_MS));
  return { days, label: days === 0 ? "today" : days === 1 ? "1 day" : `${days} days` };
}

export function deviceName(brand?: string | null, model?: string | null, fallback = "Device"): string {
  return shownDeviceName(brand, model) || fallback;
}

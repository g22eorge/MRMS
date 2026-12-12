import Link from "next/link";

export type PartTab = { href: string; label: string; count?: number; active: boolean };

/** The parts of one page, as Settings and Users show theirs. */
export function PartTabs({ label, tabs }: { label: string; tabs: PartTab[] }) {
  return (
    <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <nav aria-label={label} className="flex items-center gap-x-0.5 overflow-x-auto px-2 [scrollbar-width:none]">
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            scroll={false}
            aria-current={tab.active ? "page" : undefined}
            className={`relative inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-2.5 sm:px-3 text-[0.8125rem] font-medium transition-colors ${
              tab.active
                ? "text-[var(--ink)] after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-[var(--accent)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            }`}
          >
            {tab.label}
            {tab.count !== undefined ? <span className="tabular-nums text-[var(--ink-muted)]">{tab.count}</span> : null}
          </Link>
        ))}
      </nav>
    </div>
  );
}

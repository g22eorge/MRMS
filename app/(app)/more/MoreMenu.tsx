"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

export type MoreItem = {
  href: string;
  label: string;
  /** Group in "All pages" and the hint beside a search result. */
  section: string;
  /** One line under hub rows. */
  description?: string;
  /** Extra words search should match, e.g. "quote" for Quotations. */
  keywords?: string;
};

// Icons for the pages that get one (shortcuts and hubs). Paths from the
// 24x24 stroke set used across the app.
const ICONS: Record<string, string[]> = {
  "/clients": ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"],
  "/intake": ["M22 12h-6l-2 3h-4l-2-3H2", "M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"],
  "/pos": ["M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z", "M3 6h18", "M16 10a4 4 0 0 1-8 0"],
  "/documents/quotations": ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M10 13h4", "M8 17h8"],
  "/documents/invoices": ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M16 13H8", "M16 17H8"],
  "/documents/receipts": ["M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z", "M9 12h6", "M9 16h4"],
  "/finance/expenses": ["M21 12V7H5a2 2 0 0 1 0-4h14v4", "M3 5v14a2 2 0 0 0 2 2h16v-5", "M18 12a2 2 0 0 0 0 4h4v-4Z"],
  "/inventory": ["M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z", "M3.27 6.96 12 12.01l8.73-5.05", "M12 22.08V12"],
  "/sales": ["M22 12h-4l-3 9L9 3l-3 9H2"],
  "/technicians": ["M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"],
  "/service": ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h6v6h-6z"],
  "/warranty": ["M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z", "m9 12 2 2 4-4"],
  "/finance": ["M3 3v18h18", "m19 9-5 5-4-4-3 3"],
  "/documents": ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6"],
  "/payout-followups": ["M12 2v20", "M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"],
  "/reports": ["M18 20V10", "M12 20V4", "M6 20v-6"],
  "/ai-insights": ["M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z", "M19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8z"],
  "/settings": ["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"],
};
const FALLBACK_ICON = ["M9 18l6-6-6-6"];

function Icon({ href, className = "" }: { href: string; className?: string }) {
  const paths = ICONS[href] ?? FALLBACK_ICON;
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {paths.map((d, i) => <path key={i} d={d} />)}
    </svg>
  );
}

function Chevron() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--ink-muted)]/40" aria-hidden>
      <path d="M9 18l6-6-6-6" />
    </svg>
  );
}

const CARD = "mx-2 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)]";

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <p className="px-4 pb-1.5 pt-5 text-[0.75rem] font-bold uppercase tracking-[0.12em] text-[var(--ink-muted)]/70">{children}</p>;
}

/** Plain row: label, optional hint on the right. */
function Row({ item, hint }: { item: MoreItem; hint?: string }) {
  return (
    <Link href={item.href} className="flex items-center gap-3 px-4 py-3 active:bg-[var(--panel-strong)]">
      <span className="min-w-0 flex-1 truncate text-[0.875rem] font-medium text-[var(--ink)]">{item.label}</span>
      {hint ? <span className="shrink-0 text-[0.75rem] text-[var(--ink-muted)]">{hint}</span> : null}
      <Chevron />
    </Link>
  );
}

export function MoreMenu({
  account,
  items,
  shortcuts,
  hubs,
  version,
}: {
  account: { name: string; role: string; org: string | null };
  items: MoreItem[];
  shortcuts: string[];
  hubs: { title: string; hrefs: string[] }[];
  version: string;
}) {
  const [query, setQuery] = useState("");
  const byHref = useMemo(() => new Map(items.map((i) => [i.href, i])), [items]);
  const q = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!q) return [];
    const words = q.split(/\s+/);
    return items.filter((i) => {
      const hay = `${i.label} ${i.section} ${i.description ?? ""} ${i.keywords ?? ""}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [items, q]);

  const sections = useMemo(() => {
    const map = new Map<string, MoreItem[]>();
    for (const i of items) map.set(i.section, [...(map.get(i.section) ?? []), i]);
    return [...map.entries()];
  }, [items]);

  const initials = account.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

  return (
    <div className="pb-6">
      {/* ── Search ── */}
      <div className="px-2 pb-2 pt-1">
        <label className="flex items-center gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 focus-within:border-[var(--accent)]/60">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-[var(--ink-muted)]" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a page…"
            aria-label="Find a page"
            className="min-w-0 flex-1 appearance-none !rounded-none !border-0 !bg-transparent !p-0 !shadow-none !outline-none !ring-0 text-[0.9375rem] text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)]/70"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} className="shrink-0 text-[0.75rem] font-semibold text-[var(--ink-muted)]" aria-label="Clear search">
              Clear
            </button>
          ) : null}
        </label>
      </div>

      {q ? (
        // ── Search results ──
        <div className="mt-2">
          {results.length > 0 ? (
            <div className={`${CARD} divide-y divide-[var(--line)]/50`}>
              {results.map((i) => <Row key={i.href} item={i} hint={i.section} />)}
            </div>
          ) : (
            <p className="px-4 py-6 text-center text-[0.875rem] text-[var(--ink-muted)]">No page matches “{query.trim()}”.</p>
          )}
        </div>
      ) : (
        <>
          {/* ── Account ── */}
          <Link href="/settings/profile" className={`${CARD} mt-2 flex items-center gap-3 px-4 py-3.5 active:bg-[var(--panel-strong)]`}>
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[0.9375rem] font-bold text-black">{initials}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{account.name}</span>
              <span className="block truncate text-[0.75rem] text-[var(--ink-muted)]">
                {account.role}{account.org ? ` · ${account.org}` : ""}
              </span>
            </span>
            <Chevron />
          </Link>

          {/* ── Shortcuts ── */}
          {shortcuts.length > 0 ? (
            <>
              <SectionTitle>Shortcuts</SectionTitle>
              <div className="mx-2 grid grid-cols-4 gap-2">
                {shortcuts.map((href) => {
                  const item = byHref.get(href);
                  if (!item) return null;
                  return (
                    <Link key={href} href={href} className="flex flex-col items-center gap-1.5 rounded-xl py-2 active:bg-[var(--panel-strong)]">
                      <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--panel)] text-[var(--accent)]">
                        <Icon href={href} />
                      </span>
                      <span className="w-full truncate px-0.5 text-center text-[0.6875rem] font-medium text-[var(--ink-muted)]">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </>
          ) : null}

          {/* ── Hubs ── */}
          {hubs.map((hub) => (
            <div key={hub.title}>
              <SectionTitle>{hub.title}</SectionTitle>
              <div className={`${CARD} divide-y divide-[var(--line)]/50`}>
                {hub.hrefs.map((href) => {
                  const item = byHref.get(href);
                  if (!item) return null;
                  return (
                    <Link key={href} href={href} className="flex items-center gap-3 px-4 py-3 active:bg-[var(--panel-strong)]">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--panel-strong)] text-[var(--ink-muted)]">
                        <Icon href={href} className="h-[18px] w-[18px]" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.875rem] font-medium text-[var(--ink)]">{item.label}</span>
                        {item.description ? <span className="block truncate text-[0.75rem] text-[var(--ink-muted)]">{item.description}</span> : null}
                      </span>
                      <Chevron />
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}

          {/* ── Everything else, folded ── */}
          <SectionTitle>Everything</SectionTitle>
          <details className={`${CARD} group`}>
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 active:bg-[var(--panel-strong)] [&::-webkit-details-marker]:hidden">
              <span className="flex-1 text-[0.875rem] font-medium text-[var(--ink)]">All pages</span>
              <span className="text-[0.75rem] text-[var(--ink-muted)]">{items.length}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-[var(--ink-muted)]/60 transition group-open:rotate-90" aria-hidden>
                <path d="M9 18l6-6-6-6" />
              </svg>
            </summary>
            <div className="border-t border-[var(--line)]">
              {sections.map(([section, list]) => (
                <div key={section}>
                  <p className="bg-[var(--panel-strong)]/50 px-4 py-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.08em] text-[var(--ink-muted)]">{section}</p>
                  <div className="divide-y divide-[var(--line)]/50">
                    {list.map((i) => <Row key={i.href} item={i} />)}
                  </div>
                </div>
              ))}
            </div>
          </details>

          <p className="mt-6 px-4 text-center text-[0.75rem] text-[var(--ink-muted)]/40">Duuka ProMax v{version}</p>
        </>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ATTENTION_COOKIE, closedCookieValue, readClosed } from "@/lib/platform/attention-closed";
import { plural } from "@/lib/plural";

export type AttentionLine = {
  key: string;
  href: string;
  title: string;
  detail?: string;
  /** What the row is about, and the words of its link. */
  reason: string;
  rank: 0 | 1 | 2;
  minor?: boolean;
};

/** Rows shown before "Show all", so a long list never pushes the page away. */
const SHOWN = 5;
const RANK_MARK = ["bg-red-500", "bg-amber-500", "bg-sky-500"] as const;
const footButton = "min-h-11 px-4 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:bg-[var(--panel-strong)]";

function remember(value: string) {
  document.cookie = `${ATTENTION_COOKIE}=${value}; path=/platform; max-age=${value ? 60 * 60 * 24 * 365 : 0}; samesite=lax`;
}

function rememberedRows(): string[] {
  return readClosed(document.cookie.split("; ").find((part) => part.startsWith(`${ATTENTION_COOKIE}=`))?.slice(ATTENTION_COOKIE.length + 1));
}

/** What needs the operator. Each row can be closed, and comes back when what it is about changes. */
export function AttentionList({ lines, closed: initiallyClosed }: { lines: AttentionLine[]; closed: string[] }) {
  const [closed, setClosed] = useState(initiallyClosed);
  const [showAll, setShowAll] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // Going Back shows the page as it was first sent, from before rows were
  // closed; the cookie is what is true now.
  useEffect(() => {
    const now = rememberedRows();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the cookie is only readable here
    setClosed((was) => (was.join() === now.join() ? was : now));
  }, []);

  const save = (next: string[]) => {
    remember(closedCookieValue(next, lines.map((line) => line.key)));
    setClosed(next);
    // The button just pressed is gone; keep the keyboard's place in the list.
    heading.current?.focus();
  };

  const open = lines.filter((line) => !closed.includes(line.key));
  const urgent = open.filter((line) => !line.minor);
  const minor = open.filter((line) => line.minor);
  const closedCount = lines.length - open.length;
  const shown = showAll ? urgent : urgent.slice(0, SHOWN);

  const row = (line: AttentionLine) => (
    <li key={line.key} className="flex items-stretch">
      <Link href={line.href} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 pr-2 transition hover:bg-[var(--panel-strong)]">
        <span className={`h-8 w-[3px] shrink-0 rounded-full ${RANK_MARK[line.rank]}`} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className={`block text-[0.8125rem] font-semibold text-[var(--ink)] ${line.detail ? "truncate" : ""}`}>{line.title}</span>
          {line.detail ? <span className="block text-[0.75rem] text-[var(--ink-muted)] sm:truncate">{line.detail}</span> : null}
        </span>
        <span className="shrink-0 text-[0.75rem] font-semibold text-[var(--ink)]">{line.reason}</span>
        <span className="shrink-0 text-[var(--ink-muted)]" aria-hidden>→</span>
      </Link>
      <button
        type="button"
        onClick={() => save([...rememberedRows(), line.key])}
        aria-label={`Close: ${line.title}, ${line.reason}`}
        title="Close"
        className="flex w-11 shrink-0 items-center justify-center text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
      >
        <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round">
          <path d="M18 6 6 18" /><path d="m6 6 12 12" />
        </svg>
      </button>
    </li>
  );

  return (
    <section className="rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <div className="flex items-baseline justify-between border-b border-[var(--line)] px-4 py-2.5">
        <h2 ref={heading} tabIndex={-1} className="text-[0.8125rem] font-semibold text-[var(--ink)] outline-none">Needs attention</h2>
        <p role="status" className={`text-[0.75rem] font-semibold ${urgent.length > 0 ? "text-amber-600 dark:text-amber-400" : closedCount > 0 ? "text-[var(--ink-muted)]" : "text-emerald-600 dark:text-emerald-400"}`}>
          {urgent.length > 0 ? `${urgent.length} to look at` : closedCount > 0 ? "Nothing new" : "All clear"}
        </p>
      </div>
      {urgent.length > 0 ? (
        <ul className="divide-y divide-[var(--line)]">{shown.map(row)}</ul>
      ) : closedCount === 0 ? (
        <p className="px-4 py-4 text-[0.8125rem] text-[var(--ink-muted)]">No payment is overdue, and no trial is ending or lapsed.</p>
      ) : null}
      {minor.length > 0 ? (
        <details className="group border-t border-[var(--line)] first:border-t-0">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-2.5 text-[0.8125rem] text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] [&::-webkit-details-marker]:hidden">
            <span className="h-5 w-[3px] shrink-0 rounded-full bg-sky-500" aria-hidden />
            <span className="min-w-0 flex-1">{plural(minor.length, "business uses", "businesses use")} modules above what the plan covers</span>
            <span className="shrink-0 text-[0.75rem] font-semibold text-[var(--ink)] group-open:hidden">Show</span>
            <span className="hidden shrink-0 text-[0.75rem] font-semibold text-[var(--ink)] group-open:inline">Hide</span>
          </summary>
          <ul className="divide-y divide-[var(--line)] border-t border-[var(--line)]">{minor.map(row)}</ul>
        </details>
      ) : null}
      {urgent.length > 1 || closedCount > 0 ? (
        <div className="flex flex-wrap justify-end border-t border-[var(--line)]">
          {urgent.length > SHOWN ? (
            <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)} className={`${footButton} mr-auto`}>
              {showAll ? "Show fewer" : `Show all ${urgent.length}`}
            </button>
          ) : null}
          {closedCount > 0 ? <button type="button" onClick={() => save([])} className={footButton}>Bring back {closedCount} closed</button> : null}
          {urgent.length > 1 ? <button type="button" onClick={() => save([...rememberedRows(), ...urgent.map((line) => line.key)])} className={footButton}>Close all {urgent.length}</button> : null}
        </div>
      ) : null}
    </section>
  );
}

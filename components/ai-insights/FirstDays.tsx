import Link from "next/link";

import type { FirstRecord } from "@/lib/ai/starter-questions";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

/**
 * Ask Duukar before there is anything to ask about: what an answer looks like,
 * and what to record to get each one. The example says it is an example, in
 * the heading and beside the answer, so no one takes its figures for theirs.
 */
export function FirstDays({ records }: { records: FirstRecord[] }) {
  return (
    <>
      {records.length > 0 ? (
      <section className={cardClass}>
        <h2 className={cardHead}>What you can ask once you start recording</h2>
        <ul className="divide-y divide-[var(--line)]">
          {records.map((r) => (
            <li key={r.question} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
              <div className="min-w-0">
                <p className="text-[0.8125rem] font-medium text-[var(--ink)]">{r.question}</p>
                <p className="text-[0.75rem] text-[var(--ink-muted)]">{r.record} to get this answer.</p>
              </div>
              <Link href={r.href} className="btn-premium-secondary shrink-0 rounded-lg px-3 py-1.5 text-[0.8125rem] font-semibold">
                {r.linkLabel}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      ) : null}

      <section className={cardClass}>
        <h2 className={cardHead}>Example, not your figures</h2>
        <div className="space-y-3 px-4 py-3">
          <p className="ml-auto w-fit max-w-[88%] rounded-lg bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] font-medium leading-6 text-[var(--ink)]">
            What should I focus on today?
          </p>
          <div className="space-y-1 text-[0.8125rem] leading-6 text-[var(--ink)]">
            <p>Start with the money. Three invoices are overdue, UGX 640,000 in all. Call the oldest one first.</p>
            <p>Then order phone screens. You have 2 left and your reorder level is 5.</p>
          </div>
        </div>
      </section>
    </>
  );
}

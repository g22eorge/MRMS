import Link from "next/link";

import { linkRef } from "@/lib/routing/short-ref";
import type { TodayCardResult } from "@/lib/trades/today";
import type { QuickAction } from "@/lib/trades/workspace";

/**
 * The trade's own Today cards and quick actions, at the top of its dashboard
 * (trade workspaces). Each card counts the business's jobs and names up to
 * three; each action opens a page Duukar already has.
 */
export function TradeTodayCards({ cards, actions }: { cards: TodayCardResult[]; actions: readonly QuickAction[] }) {
  if (cards.length === 0 && actions.length === 0) return null;
  return (
    <section className="space-y-3">
      {actions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {actions.map((a) => (
            <Link
              key={a.href + a.label}
              href={a.href}
              className="inline-flex items-center rounded-[10px] border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] hover:border-[var(--accent)]/50"
            >
              {a.label}
            </Link>
          ))}
        </div>
      ) : null}
      {cards.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {cards.map((card) => (
            <div key={card.title} className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3">
              <p className="text-[0.75rem] font-semibold text-[var(--ink-muted)]">{card.title}</p>
              <p className={`mt-1 text-[1.5rem] font-bold leading-none tabular-nums ${card.count > 0 ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>{card.count}</p>
              {card.jobs.length > 0 ? (
                <p className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-[0.75rem]">
                  {card.jobs.map((j) => (
                    <Link key={j.id} href={`/jobs/${linkRef(j.jobNumber, j.id)}`} className="font-semibold text-[var(--accent)] hover:underline">
                      {j.jobNumber}
                    </Link>
                  ))}
                  {card.count > card.jobs.length ? <span className="text-[var(--ink-muted)]">and {card.count - card.jobs.length} more</span> : null}
                </p>
              ) : (
                <p className="mt-2 text-[0.75rem] text-[var(--ink-muted)]">None right now</p>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

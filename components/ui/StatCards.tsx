import Link from "next/link";
import type { ReactNode } from "react";

import { statValueSize } from "@/lib/ui/stat-value-size";

/**
 * StatCards — the app-wide flat KPI band (the jobs list "attention strip"
 * design, generalized).
 *
 * Flat by design: borderless `dc-card` surface, a 3px tone rail on the left,
 * small label, one big tabular figure, optional sub-line. Do NOT hand-roll
 * bordered `panel-shadow` KPI tiles — use this so every list page reads the
 * same. Cards render from `lg` up; pair them with the compact mobile number
 * strip each list page already has.
 */

export type StatCardTone = "neutral" | "crit" | "warn" | "good" | "accent";

export type StatCard = {
  /** Optional — falls back to `label`. */
  key?: string;
  label: string;
  value: ReactNode;
  sub?: string;
  /** Colours the rail and the figure. Defaults to neutral. */
  tone?: StatCardTone;
  /** Makes the card a filter link. */
  href?: string;
  /** Dim the figure and rail — for "nothing to do here" states (count 0). */
  muted?: boolean;
  /** This card's filter is the active one. */
  active?: boolean;
  /** Legacy `StatTile` compatibility — same as `tone: "accent"`. */
  accent?: boolean;
  /** Legacy `StatTile` compatibility — explicit value colour. */
  valueClass?: string;
};

/**
 * Tones carry a rail, a value colour, and — for the two states that demand
 * action — a word.
 *
 * A rail and a coloured number say "this one is different" only to someone who
 * can see the hue and is reading rather than scanning. The word says which
 * direction different is.
 *
 * Deliberately only crit and warn. On a five-card band where three are healthy,
 * three "Healthy" chips is chatter that trains people to skip the row — and a
 * good state does not ask anything of the reader, so its colour is reassurance
 * rather than a signal. The two that mean "do something" get named.
 */
// The number is ink except where its colour is the message (red: act today;
// green: good). Amber and gold numbers read olive on a light page, so those
// tiles carry their tone in the rail and the word instead.
const TONE: Record<StatCardTone, { rail: string; value: string; word?: string; wordClass?: string }> = {
  neutral: { rail: "bg-[var(--dc-line)]", value: "text-[var(--dc-ink)]" },
  crit:    { rail: "bg-[var(--dc-crit)]", value: "text-[var(--dc-crit)]", word: "Act today", wordClass: "text-red-700 dark:text-red-400" },
  warn:    { rail: "bg-[var(--dc-warn)]", value: "text-[var(--dc-ink)]", word: "Needs attention", wordClass: "text-amber-700 dark:text-amber-400" },
  good:    { rail: "bg-[var(--dc-good)]", value: "text-[var(--dc-good)]" },
  accent:  { rail: "bg-[var(--dc-accent)]", value: "text-[var(--dc-ink)]" },
};

const COLS: Record<number, string> = {
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
  5: "lg:grid-cols-5",
};

/**
 * The same figures on a phone, as one compact row: a small label over the
 * number, two to a line, no sub-line. Opt in with `phone="compact"`; a list
 * page without it shows its list first on a phone and no figures.
 */
function CompactRow({ cards }: { cards: StatCard[] }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--line)] lg:hidden">
      {cards.map((card) => {
        const tone = TONE[card.tone ?? (card.accent ? "accent" : "neutral")];
        const value = card.muted ? "text-[var(--dc-ink-3)]" : (card.valueClass ?? tone.value);
        const body = (
          <>
            <span className={`block truncate text-[0.6875rem] font-semibold ${card.active ? "text-[var(--dc-accent-2)]" : "text-[var(--dc-ink-3)]"}`}>{card.label}</span>
            <span className={`block truncate text-[0.9375rem] font-bold leading-tight tabular-nums ${value}`}>{card.value}</span>
          </>
        );
        const className = "min-w-0 bg-[var(--panel)] px-3 py-2";
        return card.href
          ? <Link key={card.key ?? card.label} href={card.href} className={className}>{body}</Link>
          : <div key={card.key ?? card.label} className={className}>{body}</div>;
      })}
    </div>
  );
}

export function StatCards({ cards, columns, phone = "hidden" }: { cards: StatCard[]; columns?: 2 | 3 | 4 | 5; phone?: "hidden" | "compact" }) {
  if (cards.length === 0) return null;
  const columnCount = columns ?? Math.min(cards.length, 5);
  const cols = COLS[columnCount] ?? "lg:grid-cols-4";
  // One size for the whole row, set by its longest figure. Sized one by one,
  // a row read as five different weights and the figures sat on five lines.
  const longest = cards.reduce((a, c) => {
    const text = typeof c.value === "string" || typeof c.value === "number" ? String(c.value) : "";
    return text.length > a.length ? text : a;
  }, "");
  const valueSize = statValueSize(longest, columnCount);

  return (
    <>
    {phone === "compact" ? <CompactRow cards={cards} /> : null}
    <div className={`hidden gap-3 lg:grid ${cols}`}>
      {cards.map((card) => {
        const key = card.key ?? card.label;
        const tone = TONE[card.tone ?? (card.accent ? "accent" : "neutral")];
        const rail = card.active
          ? TONE.accent.rail
          : card.muted
            ? "bg-[var(--dc-line)]"
            : tone.rail;
        const value = card.muted ? "text-[var(--dc-ink-3)]" : (card.valueClass ?? tone.value);
        const body = (
          <>
            <span className={`absolute inset-y-0 left-0 w-[3px] ${rail}`} aria-hidden="true" />
            <p className={`text-[0.6875rem] font-semibold ${card.active ? "text-[var(--dc-accent-2)]" : "text-[var(--dc-ink-3)]"}`}>
              {card.label}
            </p>
            <p className={`mt-1 whitespace-nowrap ${valueSize} font-bold leading-tight tracking-[-0.02em] tabular-nums ${value}`}>
              {card.value}
            </p>
            {/* Muted means "nothing to do here", so the word is suppressed with
                the colour — a dimmed card that still says "Act today" is a
                contradiction the reader has to resolve. */}
            {tone.word && !card.muted ? (
              <span className={`mt-1.5 flex items-center gap-1.5 text-[0.6875rem] font-semibold ${tone.wordClass ?? value}`}>
                <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${rail}`} />
                {tone.word}
              </span>
            ) : null}
            {card.sub ? <p className="mt-1 text-[0.75rem] leading-snug text-[var(--dc-ink-3)]">{card.sub}</p> : null}
          </>
        );

        if (!card.href) {
          return (
            <div key={key} className="dc-card relative overflow-hidden px-4 py-3.5">
              {body}
            </div>
          );
        }

        return (
          <Link
            key={key}
            href={card.href}
            className="dc-card relative overflow-hidden px-4 py-3.5 transition hover:shadow-[var(--dc-shadow-hover)]"
          >
            {body}
          </Link>
        );
      })}
    </div>
    </>
  );
}

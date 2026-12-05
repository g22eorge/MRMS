import Link from "next/link";
import type { ReactNode } from "react";

/**
 * The shared vocabulary for pages that report the state of the business.
 *
 * Built on the AI Insights page and extracted so the rest of the system can
 * speak the same way. Four rules, each of which was a defect before it was a
 * rule:
 *
 *   1. State is never colour alone. A hue is invisible to roughly one man in
 *      twelve, and to anyone scanning rather than reading — which is everyone
 *      opening a page to find out what needs attention. Every level ships with
 *      a stripe, a dot AND a word.
 *   2. The value stays in ink. A coloured number reads as decoration and stops
 *      being a signal the moment several numbers have it; the state belongs
 *      beside the figure, not inside it.
 *   3. A figure that has somewhere to act on it is a link. Reporting "9
 *      invoices overdue" and making the reader find the invoice list is wasting
 *      the insight. A row without a real destination stays plain text — a link
 *      landing on an unfiltered page is a small betrayal each time.
 *   4. Worst first. If the list is sorted by anything else, the reader does the
 *      sorting.
 *
 * These colours are the reserved status palette. They mean state, and are never
 * reused to tell one series apart from another.
 */
export type Severity = "critical" | "serious" | "warning" | "good" | "neutral";

export const SEVERITY: Record<Severity, { label: string; dot: string; stripe: string; chip: string }> = {
  critical: { label: "Act today", dot: "bg-red-500",     stripe: "bg-red-500",     chip: "text-red-600 dark:text-red-400" },
  serious:  { label: "This week", dot: "bg-amber-500",   stripe: "bg-amber-500",   chip: "text-amber-700 dark:text-amber-400" },
  // Grey, not blue: blue is not one of the app's state colours, and "watch"
  // is the lowest level that still gets a word.
  warning:  { label: "Watch",     dot: "bg-slate-400",   stripe: "bg-slate-400",   chip: "text-slate-600 dark:text-slate-300" },
  good:     { label: "Healthy",   dot: "bg-emerald-500", stripe: "bg-emerald-500", chip: "text-emerald-700 dark:text-emerald-400" },
  neutral:  { label: "",          dot: "bg-[var(--ink-muted)]/40", stripe: "bg-[var(--line)]", chip: "text-[var(--ink-muted)]" },
};

export const SEVERITY_ORDER: Severity[] = ["critical", "serious", "warning", "good", "neutral"];

/**
 * A rate graded against two thresholds.
 *
 * Ten places in Reports had written this out as a nested ternary picking a
 * hex — margin, conversion, target attainment, completion rate — each with its
 * own thresholds and each rendering the same sentence in three different
 * colours. The grading is fine; expressing it as a colour is what made it
 * unreadable to anyone who does not see the hue.
 *
 * Returns a Severity so the caller renders through ToneNote and gets the word
 * for free. Note the deliberate absence of "warning": a rate is good, middling
 * or poor, and inventing a fourth band per call site is how ten variants
 * happened in the first place.
 */
export function rateTone(pct: number, good: number, fair: number): Severity {
  if (pct >= good) return "good";
  if (pct >= fair) return "serious";
  return "critical";
}

/**
 * The state, said in words, next to a dot.
 *
 * The caller supplies the word because the right one depends on the sentence:
 * SEVERITY.label is a task ("Act today"), which fits a queue of work but
 * overclaims badly on a measurement — a 38% gross margin is thin, not an
 * emergency. Passing the word in keeps the colour and the language agreeing.
 */
export function ToneNote({ tone, children }: { tone: Severity; children: ReactNode }) {
  const s = SEVERITY[tone];
  return (
    <span className={`flex items-start gap-1.5 text-[0.75rem] font-semibold leading-[1.125rem] ${s.chip}`}>
      {/* On the first line of text, so a note that wraps on a phone keeps its dot at the start. */}
      <span aria-hidden className={`mt-[0.375rem] h-1.5 w-1.5 shrink-0 rounded-full ${s.dot}`} />
      <span className="min-w-0">{children}</span>
    </span>
  );
}

/** A headline figure, its state, and where to act on it. */
export function KpiCard({
  title, value, caption, tone = "neutral", href,
}: { title: string; value: string; caption?: string; tone?: Severity; href?: string }) {
  const s = SEVERITY[tone];
  const Wrapper = (href ? Link : "section") as React.ElementType;
  return (
    <Wrapper
      {...(href ? { href } : {})}
      className={`dc-card relative block overflow-hidden px-3 py-2.5 pl-4 ${href ? "transition-colors hover:border-[var(--accent)]/40" : ""}`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-[3px] ${s.stripe}`} />
      {/* Stacked, not title-and-chip on one row: narrow tiles truncated the
          label to "This w..", and a status label that cannot be read is worse
          than none — it still takes the space and the attention. */}
      <p className="truncate text-[0.75rem] font-medium text-[var(--ink-muted)]">{title}</p>
      <p className="mt-1 text-xl font-bold tracking-tight tabular-nums text-[var(--ink)]">{value}</p>
      {s.label ? <span className="mt-1 block"><ToneNote tone={tone}>{s.label}</ToneNote></span> : null}
      {caption ? <p className="mt-1 text-xs leading-5 text-[var(--ink-muted)]">{caption}</p> : null}
    </Wrapper>
  );
}

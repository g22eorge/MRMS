import type { ReactNode } from "react";

import { StatCards, type StatCard } from "./StatCards";

/**
 * App-wide page header — the single way to render a list/detail page's
 * eyebrow + title + actions, plus an optional KPI band.
 *
 * `kpis` render as the flat `StatCards` band beneath the header card (the same
 * treatment as the jobs list), so every page's summary numbers read the same.
 * Do not hand-roll bordered KPI tiles.
 */

export type PageHeaderProps = {
  /** Omit where the layout header already names the page — it renders one
   *  <h1> per view, and two identical ones is the duplication this removes. */
  title?: string;
  eyebrow?: string;
  description?: string;
  /** Right-aligned action buttons/links. */
  actions?: ReactNode;
  /** Optional KPI cards rendered as a flat band below the header. */
  kpis?: StatCard[];
};

export function PageHeader({ title, eyebrow, description, actions, kpis }: PageHeaderProps) {
  // Only buttons to show (the layout header already names the page): on a
  // phone they sit on the page rather than in an empty card around them.
  const bare = !title && !eyebrow && !description;
  return (
    <>
      {/* No overflow-hidden here: header actions are interactive controls whose
          open state can extend beyond the card's box. The old <details>
          popovers (Record Expense, tax rates, recurring templates) were
          anchored top-full below the card, and clipping the card rendered them
          invisible — the popup was in the DOM, focusable and unusable, so the
          buttons read as dead. Nothing in a header is full-bleed, so nothing
          here needs clipping. */}
      <div className={`dc-card ${bare ? "max-lg:!border-0 max-lg:!bg-transparent max-lg:!shadow-none" : ""}`}>
        <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 ${bare ? "max-lg:!p-0" : ""}`}>
          <div className="min-w-0">
            {eyebrow ? (
              <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">{eyebrow}</p>
            ) : null}
            {title ? <h1 className="truncate text-[0.9375rem] font-bold leading-tight text-[var(--ink)]">{title}</h1> : null}
            {description ? <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">{description}</p> : null}
          </div>
          {/* items-start, not items-center: an action that is two lines tall — the
              month picker carries a "reporting window" line under its select —
              was being centred against single-line siblings, which dropped its
              second line level with the neighbouring button and made it read as
              floating text belonging to nothing. Top-aligned, the controls line
              up and the helper sits under its own control. */}
          {/* Both rows wrap: four buttons beside a title do not fit a phone, and
              unwrapped they ran off the right edge and squeezed the title out. */}
          {actions ? <div className="flex min-w-0 flex-wrap items-start gap-2">{actions}</div> : null}
        </div>
      </div>
      {kpis && kpis.length > 0 ? <StatCards cards={kpis} /> : null}
    </>
  );
}

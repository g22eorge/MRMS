"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

/**
 * The quiet buttons in a campaign's top bar ("Send a test", "Edit") each open
 * one card in the page below. Only one is open at a time; the forms inside are
 * the same server-action forms as before.
 */
const PanelContext = createContext<{ open: string | null; setOpen: (panel: string | null) => void } | null>(null);

function usePanels() {
  const ctx = useContext(PanelContext);
  if (!ctx) throw new Error("Campaign panels must be used inside <RecordPanels>");
  return ctx;
}

export function RecordPanels({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null);
  return <PanelContext.Provider value={{ open, setOpen }}>{children}</PanelContext.Provider>;
}

export function PanelButton({ panel, children, className }: { panel: string; children: ReactNode; className?: string }) {
  const { open, setOpen } = usePanels();
  return (
    <button type="button" aria-expanded={open === panel} onClick={() => setOpen(open === panel ? null : panel)} className={className}>
      {children}
    </button>
  );
}

/** A card shown only while its button is switched on. */
export function Panel({ panel, title, children }: { panel: string; title: string; children: ReactNode }) {
  const { open, setOpen } = usePanels();
  if (open !== panel) return null;
  return (
    <section className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
        <h2 className="text-[0.8125rem] font-semibold text-[var(--ink)]">{title}</h2>
        <button type="button" onClick={() => setOpen(null)} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">
          Close
        </button>
      </div>
      {children}
    </section>
  );
}

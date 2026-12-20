"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { useBulkSelection } from "@/app/(app)/documents/quotations/BulkSelectionProvider";
import { buttonClasses } from "@/components/ui/Button";
import { spreadLeadFollowUpsAction } from "./actions";

const field = "rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none";

/** Quiet until wanted, like the quotation list's: on hover or focus, and on every row once one is ticked. */
export function LeadRowCheckbox({ leadId, name }: { leadId: string; name: string }) {
  const { isSelected, toggle, selected } = useBulkSelection();
  const checked = isSelected(leadId);
  const visible = checked || selected.size > 0;
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={() => toggle(leadId)}
      aria-label={`Select ${name}`}
      className={`h-3.5 w-3.5 cursor-pointer rounded border-[var(--line)] accent-[var(--accent)] transition-opacity focus-visible:opacity-100 ${
        visible ? "opacity-100" : "opacity-0 group-hover/row:opacity-100"
      }`}
    />
  );
}

const dayLabel = (key: string) =>
  new Date(`${key}T09:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Kampala" });

/** The ticked leads get follow-up dates a few a working day, and optionally one person to look after them. */
export function LeadBulkBar({
  today,
  defaultStart,
  people,
}: {
  today: string;
  defaultStart: string;
  people: Array<{ id: string; name: string }>;
}) {
  const { selected, clear, toggleAllOnPage, allSelectedOnPage, pageIds } = useBulkSelection();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [start, setStart] = useState(defaultStart);
  const [perDay, setPerDay] = useState(4);
  const [assignedToId, setAssignedToId] = useState("");
  const count = selected.size;

  if (count === 0) return null;

  // In the order the list shows them, so the top of the list is called first.
  const ids = [...pageIds.filter((id) => selected.has(id)), ...[...selected].filter((id) => !pageIds.includes(id))];
  const days = Math.ceil(count / Math.max(1, perDay));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const result = await spreadLeadFollowUpsAction({ ids, start, perDay, assignedToId: assignedToId || undefined });
      if ("error" in result) {
        toast.error(result.error);
        return;
      }
      const range = result.firstDay && result.lastDay
        ? result.firstDay === result.lastDay ? ` for ${dayLabel(result.firstDay)}` : `, ${dayLabel(result.firstDay)} to ${dayLabel(result.lastDay)}`
        : "";
      const left = result.skipped > 0 ? ` ${result.skipped} won or lost left alone.` : "";
      toast.success(`Follow-ups set for ${result.done} lead${result.done === 1 ? "" : "s"}${range}.${left}`);
      clear();
      setOpen(false);
      router.refresh();
    } catch {
      toast.error("Could not set the dates. The request did not complete.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold text-amber-700">{count} selected</span>
        {pageIds.length > 0 && (
          <button type="button" onClick={toggleAllOnPage} className="text-xs text-amber-800 underline hover:no-underline">
            {allSelectedOnPage ? "Deselect page" : "Select all on page"}
          </button>
        )}
        <div className="ml-auto flex gap-2">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="rounded-lg border border-slate-500/40 bg-slate-500/10 px-2 py-1 text-sm font-semibold text-slate-700 hover:bg-slate-500/20"
          >
            Spread follow ups
          </button>
        </div>
      </div>
      {open ? (
        <form onSubmit={submit} className="mt-2 flex flex-wrap items-end gap-3 border-t border-amber-400/30 pt-2">
          <label className="block">
            <span className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Start on</span>
            <input type="date" required value={start} min={today} onChange={(e) => setStart(e.target.value)} className={field} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Leads a day</span>
            <input
              type="number"
              required
              min={1}
              max={50}
              value={perDay}
              onChange={(e) => setPerDay(Number(e.target.value))}
              className={`${field} w-20 tabular-nums`}
            />
          </label>
          {people.length > 0 ? (
            <label className="block">
              <span className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Give to</span>
              <select value={assignedToId} onChange={(e) => setAssignedToId(e.target.value)} className={field}>
                <option value="">Keep as they are</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          ) : null}
          <button type="submit" disabled={busy} className={buttonClasses("primary", "sm")}>
            {busy ? "Setting" : `Set ${count} date${count === 1 ? "" : "s"}`}
          </button>
          <p className="basis-full text-[0.75rem] text-[var(--ink-muted)]">
            About {days} working day{days === 1 ? "" : "s"}, Sundays and holidays skipped.
          </p>
        </form>
      ) : null}
    </div>
  );
}

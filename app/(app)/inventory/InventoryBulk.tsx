"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { useBulkSelection } from "@/app/(app)/documents/quotations/BulkSelectionProvider";
import { useConfirm } from "@/components/shared/useConfirm";

import type { BulkPartResult } from "./actions";

/** One item's tick box. Quiet until hovered, or once anything is ticked. */
export function RowTick({ id, name }: { id: string; name: string }) {
  const { isSelected, toggle, selected } = useBulkSelection();
  const checked = isSelected(id);
  const visible = checked || selected.size > 0;
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={() => toggle(id)}
      aria-label={`Tick ${name}`}
      className={`h-3.5 w-3.5 cursor-pointer rounded border-[var(--line)] accent-[var(--accent)] transition-opacity focus-visible:opacity-100 ${
        visible ? "opacity-100" : "opacity-0 group-hover/row:opacity-100"
      }`}
    />
  );
}

type Props = {
  /** Which list is showing: switched-on items can be switched off; switched-off ones back on, or deleted. */
  showing: "on" | "off";
  /** On the lists meant for tidying up, offer to tick the whole page before anything is ticked. */
  offerWholePage: boolean;
  setActive: (formData: FormData) => Promise<BulkPartResult>;
  deleteParts: (formData: FormData) => Promise<BulkPartResult>;
};

const plural = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

// What an administrator does to many items at once.
export function InventoryBulkBar({ showing, offerWholePage, setActive, deleteParts }: Props) {
  const { selected, clear, toggleAllOnPage, allSelectedOnPage, pageIds } = useBulkSelection();
  const [busy, setBusy] = useState(false);
  const [ask, confirmDialog] = useConfirm();
  const router = useRouter();
  const count = selected.size;

  if (count === 0) {
    if (!offerWholePage || pageIds.length === 0) return null;
    return (
      <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2 text-[0.8125rem]">
        <span className="text-[var(--ink-muted)]">
          {showing === "on" ? "Tick the items you no longer stock, or" : "Tick items to switch back on or delete, or"}
        </span>
        <button type="button" onClick={toggleAllOnPage} className="font-semibold text-[var(--accent)] hover:underline">
          tick all {pageIds.length} on this page
        </button>
      </div>
    );
  }

  async function run(action: (formData: FormData) => Promise<BulkPartResult>, extra: Record<string, string>, done: (n: number) => string) {
    if (busy) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("ids", JSON.stringify([...selected]));
      for (const [k, v] of Object.entries(extra)) form.set(k, v);
      const result = await action(form);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (result.skipped.length) {
        const first = result.skipped.slice(0, 3).map((s) => `${s.name}: ${s.reason}`).join("; ");
        const more = result.skipped.length > 3 ? `, and ${result.skipped.length - 3} more` : "";
        toast.warning(`${done(result.done)} ${plural(result.skipped.length)} left as they were (${first}${more}).`, { duration: 12_000 });
      } else {
        toast.success(done(result.done));
      }
      clear();
      router.refresh();
    } catch {
      toast.error("That did not go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const switchOff = async () => {
    const yes = await ask({
      title: `Switch off ${plural(count)}?`,
      description: "They stop showing when you pick items for a sale, job or order. Their history stays, and you can switch them back on from the Switched off list.",
      confirmLabel: "Switch off",
    });
    if (yes) await run(setActive, { next: "0" }, (n) => `${plural(n)} switched off.`);
  };

  const switchOn = async () => {
    const yes = await ask({ title: `Switch ${plural(count)} back on?`, description: "They show again when you pick items.", confirmLabel: "Switch back on" });
    if (yes) await run(setActive, { next: "1" }, (n) => `${plural(n)} switched back on.`);
  };

  const remove = async () => {
    const yes = await ask({
      title: `Delete ${plural(count)} for good?`,
      description: "Only items never used on a sale, job, quotation, order, count or stock movement, and holding no stock, are deleted. This cannot be undone. Any other ticked item is left switched off, with the reason shown.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (yes) await run(deleteParts, {}, (n) => `${plural(n)} deleted.`);
  };

  const button = "rounded-lg border px-2.5 py-1 text-[0.8125rem] font-semibold transition disabled:opacity-60";
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent)]/10 px-3 py-2">
      <span className="text-[0.8125rem] font-bold text-[var(--ink)]">{count} ticked</span>
      {pageIds.length > 0 ? (
        <button type="button" onClick={toggleAllOnPage} className="text-[0.75rem] text-[var(--ink-muted)] underline hover:no-underline">
          {allSelectedOnPage ? "Untick this page" : "Tick all on this page"}
        </button>
      ) : null}
      <button type="button" onClick={clear} className="text-[0.75rem] text-[var(--ink-muted)] underline hover:no-underline">Clear</button>
      <div className="ml-auto flex flex-wrap gap-2">
        {showing === "on" ? (
          <button type="button" disabled={busy} onClick={switchOff} className={`${button} border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--panel-strong)]`}>
            Switch off
          </button>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={switchOn} className={`${button} border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--panel-strong)]`}>
              Switch back on
            </button>
            <button type="button" disabled={busy} onClick={remove} className={`${button} border-red-500/40 bg-red-500/10 text-red-600 hover:bg-red-500/20 dark:text-red-400`}>
              Delete
            </button>
          </>
        )}
      </div>
      {confirmDialog}
    </div>
  );
}

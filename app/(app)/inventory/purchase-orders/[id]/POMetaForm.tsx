"use client";

import { useState, useTransition } from "react";
import { updatePurchaseOrderAction } from "../actions";
import { eatDateKey } from "@/lib/date-eat";

type POData = {
  id: string;
  reference: string | null;
  orderedAt: Date | null;
  expectedAt: Date | null;
  notes: string | null;
  status: string;
};

function toDateInput(d: Date | null) {
  if (!d) return "";
  return eatDateKey(new Date(d));
}

export function POMetaForm({ po }: { po: POData }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const fd = new FormData(e.currentTarget);
    fd.set("id", po.id);
    startTransition(async () => {
      const result = await updatePurchaseOrderAction(fd);
      if (result.error) { setError(result.error); return; }
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    });
  }

  const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const fieldClass =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";

  // Sits inside the "More" card on the order page, so it draws no frame of its own.
  return (
    <form onSubmit={handleSubmit}>
      <input type="hidden" name="status" value={po.status} />
      <div className="grid gap-3 p-4 sm:grid-cols-3">
        <div>
          <label htmlFor="f-reference" className={labelClass}>Order number</label>
          <input id="f-reference" name="reference" type="text" defaultValue={po.reference ?? ""} className={fieldClass} />
        </div>
        <div>
          <label htmlFor="f-orderedAt" className={labelClass}>Ordered on</label>
          <input id="f-orderedAt" name="orderedAt" type="date" defaultValue={toDateInput(po.orderedAt)} className={fieldClass} />
        </div>
        <div>
          <label htmlFor="f-expectedAt" className={labelClass}>Expected on</label>
          <input id="f-expectedAt" name="expectedAt" type="date" defaultValue={toDateInput(po.expectedAt)} className={fieldClass} />
        </div>
        <div className="sm:col-span-3">
          <label htmlFor="f-notes" className={labelClass}>Notes</label>
          <textarea id="f-notes" name="notes" rows={2} defaultValue={po.notes ?? ""} className={`${fieldClass} resize-none`} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-[var(--line)] px-4 py-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)] disabled:opacity-50"
        >
          {pending ? "Saving..." : "Save changes"}
        </button>
        {error && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{error}</p>}
        {saved && <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Saved.</p>}
      </div>
    </form>
  );
}

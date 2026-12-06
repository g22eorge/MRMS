"use client";

import { useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { SubmitButton } from "@/components/ui/SubmitButton";

const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
const label = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const star = <span className="text-red-600 dark:text-red-400">*</span>;

/** The list's main button, and the new-schedule form it opens. */
export function NewRecurringExpenseModal({
  action,
  currency,
  frequencies,
  categories,
  suppliers,
  error,
  triggerClassName,
}: {
  action: (formData: FormData) => void | Promise<void>;
  currency: string;
  frequencies: { value: string; label: string }[];
  categories: { value: string; label: string }[];
  suppliers: { id: string; name: string }[];
  /** What the save was refused for; the action sends it back in the address. */
  error?: string;
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);
  // A message that was already on the page when the form was opened belongs to
  // something else (a schedule that was not due), so it is not shown in here.
  const [staleError, setStaleError] = useState<string | undefined>(undefined);
  const shownError = error && error !== staleError ? error : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setStaleError(error);
          setOpen(true);
        }}
        className={triggerClassName}
      >
        New recurring expense
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="md" ariaLabel="New recurring expense">
        <ModalHeader title="New recurring expense" onClose={() => setOpen(false)} />

        {/* A refused save redirects, so the line after the await only runs on
            success: the form stays open, with its message, when it is refused. */}
        <form
          action={async (formData) => {
            await action(formData);
            setOpen(false);
          }}
          onSubmit={() => setStaleError(undefined)}
          className="max-h-[75vh] space-y-3 overflow-y-auto p-4"
        >
          {shownError ? (
            <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">
              {shownError}
            </p>
          ) : null}

          <label className={label}>
            What you pay for {star}
            <input name="description" required className={`mt-1 ${field}`} />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              Amount ({currency}) {star}
              <input name="amount" type="number" min="0.01" step="0.01" required className={`mt-1 ${field} text-right`} />
            </label>
            <label className={label}>
              How often
              <select name="frequency" defaultValue="MONTHLY" className={`mt-1 ${field}`}>
                {frequencies.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </select>
            </label>
            <label className={label}>
              Category
              <select name="category" defaultValue="RENT" className={`mt-1 ${field}`}>
                {categories.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </label>
            <label className={label}>
              First due on
              <input name="startDate" type="date" className={`mt-1 ${field}`} />
            </label>
          </div>

          <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
            <input name="autoIssue" type="checkbox" defaultChecked className="h-4 w-4 rounded" />
            Record the expense by itself when it is due
          </label>

          <details className="rounded-lg border border-[var(--line)]">
            <summary className="cursor-pointer px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)]">
              {suppliers.length > 0 ? "More: supplier, notes" : "More: notes"}
            </summary>
            <div className="space-y-3 border-t border-[var(--line)] p-3">
              {suppliers.length > 0 ? (
                <label className={label}>
                  Supplier
                  <select name="supplierId" className={`mt-1 ${field}`}>
                    <option value="">None</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              ) : null}
              <label className={label}>
                Notes
                <input name="notes" className={`mt-1 ${field}`} />
              </label>
            </div>
          </details>

          <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-[10px] px-4 py-2 text-[0.8125rem] font-semibold text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            >
              Cancel
            </button>
            <SubmitButton bare className="btn-premium rounded-[10px] px-5 py-2 text-[0.8125rem] font-semibold disabled:opacity-60">
              Save recurring expense
            </SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

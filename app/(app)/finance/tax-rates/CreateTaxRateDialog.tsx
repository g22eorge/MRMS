"use client";

import { useRef, useActionState, useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";

export type TaxRateFormState = { error?: string } | null;

type Props = {
  action: (prev: TaxRateFormState, formData: FormData) => Promise<TaxRateFormState>;
  /** The list toolbar styles its laptop and phone buttons differently. */
  triggerClassName?: string;
};

const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
const label = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const check = "flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]";
const star = <span className="text-red-600 dark:text-red-400">*</span>;

export function CreateTaxRateDialog({
  action,
  triggerClassName = "btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold",
}: Props) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // Close and clear only on success — a rejected rate stays open with the
  // error visible (the old inline form silently did nothing on a duplicate).
  const [state, formAction, pending] = useActionState(
    async (prev: TaxRateFormState, formData: FormData) => {
      const result = await action(prev, formData);
      if (!result?.error) {
        setOpen(false);
        formRef.current?.reset();
      }
      return result;
    },
    null as TaxRateFormState,
  );

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>
        Add tax rate
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="sm" ariaLabel="New tax rate">
        <ModalHeader title="New tax rate" onClose={() => setOpen(false)} />

        <form ref={formRef} action={formAction} className="flex flex-col gap-3 p-4">
          {state?.error ? (
            <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">
              {state.error}
            </p>
          ) : null}

          <label className={label}>
            Name of the tax {star}
            <input name="name" required className={`mt-1 ${field}`} />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              Short code {star}
              <input name="code" required className={`mt-1 ${field}`} />
            </label>
            <label className={label}>
              Rate (%) {star}
              <input name="rate" type="number" min="0" max="100" step="0.01" required className={`mt-1 ${field} text-right`} />
            </label>
          </div>

          <div className="space-y-2">
            <label className={check}>
              <input type="checkbox" name="appliesToSales" defaultChecked className="h-4 w-4 rounded" />
              Charge it on sales and invoices
            </label>
            <label className={check}>
              <input type="checkbox" name="appliesToPurchases" className="h-4 w-4 rounded" />
              Charge it on purchases
            </label>
            <label className={check}>
              <input type="checkbox" name="isDefault" className="h-4 w-4 rounded" />
              Make it the default rate
            </label>
          </div>

          <div className="mt-1 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-[10px] px-4 py-2 text-[0.8125rem] font-semibold text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending}
              className="btn-premium rounded-[10px] px-5 py-2 text-[0.8125rem] font-semibold disabled:opacity-60"
            >
              {pending ? "Saving…" : "Save tax rate"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

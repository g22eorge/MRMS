"use client";

import { useRef, useActionState, useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";

export type RecurringFormState = { error?: string } | null;

type Props = {
  action: (prev: RecurringFormState, formData: FormData) => Promise<RecurringFormState>;
  clients: { id: string; name: string }[];
  frequencies: string[];
  freqLabels: Record<string, string>;
  invoiceTypes: string[];
  typeLabels: Record<string, string>;
  currency: string;
  /** The business's VAT setting: the starting tick for the VAT box. */
  vatDefault: boolean;
  /** The list toolbar styles its laptop and phone buttons differently. */
  triggerClassName?: string;
};

const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
const label = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const star = <span className="text-red-600 dark:text-red-400">*</span>;

export function CreateRecurringTemplateDialog({
  action,
  clients,
  frequencies,
  freqLabels,
  invoiceTypes,
  typeLabels,
  currency,
  vatDefault,
  triggerClassName = "btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold",
}: Props) {
  const [open, setOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  // Close and clear only on success — a rejected template stays open with the
  // error visible instead of the popup vanishing with no feedback.
  const [state, formAction, pending] = useActionState(
    async (prev: RecurringFormState, formData: FormData) => {
      const result = await action(prev, formData);
      if (!result?.error) {
        setOpen(false);
        formRef.current?.reset();
      }
      return result;
    },
    null as RecurringFormState,
  );

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>
        New recurring invoice
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="lg" ariaLabel="New recurring invoice">
        <ModalHeader title="New recurring invoice" onClose={() => setOpen(false)} />

        {/* The form is long (line items + optional fields), and the panel itself
            has no max-height, so the body scrolls rather than overflowing the
            viewport with the submit button off-screen. */}
        <form ref={formRef} action={formAction} className="flex max-h-[80vh] flex-col gap-3 overflow-y-auto p-4">
          {state?.error ? (
            <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">
              {state.error}
            </p>
          ) : null}

          <label className={label}>
            Client {star}
            <select name="clientId" required className={`mt-1 ${field}`}>
              <option value="">Choose a client</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>

          <label className={label}>
            What the invoice is for {star}
            <input name="subject" required className={`mt-1 ${field}`} />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className={label}>
              How often
              <select name="frequency" className={`mt-1 ${field}`}>
                {frequencies.map((f) => (
                  <option key={f} value={f}>{freqLabels[f] ?? f}</option>
                ))}
              </select>
            </label>
            <label className={label}>
              First invoice due on
              <input name="startDate" type="date" className={`mt-1 ${field}`} />
            </label>
          </div>

          <div>
            <p className={`mb-1 ${label}`}>
              Lines on the invoice {star}
            </p>
            <div className="space-y-1.5">
              <div className="grid grid-cols-[1fr_72px_96px] gap-1.5 text-[0.75rem] font-medium text-[var(--ink-muted)]">
                <span>What is charged</span><span className="text-right">How many</span><span className="text-right">Price each</span>
              </div>
              {([0, 1, 2] as const).map((i) => (
                <div key={i} className="grid grid-cols-[1fr_72px_96px] gap-1.5">
                  <input aria-label={`What is charged on line ${i + 1}`} name="itemDescription" className={field} />
                  <input aria-label={`How many on line ${i + 1}`} name="itemQty" type="number" min="0.01" step="0.01" defaultValue={i === 0 ? "1" : ""} className={`${field} text-right`} />
                  <input aria-label={`Price each on line ${i + 1}`} name="itemPrice" type="number" min="0" step="0.01" className={`${field} text-right`} />
                  <input name="itemDiscount" type="hidden" defaultValue="0" />
                </div>
              ))}
            </div>
            <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Fill the first line. The other two can stay empty.</p>
          </div>

          <details className="rounded-lg border border-[var(--line)]">
            <summary className="cursor-pointer px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)]">More: type, currency, notes</summary>
            <div className="space-y-3 border-t border-[var(--line)] p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={label}>
                  Invoice type
                  <select name="invoiceType" className={`mt-1 ${field}`}>
                    {invoiceTypes.map((t) => (
                      <option key={t} value={t}>{typeLabels[t] ?? t}</option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  Currency
                  <input name="currency" defaultValue={currency} className={`mt-1 ${field}`} />
                </label>
              </div>
              <label className={label}>
                Exchange rate, for another currency ({currency} for 1)
                <input name="exchangeRate" inputMode="decimal" className={`mt-1 ${field}`} />
                <span className="mt-1 block text-[0.75rem] font-normal text-[var(--ink-muted)]">
                  Each invoice takes the day&apos;s published rate when it is raised; this one is used when there is none.
                </span>
              </label>
              <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                <input type="checkbox" name="vatApplicable" defaultChecked={vatDefault} className="h-4 w-4 rounded" />
                Add VAT to each invoice
              </label>
              <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                <input type="checkbox" name="autoIssue" className="h-4 w-4 rounded" />
                Raise the invoice by itself when it is due (checked once a day)
              </label>
              <label className={label}>
                Notes
                <textarea name="notes" rows={2} className={`mt-1 ${field}`} />
              </label>
            </div>
          </details>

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
              {pending ? "Saving…" : "Save recurring invoice"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

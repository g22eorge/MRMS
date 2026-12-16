"use client";

import { formatPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { useRef, useActionState, useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { eatDateKey } from "@/lib/date-eat";
import { DocumentSourcePicker, type SourceGroup } from "@/components/documents/DocumentSourcePicker";

type SourceOption = {
  key: string;
  label: string;
};

export type ReceiptFormState = { error?: string } | null;

type Props = {
  sourceGroups: SourceGroup[];
  baseCurrency: string;
  paymentMethods: string[];
  action: (prev: ReceiptFormState, formData: FormData) => Promise<ReceiptFormState>;
  initialOpen?: boolean;
  triggerClassName?: string;
};

export function CreateReceiptDialog({ sourceGroups, baseCurrency, paymentMethods, action, initialOpen = false, triggerClassName }: Props) {
  const [open, setOpen] = useState(initialOpen);
  const formRef = useRef<HTMLFormElement>(null);
  // Only close and clear on success. Doing it unconditionally meant a rejected
  // receipt — an overpayment, or any foreign-currency invoice — closed the modal
  // and emptied the form, so the user believed the money had been recorded.
  const [state, formAction, pending] = useActionState(async (prev: ReceiptFormState, formData: FormData) => {
    const result = await action(prev, formData);
    if (!result?.error) {
      setOpen(false);
      formRef.current?.reset();
    }
    return result;
  }, null as ReceiptFormState);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={triggerClassName ?? "btn-premium rounded-lg px-3 py-1.5 text-[0.75rem] font-semibold"}
      >
        New receipt
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="md" ariaLabel="New receipt">
        <ModalHeader title="New receipt" onClose={() => setOpen(false)} />

        <form ref={formRef} action={formAction} className="flex flex-col gap-3 p-4">
          {state?.error ? (
            <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600">
              {state.error}
            </p>
          ) : null}
          <div className="block text-xs font-semibold text-[var(--ink-muted)]">
            For <span className="text-red-500">*</span>
            <div className="mt-1 font-normal">
              <DocumentSourcePicker
                name="sourceKey"
                required
                groups={sourceGroups}
                placeholder="Customer, invoice or sale number"
                emptyLabel="Nothing outstanding matches that"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[var(--ink-muted)]">
              Amount <span className="text-red-500">*</span>
              <input
                name="amount"
                required
                type="number"
                min="0.01"
                step="0.01"
                placeholder="0"
                className="mt-1 h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm font-normal text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none focus:border-[var(--accent)]/50 focus:ring-1 focus:ring-[var(--accent)]/20"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--ink-muted)]">
              Paid by
              <select aria-label="Method"
                name="method"
                defaultValue="CASH"
                className="mt-1 h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm font-normal text-[var(--ink)]"
              >
              {paymentMethods.map((m) => (
                <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>
              ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-[var(--ink-muted)]">
              Date paid
              <input
                name="paidOn"
                type="date"
                defaultValue={eatDateKey()}
                max={eatDateKey()}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm font-normal text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 focus:ring-1 focus:ring-[var(--accent)]/20"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--ink-muted)]">
              Reference
              <input
                name="reference"
                placeholder="Optional"
                className="mt-1 h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm font-normal text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none focus:border-[var(--accent)]/50 focus:ring-1 focus:ring-[var(--accent)]/20"
              />
            </label>
          </div>
          <input type="hidden" name="currency" value={baseCurrency} />

          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="flex-1 rounded-lg border border-[var(--line)] py-2 text-sm font-medium text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending}
              className="flex-1 btn-premium rounded-lg py-2 text-sm font-semibold disabled:opacity-60"
            >
              {pending ? "Creating…" : "Create Receipt"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

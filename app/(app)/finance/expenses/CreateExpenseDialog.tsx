"use client";

import { useRef, useActionState, useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";

export type ExpenseFormState = { error?: string } | null;

type Props = {
  action: (prev: ExpenseFormState, formData: FormData) => Promise<ExpenseFormState>;
  categories: { value: string; label: string }[];
  methods: { value: string; label: string }[];
  suppliers: { id: string; name: string }[];
  /** The home currency: the one the books are kept in. */
  currency: string;
  /** Currencies the business uses, home currency first. One entry means no choice is shown. */
  currencies?: string[];
  /** Today in the business's time zone, "YYYY-MM-DD". */
  today: string;
  /** The opening button's look: the list toolbar sizes it for laptop and phone. */
  triggerClassName?: string;
};

const field =
  "input-base w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
const hint = "mt-1 text-[0.75rem] text-[var(--ink-muted)]";
const star = <span className="text-red-500">*</span>;

export function CreateExpenseDialog({ action, categories, methods, suppliers, currency: homeCurrency, currencies, today, triggerClassName }: Props) {
  const [open, setOpen] = useState(false);
  // An expense may be paid in another currency the business uses, as an
  // invoice may. The rate is optional here: left empty, the expense waits on
  // Settings, Currencies for one.
  const currencyChoices = currencies && currencies.length > 1 ? currencies : null;
  const [currency, setCurrency] = useState(homeCurrency);
  const [exchangeRate, setExchangeRate] = useState("");
  const isForeign = currency !== homeCurrency;
  const formRef = useRef<HTMLFormElement>(null);
  const paidAtRef = useRef<HTMLInputElement>(null);
  // Close and clear only on success — a rejected expense stays open with the
  // error visible. The old header popup redirected to ?error=…, which closed
  // the form and could scroll the message out of view.
  const [state, formAction, pending] = useActionState(
    async (prev: ExpenseFormState, formData: FormData) => {
      const result = await action(prev, formData);
      if (!result?.error) {
        setOpen(false);
        formRef.current?.reset();
        setCurrency(homeCurrency);
        setExchangeRate("");
      }
      return result;
    },
    null as ExpenseFormState,
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={triggerClassName ?? "btn-premium cursor-pointer rounded-lg px-3 py-1.5 text-[0.75rem]"}
      >
        Record expense
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="md" ariaLabel="Record business expense">
        <ModalHeader title="Record business expense" onClose={() => setOpen(false)} />

        <form ref={formRef} action={formAction} className="flex max-h-[75vh] flex-col gap-3 overflow-y-auto p-4">
          {state?.error ? (
            <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">
              {state.error}
            </p>
          ) : null}

          <label className={label}>
            Description {star}
            <input name="description" required className={`mt-1 ${field}`} />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              Amount {star}
              <input aria-label="Amount"
                name="amount"
                type="number"
                min="0.01"
                step="0.01"
                required
                placeholder="0.00"
                className={`mt-1 ${field}`}
              />
            </label>
            {currencyChoices ? (
              <div>
                <label htmlFor="f-currency" className={label}>Currency</label>
                <select
                  id="f-currency"
                  name="currency"
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value)}
                  className={field}
                >
                  {currencyChoices.map((code) => (
                    <option key={code} value={code}>{code}{code === homeCurrency ? " (your books)" : ""}</option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <span className={label}>Currency</span>
                {/* The only currency the business uses; shown so the amount is unambiguous. */}
                <div className={`${field} flex items-center text-[var(--ink-muted)]`}>{currency}</div>
                <input type="hidden" name="currency" value={currency} />
              </div>
            )}
          </div>

          {isForeign ? (
            <div>
              <label htmlFor="f-exchangeRate" className={label}>How many {homeCurrency} for 1 {currency}</label>
              <input
                id="f-exchangeRate"
                name="exchangeRate"
                value={exchangeRate}
                onChange={(event) => setExchangeRate(event.target.value)}
                inputMode="decimal"
                autoComplete="off"
                className={field}
              />
              <p className={hint}>Not known yet? Leave empty. It stays out of totals until you add a rate.</p>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="f-category" className={label}>Category</label>
              <select id="f-category" name="category" className={field}>
                {categories.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="f-method" className={label}>How it was paid</label>
              <select
                id="f-method"
                name="method"
                className={field}
                // Choosing how it was paid says it was paid: start the date
                // as today. A date already there is left alone.
                onChange={(event) => {
                  const date = paidAtRef.current;
                  if (event.target.value && date && !date.value) date.value = today;
                }}
              >
                <option value="">None</option>
                {methods.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="f-paidAt" className={label}>Date paid</label>
            <input ref={paidAtRef} id="f-paidAt" name="paidAt" type="date" className={field} />
            <p className={hint}>Not paid yet? Leave both empty and it is kept as money you owe.</p>
          </div>

          {/* Rarely-needed fields stay in the form (native <details> keeps them
              in the DOM so they still submit) but collapse by default so
              "rent, 500k, cash" is a short job. */}
          <details className="rounded-lg border border-[var(--line)]">
            <summary className="cursor-pointer select-none px-3 py-2 text-[0.8125rem] font-medium text-[var(--ink)]">
              More: VAT, who was paid, due date, receipt number, notes
            </summary>
            <div className="space-y-3 px-3 pb-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="f-taxAmount" className={label}>VAT in the amount</label>
                  <input id="f-taxAmount" name="taxAmount" type="number" min="0" step="0.01" className={field} />
                </div>
                <label className={`${label} flex items-end gap-2 pb-2`}>
                  <input type="checkbox" name="withhold" className="h-4 w-4" />
                  Withhold 6% for URA
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="f-payee" className={label}>Paid to</label>
                  <input id="f-payee" name="payee" maxLength={120} className={field} />
                </div>
                <div>
                  <label htmlFor="f-payeeTin" className={label}>TIN</label>
                  <input id="f-payeeTin" name="payeeTin" maxLength={20} className={field} />
                </div>
              </div>
              <div>
                <label htmlFor="f-dueAt" className={label}>Due date</label>
                <input id="f-dueAt" name="dueAt" type="date" className={field} />
              </div>
              {suppliers.length > 0 && (
                <div>
                  <label htmlFor="f-supplierId" className={label}>Supplier</label>
                  <select id="f-supplierId" name="supplierId" className={field}>
                    <option value="">None</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label htmlFor="f-reference" className={label}>Receipt or invoice number</label>
                <input id="f-reference" name="reference" className={field} />
              </div>
              <div>
                <label htmlFor="f-expenseNumber" className={label}>Expense number</label>
                <input id="f-expenseNumber" name="expenseNumber" className={field} />
                <p className={hint}>Leave empty and the next number is given for you.</p>
              </div>
              <div>
                <label htmlFor="f-notes" className={label}>Notes</label>
                <textarea id="f-notes" name="notes" rows={2} className={field} />
              </div>
            </div>
          </details>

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
              {pending ? "Saving…" : "Save expense"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

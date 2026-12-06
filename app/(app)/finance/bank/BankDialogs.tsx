"use client";

import { useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { buttonClasses } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";

type FormAction = (formData: FormData) => void | Promise<void>;

const input =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
const star = <span className="text-red-600 dark:text-red-400" aria-hidden="true"> *</span>;

/** Runs the page's action, then shuts the dialog whether it saved or was refused. */
function useDialog(action: FormAction) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const submit = async (formData: FormData) => {
    try {
      await action(formData);
    } finally {
      close();
    }
  };
  return { open, show: () => setOpen(true), close, submit };
}

/** "Add bank account": the create form, in a dialog opened by a button. */
export function AddBankAccountDialog({
  action,
  currency,
  triggerClassName,
}: {
  action: FormAction;
  currency: string;
  triggerClassName: string;
}) {
  const { open, show, close, submit } = useDialog(action);

  return (
    <>
      <button type="button" onClick={show} className={triggerClassName}>
        Add bank account
      </button>

      <Modal open={open} onClose={close} size="md" ariaLabel="New bank account">
        <ModalHeader title="New bank account" onClose={close} />

        <form action={submit} className="p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ba-name" className={label}>Account name{star}</label>
              <input id="ba-name" name="name" required autoFocus className={input} />
            </div>
            <div>
              <label htmlFor="ba-bankName" className={label}>Bank name{star}</label>
              <input id="ba-bankName" name="bankName" required className={input} />
            </div>
            <div>
              <label htmlFor="ba-accountNumber" className={label}>Account number</label>
              <input id="ba-accountNumber" name="accountNumber" className={input} />
            </div>
            <div>
              <label htmlFor="ba-openingBalance" className={label}>Opening balance ({currency})</label>
              <input id="ba-openingBalance" name="openingBalance" type="number" min="0" step="0.01" className={input} />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button type="button" onClick={close} className={buttonClasses("ghost", "sm", { className: "px-4" })}>Cancel</button>
            <SubmitButton bare className={buttonClasses("primary", "sm", { className: "px-5 font-bold" })}>Save bank account</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** "Add transaction": money in or out of the bank account being shown. */
export function AddBankTransactionDialog({
  action,
  bankAccountId,
  accountName,
  currency,
  today,
  triggerClassName,
}: {
  action: FormAction;
  bankAccountId: string;
  accountName: string;
  currency: string;
  /** Today's date as the date box wants it (yyyy-mm-dd). */
  today: string;
  triggerClassName: string;
}) {
  const { open, show, close, submit } = useDialog(action);

  return (
    <>
      <button type="button" onClick={show} className={triggerClassName}>
        Add transaction
      </button>

      <Modal open={open} onClose={close} size="md" ariaLabel="New transaction">
        <ModalHeader title="New transaction" subtitle={accountName} onClose={close} />

        <form action={submit} className="p-4">
          <input type="hidden" name="bankAccountId" value={bankAccountId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="bt-type" className={label}>Money in or out{star}</label>
              <select id="bt-type" name="type" className={input}>
                <option value="CREDIT">Money in</option>
                <option value="DEBIT">Money out</option>
              </select>
            </div>
            <div>
              <label htmlFor="bt-amount" className={label}>Amount ({currency}){star}</label>
              <input id="bt-amount" name="amount" type="number" min="0.01" step="0.01" required className={input} />
            </div>
            <div>
              <label htmlFor="bt-date" className={label}>Date{star}</label>
              <input id="bt-date" name="date" type="date" required defaultValue={today} className={input} />
            </div>
            <div>
              <label htmlFor="bt-reference" className={label}>Cheque or transfer number</label>
              <input id="bt-reference" name="reference" className={input} />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="bt-description" className={label}>What it was for{star}</label>
              <input id="bt-description" name="description" required className={input} />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button type="button" onClick={close} className={buttonClasses("ghost", "sm", { className: "px-4" })}>Cancel</button>
            <SubmitButton bare className={buttonClasses("primary", "sm", { className: "px-5 font-bold" })}>Save transaction</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

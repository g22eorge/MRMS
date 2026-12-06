"use client";

import { useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { buttonClasses } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";

const input =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
const star = <span className="text-red-600 dark:text-red-400" aria-hidden="true"> *</span>;

/** "Add account": the create form, in a dialog opened by the list's button. */
export function AddAccountDialog({
  action,
  types,
  parents,
  triggerClassName,
}: {
  action: (formData: FormData) => void | Promise<void>;
  /** The kinds of account, each with the plain words shown for it. */
  types: { value: string; label: string }[];
  parents: { id: string; code: string; name: string }[];
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  // Shut the dialog whether the account was saved or refused, so the list or
  // the message behind it is in view.
  const submit = async (formData: FormData) => {
    try {
      await action(formData);
    } finally {
      close();
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>
        Add account
      </button>

      <Modal open={open} onClose={close} size="md" ariaLabel="New account">
        <ModalHeader title="New account" onClose={close} />

        <form action={submit} className="max-h-[70vh] overflow-y-auto p-4">
          <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
            <div>
              <label htmlFor="na-code" className={label}>Code{star}</label>
              <input id="na-code" name="code" required autoFocus className={input} />
            </div>
            <div>
              <label htmlFor="na-name" className={label}>Name{star}</label>
              <input id="na-name" name="name" required className={input} />
            </div>
          </div>
          <div className="mt-3">
            <label htmlFor="na-type" className={label}>What kind of account{star}</label>
            <select id="na-type" name="type" required className={input}>
              {types.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>

          <details className="mt-3">
            <summary className="cursor-pointer text-[0.8125rem] font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]">
              More: the account it sits under, a note
            </summary>
            <div className="mt-3 grid gap-3">
              <div>
                <label htmlFor="na-parentId" className={label}>Sits under</label>
                <select id="na-parentId" name="parentId" className={input}>
                  <option value="">None</option>
                  {parents.map((a) => (
                    <option key={a.id} value={a.id}>{a.code} {a.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="na-description" className={label}>Note</label>
                <input id="na-description" name="description" className={input} />
              </div>
            </div>
          </details>

          <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button type="button" onClick={close} className={buttonClasses("ghost", "sm", { className: "px-4" })}>Cancel</button>
            <SubmitButton bare className={buttonClasses("primary", "sm", { className: "px-5 font-bold" })}>Save account</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

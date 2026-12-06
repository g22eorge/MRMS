"use client";

import { useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { buttonClasses } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";

const input =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

/** "Add location": the create form, in a dialog opened by the list's main button. */
export function NewLocationModal({
  action,
  branches,
  triggerClassName,
}: {
  action: (formData: FormData) => void | Promise<void>;
  branches: { id: string; name: string }[];
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>
        Add location
      </button>

      <Modal open={open} onClose={close} size="md" ariaLabel="New location">
        <ModalHeader title="New location" onClose={close} />

        <form action={action} className="p-4">
          <div>
            <label htmlFor="nl-name" className={label}>
              Name<span className="text-red-600 dark:text-red-400" aria-hidden="true"> *</span>
            </label>
            <input id="nl-name" name="name" required autoFocus className={input} />
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="nl-code" className={label}>Short code</label>
              <input id="nl-code" name="code" className={input} />
            </div>
            <div>
              <label htmlFor="nl-branch" className={label}>Branch</label>
              <select id="nl-branch" name="branchId" defaultValue="" className={input}>
                <option value="">No branch</option>
                {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button type="button" onClick={close} className={buttonClasses("ghost", "sm", { className: "px-4" })}>Cancel</button>
            <SubmitButton bare className={buttonClasses("primary", "sm", { className: "px-5 font-bold" })}>Save location</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

"use client";

import { useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { buttonClasses } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";

const input =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
const star = <span className="text-red-600 dark:text-red-400" aria-hidden="true"> *</span>;

type FormAction = (formData: FormData) => void | Promise<void>;

/**
 * "Move stock": the transfer request form, in a dialog. A move needs two
 * locations, so with fewer than two the dialog asks for a location first.
 */
export function NewTransferModal({
  action,
  locationAction,
  locations,
  parts,
  triggerClassName,
}: {
  action: FormAction;
  locationAction: FormAction;
  locations: { id: string; name: string }[];
  parts: { id: string; name: string }[];
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const needsLocation = locations.length < 2;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>
        Move stock
      </button>

      <Modal open={open} onClose={close} size="md" ariaLabel="Move stock">
        <ModalHeader title="Move stock" onClose={close} />

        {needsLocation ? (
          <form action={locationAction} className="p-4">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">
              Stock moves between two locations, and you have {locations.length === 0 ? "none" : "one"}. Add {locations.length === 0 ? "two" : "one more"} to start.
            </p>
            <div className="mt-3">
              <label htmlFor="nt-location-name" className={label}>Name of the new location{star}</label>
              <input id="nt-location-name" name="name" required autoFocus className={input} />
            </div>
            <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
              <button type="button" onClick={close} className={buttonClasses("ghost", "sm", { className: "px-4" })}>Cancel</button>
              <SubmitButton bare className={buttonClasses("primary", "sm", { className: "px-5 font-bold" })}>Add location</SubmitButton>
            </div>
          </form>
        ) : (
          <form action={action} className="max-h-[70vh] overflow-y-auto p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="nt-from" className={label}>Move from{star}</label>
                <select id="nt-from" name="fromLocationId" required defaultValue="" className={input}>
                  <option value="">Choose a location</option>
                  {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="nt-to" className={label}>Move to{star}</label>
                <select id="nt-to" name="toLocationId" required defaultValue="" className={input}>
                  <option value="">Choose a location</option>
                  {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="nt-part" className={label}>Item{star}</label>
                <select id="nt-part" name="partId" required defaultValue="" className={input}>
                  <option value="">Choose an item</option>
                  {parts.map((part) => <option key={part.id} value={part.id}>{part.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="nt-quantity" className={label}>How many{star}</label>
                <input id="nt-quantity" name="quantity" inputMode="numeric" required className={input} />
              </div>
            </div>
            <div className="mt-3">
              <label htmlFor="nt-note" className={label}>Note</label>
              <input id="nt-note" name="note" className={input} />
            </div>

            <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
              <button type="button" onClick={close} className={buttonClasses("ghost", "sm", { className: "px-4" })}>Cancel</button>
              <SubmitButton bare className={buttonClasses("primary", "sm", { className: "px-5 font-bold" })}>Save move</SubmitButton>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}

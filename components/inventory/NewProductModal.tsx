"use client";

import { useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { buttonClasses } from "@/components/ui/Button";

import { CodeInput } from "@/components/inventory/CodeInput";
import { ItemSellingFields } from "@/components/inventory/ItemSellingFields";
import { SubmitButton } from "@/components/ui/SubmitButton";
const input =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition placeholder:text-[var(--ink-muted)]/50 focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

/** A styled on/off toggle that also submits its state via a hidden input. */
function Toggle({ name, defaultOn, children }: { name: string; defaultOn: boolean; children: React.ReactNode }) {
  const [on, setOn] = useState(defaultOn);
  return (
    <label className="flex shrink-0 items-center gap-2 pb-1">
      <input type="hidden" name={name} value={on ? "true" : "false"} />
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => setOn((v) => !v)}
        className="inline-flex shrink-0 items-center !bg-transparent !p-0"
      >
        {/* The button is the tap area; the track is drawn inside it so the
            phone-wide minimum button height cannot stretch it. */}
        <span className={`relative block h-5 w-9 rounded-full transition ${on ? "bg-[var(--accent)]" : "border border-[var(--line)] bg-[var(--panel-strong)]"}`}>
          <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-[left] ${on ? "left-4" : "left-0.5"}`} />
        </span>
      </button>
      <span className="text-[0.8125rem] font-medium text-[var(--ink)]">{children}</span>
    </label>
  );
}

export function NewProductModal({
  action,
  categories,
  currency = "UGX",
  defaultTaxRate = 18,
}: {
  action: (formData: FormData) => void | Promise<void>;
  categories: string[];
  currency?: string;
  defaultTaxRate?: number;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClasses("primary", "sm", { className: "px-4 font-bold" })}>
        Add item
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="md" ariaLabel="New item">
        <ModalHeader title="New item" onClose={() => setOpen(false)} />

        <form action={action} className="max-h-[70vh] overflow-y-auto p-4">
          <datalist id="product-categories">
            {categories.map((c) => <option key={c} value={c} />)}
          </datalist>

          <div>
            <label htmlFor="np-name" className={label}>Name</label>
            <input id="np-name" name="name" required autoFocus className={input} />
          </div>
          <div className="mt-3">
            <label htmlFor="np-barcode" className={label}>Barcode</label>
            <CodeInput id="np-barcode" name="barcode" className={input} />
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="np-sell" className={label}>Selling price ({currency})</label>
              <input id="np-sell" name="sellingPrice" inputMode="decimal" className={input} />
            </div>
            <div>
              <label htmlFor="np-cost" className={label}>Cost each ({currency})</label>
              <input id="np-cost" name="unitCost" inputMode="decimal" className={input} />
            </div>
            <div>
              <label htmlFor="np-qty" className={label}>How many you have now</label>
              <input id="np-qty" name="qtyOnHand" inputMode="numeric" className={input} />
            </div>
            <div>
              <label htmlFor="np-reorder" className={label}>Order more when it falls to</label>
              <input id="np-reorder" name="reorderLevel" inputMode="numeric" className={input} />
            </div>
          </div>

          <details className="mt-3 rounded-lg border border-[var(--line)]">
            <summary className="cursor-pointer px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)]">More: wholesale, packs, serial numbers, maker, tax</summary>
            <div className="space-y-3 border-t border-[var(--line)] p-3">
              <ItemSellingFields idPrefix="np" currency={currency} labelClass={label} inputClass={input} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="np-maker" className={label}>Maker</label>
                  <input id="np-maker" name="manufacturer" className={input} />
                </div>
                <div>
                  <label htmlFor="np-category" className={label}>Category</label>
                  <input id="np-category" name="category" list="product-categories" className={input} />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-end">
                <Toggle name="taxable" defaultOn>Charge tax on it</Toggle>
                <div>
                  <label htmlFor="np-tax" className={label}>Tax rate (%)</label>
                  <input id="np-tax" name="taxRate" inputMode="decimal" defaultValue={String(defaultTaxRate)} className={input} />
                </div>
              </div>
              <Toggle name="active" defaultOn>Offer it for sale and on jobs</Toggle>
              <div>
                <label htmlFor="np-short" className={label}>One line shown in lists</label>
                <input id="np-short" name="shortDescription" className={input} />
              </div>
              <div>
                <label htmlFor="np-desc" className={label}>Description</label>
                <textarea id="np-desc" name="description" rows={2} className={`${input} resize-y`} />
              </div>
            </div>
          </details>

          <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button type="button" onClick={() => setOpen(false)} className={buttonClasses("ghost", "sm", { className: "px-4" })}>
              Cancel
            </button>
            <SubmitButton bare className={buttonClasses("primary", "sm", { className: "px-5 font-bold" })}>
              Save
            </SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

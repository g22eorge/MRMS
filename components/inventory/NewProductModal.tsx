"use client";

import { useState } from "react";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { buttonClasses } from "@/components/ui/Button";

import { SubmitButton } from "@/components/ui/SubmitButton";
const input =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition placeholder:text-[var(--ink-muted)]/50 focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const label = "mb-1 block text-[0.6875rem] font-bold text-[var(--ink-muted)]";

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
        + Add Item
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="lg" ariaLabel="New product">
        <ModalHeader title="New Product" subtitle="Add a new item to your catalog." onClose={() => setOpen(false)} />

        <form action={action} className="max-h-[70vh] overflow-y-auto p-4">
          <datalist id="product-categories">
            {categories.map((c) => <option key={c} value={c} />)}
          </datalist>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-1">
              <label className={label}>Product name</label>
              <input aria-label="Product name" name="name" required placeholder="e.g. HP EliteBook 14" className={input} />
            </div>
            <div>
              <label className={label}>Category</label>
              <input aria-label="Category" name="category" list="product-categories" placeholder="Search or add category…" className={input} />
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_0.8fr_auto] sm:items-end">
            <div>
              <label className={label}>Cost / base unit ({currency})</label>
              <input aria-label="Cost per base unit" name="unitCost" inputMode="decimal" placeholder="0.00" className={input} />
            </div>
            <div>
              <label className={label}>Selling / sale unit ({currency})</label>
              <input aria-label="Selling price" name="sellingPrice" inputMode="decimal" placeholder="0.00" className={input} />
            </div>
            <div>
              <label className={label}>Tax rate (%)</label>
              <input aria-label="Tax rate" name="taxRate" inputMode="decimal" defaultValue={String(defaultTaxRate)} className={input} />
            </div>
            <Toggle name="taxable" defaultOn>Tax</Toggle>
          </div>
          <p className="mt-1.5 text-[0.6875rem] text-[var(--ink-muted)]">
            Cost is what you pay per unit; receipts update it. Selling price is what you charge.
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <div>
              <label className={label}>Qty in stock</label>
              <input aria-label="Quantity in stock" name="qtyOnHand" inputMode="numeric" placeholder="0" className={input} />
            </div>
            <div>
              <label className={label}>Reorder level</label>
              <input aria-label="Reorder level" name="reorderLevel" inputMode="numeric" placeholder="0" className={input} />
            </div>
            <Toggle name="active" defaultOn>Active</Toggle>
          </div>

          <div className="mt-3">
            <label className={label}>Short line (table view)</label>
            <input aria-label="Short description" name="shortDescription" placeholder="One line for tables — e.g. Genuine 65W USB-C" className={input} />
          </div>

          <div className="mt-3">
            <label className={label}>Description</label>
            <textarea aria-label="Description" name="description" rows={3} placeholder="Optional notes about this product…" className={`${input} resize-y`} />
          </div>

          <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button type="button" onClick={() => setOpen(false)} className={buttonClasses("ghost", "sm", { className: "px-4" })}>
              Cancel
            </button>
            <SubmitButton bare className={buttonClasses("primary", "sm", { className: "px-5 font-bold" })}>
              Save Product
            </SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  );
}

"use client";

import { useState, useTransition } from "react";
import { updateSupplierAction } from "../actions";

type Supplier = {
  id: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  notes: string | null;
  tin: string | null;
  paymentTermsDays: number | null;
  isActive: boolean;
};

const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

export function SupplierEditForm({ supplier }: { supplier: Supplier }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const fd = new FormData(e.currentTarget);
    fd.set("id", supplier.id);
    startTransition(async () => {
      const result = await updateSupplierAction(fd);
      if (result.error) { setError(result.error); return; }
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field name="name" label="Supplier name" defaultValue={supplier.name} required />
        <Field name="contactName" label="Person you talk to" defaultValue={supplier.contactName ?? ""} />
        <Field name="phone" label="Phone" type="tel" defaultValue={supplier.phone ?? ""} />
        <Field name="email" label="Email" type="email" defaultValue={supplier.email ?? ""} />
        <Field name="tin" label="TIN" defaultValue={supplier.tin ?? ""} />
        <Field name="paymentTermsDays" label="Days to pay a bill" type="number" defaultValue={supplier.paymentTermsDays?.toString() ?? ""} />
      </div>
      <div>
        <label htmlFor="f-address" className={labelClass}>Address</label>
        <textarea id="f-address" name="address" rows={2} defaultValue={supplier.address ?? ""} className={`${field} resize-none`} />
      </div>
      <div>
        <label htmlFor="f-notes" className={labelClass}>Notes for your team</label>
        <textarea id="f-notes" name="notes" rows={2} defaultValue={supplier.notes ?? ""} className={`${field} resize-none`} />
      </div>
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          name="isActive"
          id="isActive"
          value="1"
          defaultChecked={supplier.isActive}
          className="h-4 w-4 rounded border-[var(--line)] accent-[var(--accent)]"
        />
        <label htmlFor="isActive" className="text-[0.8125rem] text-[var(--ink)]">Active: we still buy from this supplier</label>
      </div>
      {error && <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{error}</p>}
      {saved && <p role="status" className="text-[0.8125rem] text-emerald-700 dark:text-emerald-400">Saved. Close this box to see the changes.</p>}
      <button
        type="submit"
        disabled={pending}
        className="btn-premium w-full rounded-lg px-4 py-2 text-[0.8125rem] font-bold disabled:opacity-50"
      >
        {pending ? "Saving…" : "Save supplier"}
      </button>
    </form>
  );
}

function Field({
  name, label, required, type = "text", defaultValue,
}: {
  name: string; label: string; required?: boolean; type?: string; defaultValue?: string;
}) {
  return (
    <div>
      <label htmlFor={`supplier-${name}`} className={labelClass}>
        {label}{required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      <input id={`supplier-${name}`} name={name} type={type} required={required} defaultValue={defaultValue} className={field} />
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { createSupplierAction } from "../actions";

const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

export default function NewSupplierPage() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      const result = await createSupplierAction(fd);
      if (result.error) { setError(result.error); return; }
      router.push(`/inventory/suppliers/${result.id}`);
    });
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="New supplier"
        description="Someone you buy stock from. You can add their prices and orders after saving."
        actions={<Button href="/inventory/suppliers" variant="secondary" size="sm">All suppliers</Button>}
      />

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
          <div className="grid gap-3 p-4 sm:grid-cols-2">
            <Field name="name" label="Supplier name" required />
            <Field name="contactName" label="Person you talk to" />
            <Field name="phone" label="Phone" type="tel" />
            <Field name="email" label="Email" type="email" />
            <Field name="tin" label="TIN" />
            <Field name="paymentTermsDays" label="Days to pay a bill" type="number" />
          </div>

          {/* Kept in the page even when closed: the save action reads both boxes. */}
          <details className="border-t border-[var(--line)]">
            <summary className="cursor-pointer px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">More: address, notes</summary>
            <div className="grid gap-3 border-t border-[var(--line)] p-4 sm:grid-cols-2">
              <div>
                <label htmlFor="f-address" className={labelClass}>Address</label>
                <textarea id="f-address" name="address" rows={2} className={`${field} resize-none`} />
              </div>
              <div>
                <label htmlFor="f-notes" className={labelClass}>Notes for your team</label>
                <textarea id="f-notes" name="notes" rows={2} className={`${field} resize-none`} />
              </div>
            </div>
          </details>
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-700 dark:text-red-400">{error}</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" disabled={pending} className="px-4 font-bold">
            {pending ? "Saving…" : "Save supplier"}
          </Button>
          <Link href="/inventory/suppliers" className="text-xs font-medium text-[var(--ink-muted)] underline-offset-2 hover:underline">
            Cancel
          </Link>
        </div>
      </form>
    </div>
  );
}

function Field({ name, label, required, type = "text" }: { name: string; label: string; required?: boolean; type?: string }) {
  return (
    <div>
      <label htmlFor={`f-${name}`} className={labelClass}>
        {label}{required && <span className="ml-0.5 text-red-500">*</span>}
      </label>
      <input id={`f-${name}`} name={name} type={type} required={required} className={field} />
    </div>
  );
}

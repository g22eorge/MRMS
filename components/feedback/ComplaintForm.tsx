"use client";

import { useActionState, useEffect, useRef } from "react";

import { SubmitButton } from "@/components/ui/SubmitButton";

export type ComplaintFormValues = {
  jobNumber: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  category: string;
  description: string;
  expectedResolution: string;
};

export type ComplaintFormState = { error: string; values: ComplaintFormValues } | null;

const labelText = "mb-1 block text-[0.75rem] font-semibold text-[var(--ink)]";
const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50";

/**
 * The public complaint form. A refused send comes back with everything the
 * client typed, so a wrong job number does not cost them the whole complaint.
 */
export function ComplaintForm({
  action,
  jobNumber,
  categories,
}: {
  action: (previous: ComplaintFormState, formData: FormData) => Promise<ComplaintFormState>;
  jobNumber: string;
  categories: { value: string; label: string }[];
}) {
  const [state, formAction] = useActionState(action, null);
  const typed = state?.values;

  // The button is a phone's height below the message, so bring it into view:
  // otherwise a refused send looks as if nothing happened.
  const problem = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state) problem.current?.scrollIntoView({ block: "center" });
  }, [state]);

  const category = typed?.category ?? "OTHER";

  return (
    <form action={formAction} className="space-y-4">
      {state ? (
        <div ref={problem} role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400">
          {state.error}
        </div>
      ) : null}

      <div className="dc-card p-4 space-y-3">
        <label className="block">
          <span className={labelText}>Job number</span>
          <input name="jobNumber" defaultValue={typed?.jobNumber ?? jobNumber} required className={`${field} mono`} />
        </label>
      </div>

      <div className="dc-card p-4 space-y-3">
        <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Your details</p>
        <label className="block">
          <span className={labelText}>Full name</span>
          <input name="clientName" defaultValue={typed?.clientName} required maxLength={120} autoComplete="name" className={field} />
        </label>
        <label className="block">
          <span className={labelText}>Phone number</span>
          <input name="clientPhone" type="tel" defaultValue={typed?.clientPhone} required maxLength={30} autoComplete="tel" className={field} />
        </label>
        <label className="block">
          <span className={labelText}>Email <span className="font-normal text-[var(--ink-muted)]">(optional)</span></span>
          <input name="clientEmail" type="email" defaultValue={typed?.clientEmail} maxLength={200} autoComplete="email" className={field} />
        </label>
      </div>

      <div className="dc-card p-4 space-y-3">
        <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Your complaint</p>
        <label className="block">
          <span className={labelText}>What it is about</span>
          {/* Keyed: React puts a select back to its first default after a send. */}
          <select key={category} name="category" defaultValue={category} className={field}>
            {categories.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelText}>What went wrong</span>
          <textarea name="description" defaultValue={typed?.description} required rows={4} className={`${field} resize-none`} />
        </label>
        <label className="block">
          <span className={labelText}>What you would like done <span className="font-normal text-[var(--ink-muted)]">(optional)</span></span>
          <textarea name="expectedResolution" defaultValue={typed?.expectedResolution} rows={2} className={`${field} resize-none`} />
        </label>
      </div>

      <SubmitButton bare pendingLabel="Sending" className="btn-premium w-full rounded-xl py-3 text-sm font-bold">
        Send complaint
      </SubmitButton>
    </form>
  );
}

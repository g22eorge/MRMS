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

const field =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50";

/**
 * The public complaint form. A refused send comes back with everything the
 * client typed, so a wrong job number does not cost them the whole complaint.
 */
export function ComplaintForm({
  action,
  jobNumber,
  device,
  categories,
}: {
  action: (previous: ComplaintFormState, formData: FormData) => Promise<ComplaintFormState>;
  jobNumber: string;
  /** The device on the job the page was opened for, or null when none was found. */
  device: string | null;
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
  const showDevice = device && (!typed || typed.jobNumber === jobNumber);

  return (
    <form action={formAction} className="space-y-4">
      {state ? (
        <div ref={problem} role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-400">
          {state.error}
        </div>
      ) : null}

      <div className="dc-card p-4 space-y-3">
        <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Your Job Reference</p>
        <input name="jobNumber" aria-label="Job number" defaultValue={typed?.jobNumber ?? jobNumber} required className={`${field} mono`} />
        {showDevice ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-500/30 dark:bg-emerald-500/10">
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">{device}</p>
          </div>
        ) : null}
      </div>

      <div className="dc-card p-4 space-y-3">
        <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Your Details</p>
        <input name="clientName" aria-label="Full name" defaultValue={typed?.clientName} placeholder="Full name *" required maxLength={120} className={field} />
        <input name="clientPhone" aria-label="Phone number" defaultValue={typed?.clientPhone} placeholder="Phone number *" required maxLength={30} className={field} />
        <input name="clientEmail" aria-label="Email" defaultValue={typed?.clientEmail} placeholder="Email (optional)" maxLength={200} className={field} />
      </div>

      <div className="dc-card p-4 space-y-3">
        <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Complaint Details</p>
        {/* Keyed: React puts a select back to its first default after a send. */}
        <select key={category} name="category" aria-label="What it is about" defaultValue={category} className={field}>
          {categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
        <textarea name="description" aria-label="Your complaint" defaultValue={typed?.description} placeholder="Describe your complaint in detail *" required rows={4} className={`${field} resize-none`} />
        <textarea name="expectedResolution" aria-label="What you would like done" defaultValue={typed?.expectedResolution} placeholder="What resolution would you like? (optional)" rows={2} className={`${field} resize-none`} />
      </div>

      <SubmitButton bare pendingLabel="Sending" className="btn-premium w-full rounded-xl py-3 text-sm font-bold">
        Submit Complaint
      </SubmitButton>
      <p className="text-center text-[0.75rem] text-[var(--ink-muted)]">You will receive a reference number.</p>
    </form>
  );
}

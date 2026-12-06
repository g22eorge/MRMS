"use client";

import { useActionState } from "react";

import { SubmitActionButton } from "@/components/settings/UserActionButtons";

type UserDetailsState = {
  error?: string;
  success?: string;
};

type UserDetailsFormProps = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  action: (state: UserDetailsState, formData: FormData) => Promise<UserDetailsState>;
};

const labelClass = "block text-[0.8125rem] font-medium text-[var(--ink)]";
const fieldClass =
  "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

export function UserDetailsForm({ id, name, email, phone, action }: UserDetailsFormProps) {
  const [state, formAction] = useActionState(action, {});

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="id" value={id} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="user-details-name" className={labelClass}>Full name *</label>
          <input id="user-details-name" required name="name" defaultValue={name} autoComplete="off" className={fieldClass} />
        </div>
        <div className="space-y-1">
          <label htmlFor="user-details-email" className={labelClass}>Email *</label>
          <input id="user-details-email" required type="email" name="email" defaultValue={email} autoComplete="off" className={fieldClass} />
        </div>
        <div className="space-y-1">
          <label htmlFor="user-details-phone" className={labelClass}>Phone</label>
          <input id="user-details-phone" name="phone" defaultValue={phone ?? ""} autoComplete="off" className={fieldClass} />
        </div>
      </div>
      {state.error ? <p className="text-[0.8125rem] text-red-600 dark:text-red-400">{state.error}</p> : null}
      {state.success ? <p className="text-[0.8125rem] text-emerald-700 dark:text-emerald-400">{state.success}</p> : null}
      <SubmitActionButton
        idleLabel="Save details"
        pendingLabel="Saving"
        className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60"
      />
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { buttonClasses } from "@/components/ui/Button";
import { changePasswordAction, type ChangePasswordState } from "@/app/(app)/settings/profile/actions";

/**
 * Password section of the profile page. Uses the same server action as the
 * settings popover — this is just the page-scale presentation.
 */

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClasses("primary", "md")}>
      {pending ? "Changing" : "Change password"}
    </button>
  );
}

export function ChangePasswordForm() {
  const [state, formAction] = useActionState(changePasswordAction, {} as ChangePasswordState);

  const field =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
  const star = <span className="text-red-600 dark:text-red-400" aria-hidden="true">*</span>;

  return (
    <form action={formAction} className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Password</p>

      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">At least 8 characters, different from your current one.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            <label htmlFor="pf-current-password" className={label}>Current password {star}</label>
            <input id="pf-current-password" name="currentPassword" type="password" required autoComplete="current-password" className={field} />
          </div>
          <div className="min-w-0">
            <label htmlFor="pf-new-password" className={label}>New password {star}</label>
            <input id="pf-new-password" name="newPassword" type="password" required minLength={8} autoComplete="new-password" className={field} />
          </div>
          <div className="min-w-0">
            <label htmlFor="pf-confirm-password" className={label}>Confirm new password {star}</label>
            <input id="pf-confirm-password" name="confirmPassword" type="password" required minLength={8} autoComplete="new-password" className={field} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SaveButton />
          {state.error ? <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{state.error}</p> : null}
          {state.success ? <p role="status" className="text-[0.8125rem] text-emerald-700 dark:text-emerald-400">{state.success}</p> : null}
        </div>
      </div>
    </form>
  );
}

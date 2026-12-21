"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";

import { confirmEmailCode, sendEmailCodeAgain, type EmailCheckState } from "./email-check-actions";

function ConfirmButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-premium w-full rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
    >
      {pending ? "Checking..." : "Confirm email"}
    </button>
  );
}

function SendAgainButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="text-sm font-medium text-[var(--accent)] disabled:opacity-60">
      {pending ? "Sending..." : "Send a new code"}
    </button>
  );
}

/** Shown in onboarding until the new account proves it owns its email (lib/auth/sign-up-email-check.ts). */
export function EmailCheckForm({ email, minutes, mailFailed }: { email: string; minutes: number; mailFailed: boolean }) {
  const [checkState, confirm] = useActionState<EmailCheckState, FormData>(confirmEmailCode, {});
  const [sendState, sendAgain] = useActionState<EmailCheckState>(sendEmailCodeAgain, {});
  const error = checkState.error ?? sendState.error ?? (mailFailed && !sendState.notice ? "The email did not go out. Send a new code." : undefined);

  return (
    <div className="space-y-5 rounded-xl border border-[var(--border)] bg-[var(--panel-strong)] p-6">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-[var(--ink)]">Confirm your email</h2>
        <p className="text-sm text-[var(--ink-muted)]">
          We sent a six digit code to <span className="font-medium text-[var(--ink)]">{email}</span>. It works for {minutes} minutes.
        </p>
      </div>

      <form action={confirm} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="code" className="text-sm font-medium text-[var(--ink)]">
            Code from the email
          </label>
          <input
            id="code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={7}
            required
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-lg tracking-[0.3em] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>
        {error ? (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
            {error}
          </p>
        ) : null}
        {sendState.notice && !error ? (
          <p role="status" className="text-sm text-[var(--ink-muted)]">
            {sendState.notice}
          </p>
        ) : null}
        <ConfirmButton />
      </form>

      <form action={sendAgain} className="text-center">
        <SendAgainButton />
      </form>
    </div>
  );
}

"use client";

import { useActionState } from "react";

import {
  registerWhatsAppNumberAction,
  type RegisterNumberResult,
} from "@/app/(app)/settings/notifications/whatsapp/actions";

/**
 * Shown when Meta rejects sends with "Account not registered" (133010).
 * Registers the business number again with its two-step PIN. The PIN goes to
 * Meta once; it is not kept.
 */
export function WhatsAppRegisterPanel({ number }: { number: string }) {
  const [result, action, pending] = useActionState<RegisterNumberResult | null, FormData>(
    registerWhatsAppNumberAction,
    null,
  );

  return (
    <div className="dc-card space-y-4 p-5">
      <div>
        <p className="text-[0.875rem] font-semibold text-[var(--ink)]">Register {number || "the number"} with Meta</p>
        <p className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--ink-muted)]">
          Enter the number&apos;s 6-digit two-step verification PIN. If you don&apos;t know it, set a new one in
          Meta&apos;s WhatsApp Manager (Phone numbers → the number → Two-step verification), then come back. Don&apos;t
          open this number in the WhatsApp Business app on a phone afterwards: that removes the registration again.
        </p>
      </div>

      {result?.ok ? (
        <div className="rounded-lg bg-emerald-500/10 px-4 py-3 text-[0.8125rem] text-emerald-700 dark:text-emerald-400">
          Registered. Send a test message below to confirm messages are going out again.
        </div>
      ) : (
        <form action={action} className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="wa-pin" className="mb-1 block text-xs font-semibold text-[var(--ink)]">
              Two-step PIN
            </label>
            <input
              id="wa-pin"
              name="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              pattern="\d{6}"
              maxLength={6}
              required
              placeholder="6 digits"
              className="w-36 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 font-mono text-[0.875rem] tracking-[0.2em] text-[var(--ink)] outline-none placeholder:tracking-normal placeholder:text-[var(--ink-muted)] focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/14"
            />
          </div>
          <button
            type="submit"
            disabled={pending}
            className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60"
          >
            {pending ? "Registering…" : "Register number"}
          </button>
        </form>
      )}

      {result && !result.ok ? (
        <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{result.error}</p>
      ) : null}
    </div>
  );
}

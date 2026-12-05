"use client";

import { useActionState } from "react";

import { setClientStatusWhatsAppAction } from "@/app/(app)/settings/notifications/whatsapp/actions";

/**
 * The org's switch for client WhatsApp updates (ADR-007): status changes and
 * approval requests. It used to depend on whether some staff member had
 * WhatsApp alerts on in their own notification settings.
 */
export function ClientWhatsAppSwitch({ enabled }: { enabled: boolean }) {
  const [result, action, pending] = useActionState(setClientStatusWhatsAppAction, null);

  return (
    <form action={action} className="dc-card space-y-3 p-5">
      <div>
        <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Client updates</p>
        <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
          For everyone in your business. Staff notification settings do not change what clients receive.
        </p>
      </div>

      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          name="clientStatusWhatsApp"
          defaultChecked={enabled}
          disabled={pending}
          className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
        />
        <span>
          <span className="block text-[0.8125rem] font-semibold text-[var(--ink)]">Send clients WhatsApp updates</span>
          <span className="block text-[0.75rem] text-[var(--ink-muted)]">
            When their job changes status, and when a quote needs their approval. Off sends none of these. A client who complains is still told it arrived and how it ended.
          </span>
        </span>
      </label>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)] disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        {result?.ok ? <span role="status" className="text-[0.8125rem] text-[var(--ink-muted)]">Saved.</span> : null}
        {result && !result.ok ? (
          <span role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{result.error ?? "Not saved. Try again."}</span>
        ) : null}
      </div>
    </form>
  );
}

"use client";

import { useActionState } from "react";

import { setClientStatusWhatsAppAction } from "@/app/(app)/settings/notifications/whatsapp/actions";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

/**
 * The org's switch for client WhatsApp updates (ADR-007): status changes and
 * approval requests. It used to depend on whether some staff member had
 * WhatsApp alerts on in their own notification settings.
 */
export function ClientWhatsAppSwitch({ enabled }: { enabled: boolean }) {
  const [result, action, pending] = useActionState(setClientStatusWhatsAppAction, null);

  return (
    <form action={action} className={cardClass}>
      <p className={cardHead}>Updates to clients</p>
      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          This is for the whole business. What each staff member chooses to be told about does not change what clients receive.
        </p>

        <label className="flex items-start gap-2.5 rounded-lg border border-[var(--line)] px-3 py-2">
          <input
            type="checkbox"
            name="clientStatusWhatsApp"
            defaultChecked={enabled}
            disabled={pending}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
          />
          <span className="min-w-0">
            <span className="block text-[0.8125rem] font-medium text-[var(--ink)]">Send clients WhatsApp updates</span>
            <span className="block text-[0.75rem] text-[var(--ink-muted)]">
              When their job moves to a new stage, and when a quote needs their approval. Off sends none of these. A client who complains is still told it arrived and how it ended.
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-50"
          >
            {pending ? "Saving" : "Save client updates"}
          </button>
          {result?.ok ? <span role="status" className="text-[0.8125rem] text-emerald-700 dark:text-emerald-400">Saved.</span> : null}
          {result && !result.ok ? (
            <span role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{result.error ?? "Not saved. Try again."}</span>
          ) : null}
        </div>
      </div>
    </form>
  );
}

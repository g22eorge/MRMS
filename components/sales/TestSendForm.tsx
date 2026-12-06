"use client";

import { useActionState } from "react";

import { sendTestAction } from "@/app/(app)/sales/campaigns/actions";

/** Send the message once to yourself before it goes to customers. */
export function TestSendForm({ campaignId, email }: { campaignId: string; email: boolean }) {
  const [state, action, pending] = useActionState(sendTestAction, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="campaignId" value={campaignId} />
      <label className="block min-w-0 flex-1 sm:max-w-[16rem]">
        <span className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">
          {email ? "Your email address" : "Your phone number"} <span className="text-red-600 dark:text-red-400">*</span>
        </span>
        <input
          name="to"
          required
          type={email ? "email" : "tel"}
          className="w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/40 disabled:opacity-60"
      >
        {pending ? "Sending…" : "Send a test"}
      </button>
      {state ? (
        <p role="status" className={`w-full text-[0.75rem] ${state.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
          {state.ok ? `Test sent to ${state.sentTo}. It is not counted as one of the people.` : state.error}
        </p>
      ) : null}
    </form>
  );
}

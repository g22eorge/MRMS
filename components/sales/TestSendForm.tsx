"use client";

import { useActionState } from "react";

import { sendTestAction } from "@/app/(app)/sales/campaigns/actions";

/** Send the message once to yourself before it goes to customers. */
export function TestSendForm({ campaignId, email }: { campaignId: string; email: boolean }) {
  const [state, action, pending] = useActionState(sendTestAction, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="campaignId" value={campaignId} />
      <span className="text-[0.75rem] font-semibold text-[var(--ink-muted)]">Try it first</span>
      <input
        name="to"
        required
        type={email ? "email" : "tel"}
        aria-label={email ? "Email address for the test" : "Phone number for the test"}
        placeholder={email ? "Your email address" : "Your phone number"}
        className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15 sm:max-w-[16rem]"
      />
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/40 disabled:opacity-60"
      >
        {pending ? "Sending…" : "Send a test"}
      </button>
      {state ? (
        <p role="status" className={`w-full text-[0.75rem] ${state.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>
          {state.ok ? `Test sent to ${state.sentTo}. It is not counted as a contact.` : state.error}
        </p>
      ) : null}
    </form>
  );
}

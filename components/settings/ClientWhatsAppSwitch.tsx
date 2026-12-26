"use client";

import { useActionState, useState } from "react";

import { setClientStatusWhatsAppAction } from "@/app/(app)/settings/notifications/whatsapp/actions";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const tick = "flex items-start gap-2.5 rounded-lg border border-[var(--line)] px-3 py-2";

/**
 * The org's switch for client WhatsApp updates (ADR-007): status changes and
 * approval requests. It used to depend on whether some staff member had
 * WhatsApp alerts on in their own notification settings.
 */
export type ClientUpdateKindOption = { key: string; label: string; note: string; on: boolean };

export function ClientWhatsAppSwitch({ enabled, onlyNeeded, kinds }: { enabled: boolean; onlyNeeded: boolean; kinds: ClientUpdateKindOption[] }) {
  const [short, setShort] = useState(onlyNeeded);
  const [result, action, pending] = useActionState(setClientStatusWhatsAppAction, null);

  return (
    <form action={action} className={cardClass}>
      <p className={cardHead}>Updates to clients</p>
      <div className="space-y-3 px-4 py-3">

        <label className={tick}>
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
              {short ? "Only the messages ticked below." : "When a job moves to a new stage or a quote needs approval."} Replies to complaints are always sent.
            </span>
          </span>
        </label>

        {kinds.length > 0 ? (
          <>
            <label className={tick}>
              <input
                type="checkbox"
                name="onlyNeeded"
                defaultChecked={onlyNeeded}
                onChange={(event) => setShort(event.target.checked)}
                disabled={pending}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
              />
              <span className="min-w-0">
                <span className="block text-[0.8125rem] font-medium text-[var(--ink)]">Send only what a client needs</span>
                <span className="block text-[0.75rem] text-[var(--ink-muted)]">
                  Every other stage stays silent, and nothing is said twice.
                </span>
              </span>
            </label>

            {/* Hidden, not removed: the ticks are kept while every stage is told. */}
            <fieldset hidden={!short} className="space-y-3">
              <legend className="mb-1.5 text-[0.75rem] text-[var(--ink-muted)]">Messages to send</legend>
              {kinds.map((kind) => (
                <label key={kind.key} className={tick}>
                  <input
                    type="checkbox"
                    name={`kind_${kind.key}`}
                    defaultChecked={kind.on}
                    disabled={pending}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                  />
                  <span className="min-w-0">
                    <span className="block text-[0.8125rem] font-medium text-[var(--ink)]">{kind.label}</span>
                    <span className="block text-[0.75rem] text-[var(--ink-muted)]">{kind.note}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          </>
        ) : null}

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

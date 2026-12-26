"use client";

import { useActionState } from "react";

import { connectWhatsAppNumberAction, type ConnectNumberResult } from "@/app/(app)/settings/notifications/whatsapp/actions";
import { SubmitButton } from "@/components/ui/SubmitButton";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field = "w-36 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

/**
 * A new number is saved at Meta but cannot send until it is registered with
 * its PIN. Shown while nothing has gone out, or Meta says it is not registered.
 */
export function WhatsAppConnectPanel({ number }: { number: string }) {
  const [result, action, pending] = useActionState<ConnectNumberResult | null, FormData>(connectWhatsAppNumberAction, null);

  return (
    <div className={cardClass}>
      <p className={cardHead}>Connect {number || "the number"} with Meta</p>
      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Type the number&apos;s 6 digit PIN. For a new number, choose one and keep it safe. Do not open this number in WhatsApp on a phone: that disconnects it.
        </p>
        <form action={action} className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="whatsapp-pin" className={label}>PIN</label>
            <input id="whatsapp-pin" name="pin" type="password" inputMode="numeric" autoComplete="off" pattern="\d{6}" maxLength={6} required className={field} />
          </div>
          <SubmitButton bare disabled={pending} className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-50">
            {pending ? "Connecting" : "Connect number"}
          </SubmitButton>
        </form>
        {result?.ok ? (
          <p role="status" className="text-[0.8125rem] text-emerald-700 dark:text-emerald-400">
            {result.replies ? "Connected. Send a test message below." : "Connected for sending. Replies will not arrive until the Business account ID below is right; save it and connect again."}
          </p>
        ) : null}
        {result && !result.ok ? <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{result.error}</p> : null}
      </div>
    </div>
  );
}

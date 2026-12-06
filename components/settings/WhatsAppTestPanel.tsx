"use client";

import { useActionState, useEffect, useRef } from "react";

import { sendTestWhatsAppAction, type SendTestResult } from "@/app/(app)/settings/notifications/whatsapp/actions";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

interface Props {
  from: string;
  verifiedName: string | null;
}

export function WhatsAppTestPanel({ from, verifiedName }: Props) {
  const [result, action, pending] = useActionState<SendTestResult | null, FormData>(
    sendTestWhatsAppAction,
    null
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (result?.ok) formRef.current?.reset();
  }, [result]);

  return (
    <div className={cardClass}>
      <p className={cardHead}>Send a test message</p>
      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Sends the approved <span className="mono font-semibold text-[var(--ink)]">hello_world</span> message from{" "}
          <span className="font-semibold text-[var(--ink)]">{from}</span>
          {verifiedName ? ` (${verifiedName})` : ""} to a real WhatsApp number, to check the connection works.
        </p>

        <form ref={formRef} action={action} className="space-y-3">
          <div className="max-w-xs">
            <label htmlFor="whatsapp-test-to" className="mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]">
              WhatsApp number to send the test to <span className="text-red-500">*</span>
            </label>
            <input
              id="whatsapp-test-to"
              name="to"
              type="tel"
              required
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]"
            />
          </div>

          <button
            type="submit"
            disabled={pending}
            className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-60"
          >
            {pending ? "Sending" : "Send test message"}
          </button>
        </form>

        {result ? (
          result.ok ? (
            <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-emerald-700 dark:text-emerald-400">
              <p className="text-[0.8125rem] font-semibold">Test message sent</p>
              <p className="mt-0.5 text-[0.75rem] [overflow-wrap:anywhere]">
                From <span className="font-semibold">{result.from}</span> to <span className="font-semibold">{result.to}</span>
              </p>
              <p className="mono mt-1 break-all text-[0.75rem]">
                Message number: {result.messageId}
              </p>
            </div>
          ) : (
            <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-red-700 dark:text-red-400">
              <p className="text-[0.8125rem] font-semibold">The test was not sent</p>
              <p className="mt-0.5 text-[0.75rem] [overflow-wrap:anywhere]">{result.error}</p>
            </div>
          )
        ) : null}
      </div>
    </div>
  );
}

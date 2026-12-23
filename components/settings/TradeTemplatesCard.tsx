"use client";

import { useActionState } from "react";

import { setTradeTemplatesAction } from "@/app/(app)/settings/notifications/whatsapp/actions";
import { TRADE_META_TEMPLATES, tradeMetaPreview } from "@/lib/notifications/trade-meta-templates";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

/**
 * The trade's WhatsApp templates (lib/notifications/trade-meta-templates):
 * what to submit to Meta, and the tick that says Meta approved them.
 */
export function TradeTemplatesCard({ approved }: { approved: boolean }) {
  const [result, action, pending] = useActionState(setTradeTemplatesAction, null);

  return (
    <form action={action} className={cardClass}>
      <p className={cardHead}>Approved messages for your trade</p>
      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          Needed to reach a client who has not written to you in the last 24 hours. Submit each one in Meta as a Utility template in English, with the name shown.
        </p>

        <ul className="space-y-2">
          {TRADE_META_TEMPLATES.map((t) => (
            <li key={t.name} className="rounded-lg border border-[var(--line)] px-3 py-2">
              <p className="text-[0.8125rem] font-medium text-[var(--ink)]">{t.label}</p>
              <p className="mono text-[0.75rem] text-[var(--ink-muted)]">{t.name}</p>
              <pre className="mt-1.5 whitespace-pre-wrap font-sans text-[0.75rem] text-[var(--ink)] [overflow-wrap:anywhere]">{t.body}</pre>
              <p className="mt-1.5 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">Example: {tradeMetaPreview(t).replace(/\n+/g, " ")}</p>
            </li>
          ))}
        </ul>

        <label className="flex items-start gap-2.5 rounded-lg border border-[var(--line)] px-3 py-2">
          <input
            type="checkbox"
            name="tradeWhatsAppTemplates"
            defaultChecked={approved}
            disabled={pending}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
          />
          <span className="min-w-0">
            <span className="block text-[0.8125rem] font-medium text-[var(--ink)]">Meta approved all five</span>
            <span className="block text-[0.75rem] text-[var(--ink-muted)]">Until then, messages go as plain text to clients who wrote in the last 24 hours.</span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-50"
          >
            {pending ? "Saving" : "Save trade messages"}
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

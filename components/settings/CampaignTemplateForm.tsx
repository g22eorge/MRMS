"use client";

import { useActionState } from "react";

import { setCampaignTemplateAction } from "@/app/(app)/settings/notifications/whatsapp/actions";

const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
const cardHead = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";
const field = "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)]";
const label = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

/**
 * The approved template campaigns fall back to. WhatsApp only accepts free
 * text to someone who wrote in the last 24 hours; everyone else needs a
 * template Meta has approved.
 */
export function CampaignTemplateForm({ name, language }: { name: string | null; language: string | null }) {
  const [result, action, pending] = useActionState(setCampaignTemplateAction, null);

  return (
    <form action={action} className={cardClass}>
      <p className={cardHead}>Approved message for campaigns</p>
      <div className="space-y-3 px-4 py-3">
        <p className="text-[0.8125rem] text-[var(--ink-muted)]">
          WhatsApp only lets a business send its own words to someone who wrote in the last 24 hours. For everyone else a
          campaign uses a marketing template you have had approved in Meta. Give it two blanks: the first takes the
          person&apos;s name, the second your message, for example &quot;Hello {"{{1}}"}, {"{{2}}"}&quot;. Until a template is set here,
          those people are not sent the campaign and are listed with the reason.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_10rem]">
          <div>
            <label htmlFor="campaign-template-name" className={label}>Template name, as approved in Meta</label>
            <input id="campaign-template-name" name="campaignWhatsAppTemplate" defaultValue={name ?? ""} autoComplete="off" disabled={pending} className={field} />
          </div>
          <div>
            <label htmlFor="campaign-template-language" className={label}>Language code</label>
            <input id="campaign-template-language" name="campaignWhatsAppTemplateLanguage" defaultValue={language ?? "en"} autoComplete="off" disabled={pending} className={field} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="btn-premium rounded-lg px-4 py-2 text-[0.8125rem] font-semibold disabled:opacity-50"
          >
            {pending ? "Saving" : "Save campaign message"}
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

"use client";

import { useActionState } from "react";

import { setCampaignTemplateAction } from "@/app/(app)/settings/notifications/whatsapp/actions";

const field = "w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";

/**
 * The approved template campaigns fall back to. WhatsApp only accepts free
 * text to someone who wrote in the last 24 hours; everyone else needs a
 * template Meta has approved.
 */
export function CampaignTemplateForm({ name, language }: { name: string | null; language: string | null }) {
  const [result, action, pending] = useActionState(setCampaignTemplateAction, null);

  return (
    <form action={action} className="dc-card space-y-3 p-5">
      <div>
        <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Campaign template</p>
        <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
          WhatsApp only lets a business send its own words to someone who wrote in the last 24 hours. For everyone else a
          campaign uses a marketing template you have had approved in Meta. Give it two blanks: the first takes the
          person&apos;s name, the second your message, for example &quot;Hello {"{{1}}"}, {"{{2}}"}&quot;. Until a template is set here,
          those people are not sent the campaign and are listed with the reason.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Template name</span>
          <input name="campaignWhatsAppTemplate" defaultValue={name ?? ""} placeholder="shop_offer" autoComplete="off" disabled={pending} className={field} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-[var(--ink-muted)]">Language</span>
          <input name="campaignWhatsAppTemplateLanguage" defaultValue={language ?? "en"} placeholder="en" autoComplete="off" disabled={pending} className={field} />
        </label>
      </div>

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

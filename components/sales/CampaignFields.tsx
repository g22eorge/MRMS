"use client";

import { useState } from "react";
import type { CampaignType } from "@prisma/client";

import { EXAMPLE_NAME, messageNotes } from "@/lib/campaigns/message-notes";
import { CAMPAIGN_TYPE_LABEL, personalised } from "@/lib/campaigns/rules";

const TYPES: CampaignType[] = ["EMAIL", "SMS", "CALL", "WHATSAPP"];

const field =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none transition placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";

const label = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";

/** The fields a campaign is written in, with the message as one person will read it. */
export function CampaignFields({
  defaults,
}: {
  defaults?: { name: string; type: CampaignType; subject: string | null; body: string; scheduledAt: string };
}) {
  const [type, setType] = useState<CampaignType>(defaults?.type ?? "EMAIL");
  const [body, setBody] = useState(defaults?.body ?? "");
  const notes = messageNotes(type, body);

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block min-w-0">
        <span className={label}>Campaign name <span className="text-red-600 dark:text-red-400">*</span></span>
        <input name="name" required defaultValue={defaults?.name} className={field} />
      </label>
      <label className="block min-w-0">
        <span className={label}>Send by</span>
        <select name="type" value={type} onChange={(e) => setType(e.target.value as CampaignType)} className={field}>
          {TYPES.map((t) => <option key={t} value={t}>{CAMPAIGN_TYPE_LABEL[t]}</option>)}
        </select>
      </label>
      {type === "EMAIL" ? (
        <label className="block min-w-0">
          <span className={label}>Subject of the email</span>
          <input name="subject" defaultValue={defaults?.subject ?? ""} className={field} />
        </label>
      ) : null}
      {type !== "CALL" ? (
        <label className="block min-w-0">
          <span className={label}>Send time (leave empty to send it yourself)</span>
          <input name="scheduledAt" type="datetime-local" defaultValue={defaults?.scheduledAt} className={field} />
        </label>
      ) : null}
      <label className="block min-w-0 sm:col-span-2">
        <span className={label}>{type === "CALL" ? "What to say" : "Message"} <span className="text-red-600 dark:text-red-400">*</span></span>
        <textarea
          name="body"
          required
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className={field}
        />
      </label>
      <p className="text-[0.75rem] text-[var(--ink-muted)] sm:col-span-2">Type {"{name}"} where the person&apos;s name goes.</p>
      {type === "CALL" ? <p className="text-[0.75rem] text-[var(--ink-muted)] sm:col-span-2">Nothing is sent: you get a list to call.</p> : null}
      {body.trim() ? (
        <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)]/50 px-3 py-2 sm:col-span-2" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[0.75rem] font-medium text-[var(--ink-muted)]">As {EXAMPLE_NAME} will read it</p>
            {notes.length ? <p className="text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{notes.length}</p> : null}
          </div>
          <p className="mt-0.5 whitespace-pre-wrap text-[0.8125rem] text-[var(--ink)] [overflow-wrap:anywhere]">{personalised(body, EXAMPLE_NAME)}</p>
          {notes.warnings.length > 0 ? (
            <ul className="mt-1.5 space-y-0.5 text-[0.75rem] text-[var(--ink-muted)]">
              {notes.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

"use client";

import { useState } from "react";
import type { CampaignType } from "@prisma/client";

import { EXAMPLE_NAME, messageNotes } from "@/lib/campaigns/message-notes";
import { CAMPAIGN_TYPE_LABEL, personalised } from "@/lib/campaigns/rules";

const TYPES: CampaignType[] = ["EMAIL", "SMS", "CALL", "WHATSAPP"];

const field =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] outline-none transition placeholder:text-[var(--ink-muted)]/60 focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";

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
    <div className="grid gap-2 sm:grid-cols-2">
      <input name="name" required defaultValue={defaults?.name} placeholder="Campaign name *" aria-label="Campaign name" className={field} />
      <select name="type" aria-label="Type" value={type} onChange={(e) => setType(e.target.value as CampaignType)} className={field}>
        {TYPES.map((t) => <option key={t} value={t}>{CAMPAIGN_TYPE_LABEL[t]}</option>)}
      </select>
      {type === "EMAIL" ? (
        <input name="subject" defaultValue={defaults?.subject ?? ""} placeholder="Subject" aria-label="Subject" className={field} />
      ) : null}
      {type !== "CALL" ? (
        <label className="flex min-w-0 items-center gap-2 text-[0.75rem] text-[var(--ink-muted)]">
          <span className="shrink-0">Send at</span>
          <input name="scheduledAt" type="datetime-local" defaultValue={defaults?.scheduledAt} aria-label="Send at (optional)" className={field} />
        </label>
      ) : null}
      <textarea
        name="body"
        required
        rows={3}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder="Message *"
        aria-label="Message"
        className={`${field} sm:col-span-2`}
      />
      <p className="text-[0.75rem] text-[var(--ink-muted)] sm:col-span-2">Type {"{name}"} where the person&apos;s name goes.</p>
      {body.trim() ? (
        <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)]/50 px-3 py-2 sm:col-span-2" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-[0.6875rem] font-bold text-[var(--ink-muted)]/70">As {EXAMPLE_NAME} will read it</p>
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

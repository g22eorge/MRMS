"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { addAudienceAction, countAudienceAction, findPeopleAction } from "@/app/(app)/sales/campaigns/actions";
import type { PersonFound } from "@/lib/campaigns/audience";
import { AUDIENCE_MONTHS, LEAD_SOURCES, LEAD_SOURCE_LABEL, LEAD_STAGE_LABEL } from "@/lib/campaigns/audience-rules";
import { OPEN_LEAD_STATUSES } from "@/lib/leads/score";

type Kind = "leads" | "clients" | "hand";
type Count = { count: number; label: string } | { error: string } | null;

const field =
  "min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1.5 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const KIND_LABEL: Record<Kind, string> = { leads: "Leads", clients: "Clients", hand: "Pick by hand" };

/**
 * Choose who a campaign goes to, and see how many people that is before
 * adding them. People already on the campaign, and people who asked not to
 * get offers, are never counted or added.
 */
export function AudiencePicker({ campaignId }: { campaignId: string }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [kind, setKind] = useState<Kind>("clients");
  const [pick, setPick] = useState("recent");
  const [count, setCount] = useState<Count>(null);
  const [counting, startCount] = useTransition();
  const [adding, startAdd] = useTransition();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<PersonFound[] | null>(null);
  const [picked, setPicked] = useState<PersonFound[]>([]);
  // Only the newest answer is shown: an older count must not replace it.
  const asked = useRef(0);

  function recount() {
    const form = formRef.current;
    if (!form) return;
    const ticket = (asked.current += 1);
    const data = new FormData(form);
    startCount(async () => {
      const result = await countAudienceAction(data);
      if (asked.current === ticket) setCount(result);
    });
  }

  // Count again whenever the choice changes, once the fields have redrawn.
  useEffect(() => {
    if (kind === "hand") return;
    const timer = setTimeout(recount, 0);
    return () => clearTimeout(timer);
  }, [kind, pick]);

  useEffect(() => {
    if (kind !== "hand" || query.trim().length < 2) return;
    const timer = setTimeout(async () => setFound(await findPeopleAction(campaignId, query)), 250);
    return () => clearTimeout(timer);
  }, [kind, query, campaignId]);

  const isPicked = (p: PersonFound) => picked.some((x) => x.id === p.id && x.kind === p.kind);
  const toggle = (p: PersonFound) => setPicked((list) => (isPicked(p) ? list.filter((x) => !(x.id === p.id && x.kind === p.kind)) : [...list, p]));

  const total = kind === "hand" ? picked.length : count && "count" in count ? count.count : null;
  const shownFound = query.trim().length < 2 ? null : found;

  return (
    <form
      ref={formRef}
      action={(data) => startAdd(() => addAudienceAction(data))}
      onChange={() => { if (kind !== "hand") recount(); }}
      className="space-y-2.5 p-4"
    >
      <input type="hidden" name="campaignId" value={campaignId} />
      <input type="hidden" name="kind" value={kind} />

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[0.75rem] font-medium text-[var(--ink-muted)]">Add people from</span>
        <div className="flex overflow-hidden rounded-lg border border-[var(--line)]" role="group" aria-label="Who to add">
          {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => { setKind(k); setCount(null); }}
              className={`px-3 py-1.5 text-[0.8125rem] font-semibold transition ${kind === k ? "bg-[var(--accent)] text-black" : "bg-[var(--panel-strong)] text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
            >
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      </div>

      {kind === "clients" ? (
        <div className="flex flex-wrap items-center gap-2">
          <select name="pick" aria-label="Which clients" value={pick} onChange={(e) => setPick(e.target.value)} className={field}>
            <option value="recent">Came in recently</option>
            <option value="quiet">Not seen for a while</option>
            <option value="happy">Rated a job 4 or 5</option>
            <option value="all">All clients</option>
          </select>
          {pick === "recent" || pick === "quiet" ? (
            <select name="months" aria-label="How long" defaultValue="6" className={field}>
              {AUDIENCE_MONTHS.map((m) => (
                <option key={m} value={m}>{pick === "recent" ? `in the last ${m} months` : `for ${m} months or more`}</option>
              ))}
            </select>
          ) : null}
        </div>
      ) : null}

      {kind === "leads" ? (
        <div className="flex flex-wrap items-center gap-2">
          <select name="interest" aria-label="How warm" defaultValue="" className={field}>
            <option value="">Hot, warm and cold</option>
            <option value="Hot">Hot only</option>
            <option value="Warm">Warm only</option>
            <option value="Cold">Cold only</option>
          </select>
          <select name="stage" aria-label="Stage" defaultValue="" className={field}>
            <option value="">Any open stage</option>
            {OPEN_LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STAGE_LABEL[s]}</option>)}
          </select>
          <select name="source" aria-label="Where they came from" defaultValue="" className={field}>
            <option value="">From anywhere</option>
            {LEAD_SOURCES.map((s) => <option key={s} value={s}>{LEAD_SOURCE_LABEL[s]}</option>)}
          </select>
        </div>
      ) : null}

      {kind === "hand" ? (
        <div className="space-y-2">
          <label className="block w-full sm:max-w-[22rem]">
            <span className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Name or phone number of a client or lead</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
              className={`${field} w-full`}
            />
          </label>
          {shownFound ? (
            shownFound.length === 0 ? (
              <p className="text-[0.75rem] text-[var(--ink-muted)]">Nobody by that name or number.</p>
            ) : (
              <ul className="max-h-56 divide-y divide-[var(--line)] overflow-auto rounded-lg border border-[var(--line)]">
                {shownFound.map((p) => (
                  <li key={`${p.kind}-${p.id}`}>
                    <label className={`flex items-center gap-2.5 px-3 py-2 text-[0.8125rem] ${p.note ? "opacity-60" : "cursor-pointer hover:bg-[var(--panel-strong)]/60"}`}>
                      <input type="checkbox" checked={isPicked(p)} disabled={Boolean(p.note)} onChange={() => toggle(p)} className="h-4 w-4 accent-[var(--accent)]" />
                      <span className="min-w-0 flex-1 truncate font-semibold text-[var(--ink)]">{p.name}</span>
                      <span className="shrink-0 text-[0.75rem] text-[var(--ink-muted)]">
                        {p.phone}, {p.kind === "lead" ? "lead" : "client"}{p.note === "added" ? ", already added" : p.note === "opted out" ? ", asked not to get offers" : ""}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )
          ) : null}
          {picked.length > 0 ? (
            <p className="text-[0.75rem] text-[var(--ink-muted)]">
              Picked: {picked.map((p) => p.name).join(", ")}
            </p>
          ) : null}
          {picked.map((p) => <input key={`${p.kind}-${p.id}`} type="hidden" name={p.kind === "lead" ? "leadId" : "clientId"} value={p.id} />)}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="submit"
          disabled={adding || counting || !total}
          className="btn-premium rounded-lg px-3.5 py-1.5 text-[0.8125rem] font-semibold disabled:opacity-50"
        >
          {adding ? "Adding…" : total ? `Add ${total} ${total === 1 ? "person" : "people"}` : "Add"}
        </button>
        <p className="text-[0.75rem] text-[var(--ink-muted)]" role="status">
          {kind === "hand"
            ? picked.length === 0 ? "Tick the people to add." : ""
            : counting || !count
              ? "Counting…"
              : "error" in count
                ? count.error
                : count.count === 0
                  ? `${count.label}: nobody new to add.`
                  : `${count.label}. People already on this campaign, or who asked not to get offers, are left out.`}
        </p>
      </div>
    </form>
  );
}

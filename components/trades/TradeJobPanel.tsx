"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";

import { useState } from "react";

import { recordInsurerApprovalAction, setAppointmentAction, setPassThroughCostsAction, setStageCheckAction } from "@/app/(app)/jobs/[id]/trade-actions";

/**
 * The trade's own tools on a job (trade workspaces): the checklist at its
 * stage, the deposit reminder, the client's approval link, a repeat order and
 * Each one leads into a part Duukar already has: the job's payments, its
 * stages, a new job for the same client.
 */
export type TradeJobPanelProps = {
  jobId: string;
  stageLabel: string | null;
  checklist: { stageKey: string; items: { label: string; done: boolean }[] } | null;
  canTick: boolean;
  deposit: { due: boolean; href: string } | null;
  approval: { stageLabel: string; nextLabel: string; link: string } | null;
  repeatHref: string | null;
  /** Costs paid for the client and passed on at cost, with the bill they sit in. */
  passThrough: { rows: { label: string; amount: number }[]; canEdit: boolean; billShown: string | null; costsShown: string } | null;
  /** A booked appointment (a fitting): its word, when it is, and the input's value. */
  appointment: { label: string; shown: string | null; value: string } | null;
  /** A field visit planned from this job, linked to it (Field module on). */
  siteVisit: { label: string; href: string; planned: number } | null;
  /**
   * An insurance job (garage): record the insurer's approval while the job
   * waits for it, and print the claim pack for the insurer.
   */
  insurer: {
    waiting: boolean;
    canRecord: boolean;
    insurer: string;
    reference: string;
    recorded: { line: string } | null;
    packHref: string;
  } | null;
  /** Earlier jobs for the same plate or serial, whoever brought them in. */
  history: { label: string; jobs: { href: string; jobNumber: string; when: string }[] } | null;
};

const card = "rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3";

export function TradeJobPanel(p: TradeJobPanelProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const anything = p.checklist || p.deposit?.due || p.approval || p.repeatHref || p.siteVisit || p.appointment || p.passThrough || p.insurer || (p.history && p.history.jobs.length > 0);

  const [insurerName, setInsurerName] = useState(p.insurer?.insurer ?? "");
  const [insurerRef, setInsurerRef] = useState(p.insurer?.reference ?? "");
  const [insurerAmount, setInsurerAmount] = useState("");
  const recordInsurer = () =>
    start(async () => {
      const result = await recordInsurerApprovalAction(p.jobId, { insurer: insurerName, reference: insurerRef, amount: insurerAmount || null })
        .catch(() => ({ ok: false, error: "Could not save. Try again." }));
      if (result.ok) {
        toast.success("Insurer approval recorded and the job moved on");
        router.refresh();
      } else toast.error(result.error ?? "Could not save.");
    });

  const [when, setWhen] = useState(p.appointment?.value ?? "");
  const book = (value: string | null) =>
    start(async () => {
      const result = await setAppointmentAction(p.jobId, value).catch(() => ({ ok: false, error: "Could not save. Try again." }));
      if (result.ok) {
        toast.success(value ? "Booked, and the client has been told" : "Cleared");
        router.refresh();
      } else toast.error(result.error ?? "Could not save.");
    });

  const blankCosts = Array.from({ length: 4 }, () => ({ label: "", amount: "" }));
  const [costs, setCosts] = useState<{ label: string; amount: string }[]>(() => [
    ...(p.passThrough?.rows ?? []).map((r) => ({ label: r.label, amount: String(r.amount) })),
    ...blankCosts,
  ].slice(0, Math.max(4, (p.passThrough?.rows.length ?? 0) + 2)));
  const saveCosts = () =>
    start(async () => {
      const rows = costs.filter((c) => c.label.trim() && Number(c.amount) > 0).map((c) => ({ label: c.label, amount: Number(c.amount) }));
      const result = await setPassThroughCostsAction(p.jobId, rows).catch(() => ({ ok: false, error: "Could not save. Try again." }));
      if (result.ok) {
        toast.success("Costs saved and the bill updated");
        router.refresh();
      } else toast.error(result.error ?? "Could not save.");
    });

  // A tick shows at once and stays while it saves; a refused save takes it back.
  const [ticked, showTick] = useOptimistic(
    p.checklist?.items.filter((i) => i.done).map((i) => i.label) ?? [],
    (now: string[], change: { item: string; checked: boolean }) =>
      change.checked ? [...now.filter((l) => l !== change.item), change.item] : now.filter((l) => l !== change.item),
  );
  const tick = (item: string, checked: boolean) =>
    start(async () => {
      showTick({ item, checked });
      const result = await setStageCheckAction(p.jobId, p.checklist!.stageKey, item, checked).catch(() => ({ ok: false, error: "Could not save. Try again." }));
      if (result.ok) router.refresh();
      else toast.error(result.error ?? "Could not save.");
    });

  if (!anything) return null;

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {p.checklist ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">
            {p.stageLabel ? `${p.stageLabel} checklist` : "Checklist"} · {p.checklist.items.filter((i) => ticked.includes(i.label)).length} of {p.checklist.items.length}
          </p>
          <ul className="mt-2 space-y-1.5">
            {p.checklist.items.map((item) => (
              <li key={item.label}>
                <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={ticked.includes(item.label)}
                    disabled={!p.canTick || pending}
                    onChange={(e) => tick(item.label, e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  <span className={ticked.includes(item.label) ? "text-[var(--ink-muted)] line-through" : ""}>{item.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {p.deposit?.due ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Deposit</p>
          <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">No deposit taken yet. Set the price, then take a deposit. It is recorded on the job&apos;s invoice, so the balance and reports count it.</p>
          <Link href={p.deposit.href} className="mt-2 inline-flex text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">Take a deposit</Link>
        </div>
      ) : null}

      {p.approval ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Waiting for the client</p>
          <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">
            The client can give their approval from their status link, and the job moves on to {p.approval.nextLabel} by itself. They see the photos you mark for the client and the price of the quotation you sent.
          </p>
          <p className="mt-1 break-all text-[0.75rem] text-[var(--ink-muted)]">{p.approval.link}</p>
        </div>
      ) : null}

      {p.insurer ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Insurance</p>
          {p.insurer.recorded ? (
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">{p.insurer.recorded.line}</p>
          ) : p.insurer.waiting ? (
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">When the insurer approves the work, record their answer here and the job moves on, as it does when the owner approves.</p>
          ) : (
            <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">Print the claim pack for the insurer: the vehicle, the assessment, the quotation and the photos marked for the client.</p>
          )}
          {p.insurer.waiting && p.insurer.canRecord && !p.insurer.recorded ? (
            <div className="mt-2 grid gap-1.5">
              <input value={insurerName} onChange={(e) => setInsurerName(e.target.value)} placeholder="Insurer" aria-label="Insurer" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.8125rem] text-[var(--ink)]" />
              <input value={insurerRef} onChange={(e) => setInsurerRef(e.target.value)} placeholder="Insurer reference or claim number" aria-label="Insurer reference" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.8125rem] text-[var(--ink)]" />
              <input value={insurerAmount} onChange={(e) => setInsurerAmount(e.target.value)} inputMode="decimal" placeholder="Amount approved (optional)" aria-label="Amount approved" className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.8125rem] text-[var(--ink)]" />
              <button type="button" disabled={pending || !insurerName.trim() || !insurerRef.trim()} onClick={recordInsurer} className="justify-self-start rounded-lg bg-[var(--accent)] px-3 py-1 text-[0.75rem] font-bold text-black disabled:opacity-60">
                Record approval
              </button>
            </div>
          ) : null}
          <Link href={p.insurer.packHref} className="mt-2 inline-flex text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">Open the claim pack</Link>
        </div>
      ) : null}

      {p.history && p.history.jobs.length > 0 ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">{p.history.label}</p>
          <ul className="mt-2 space-y-1 text-[0.8125rem]">
            {p.history.jobs.map((j) => (
              <li key={j.href}>
                <Link href={j.href} className="font-semibold text-[var(--accent)] hover:underline">{j.jobNumber}</Link>
                <span className="text-[var(--ink-muted)]"> · {j.when}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {p.passThrough ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Costs paid for the client</p>
          <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">
            Duty, taxes and charges you pay for the client go on the invoice at cost, with no VAT. Saving adds them to the bill{p.passThrough.billShown ? ` (now ${p.passThrough.billShown}, of which ${p.passThrough.costsShown} is passed on)` : ""}.
          </p>
          <div className="mt-2 space-y-1.5">
            {costs.map((c, i) => (
              <div key={i} className="grid grid-cols-[1fr_7rem] gap-2">
                <input
                  value={c.label}
                  disabled={!p.passThrough!.canEdit || pending}
                  onChange={(e) => setCosts((rows) => rows.map((r, j) => (j === i ? { ...r, label: e.target.value } : r)))}
                  placeholder={i === 0 ? "Import duty" : "Cost"}
                  aria-label={`Cost ${i + 1}`}
                  className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.8125rem] text-[var(--ink)]"
                />
                <input
                  value={c.amount}
                  inputMode="decimal"
                  disabled={!p.passThrough!.canEdit || pending}
                  onChange={(e) => setCosts((rows) => rows.map((r, j) => (j === i ? { ...r, amount: e.target.value } : r)))}
                  placeholder="0"
                  aria-label={`Amount of cost ${i + 1}`}
                  className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-right text-[0.8125rem] tabular-nums text-[var(--ink)]"
                />
              </div>
            ))}
          </div>
          {p.passThrough.canEdit ? (
            <button type="button" disabled={pending} onClick={saveCosts} className="mt-2 rounded-lg bg-[var(--accent)] px-3 py-1 text-[0.75rem] font-bold text-black disabled:opacity-60">
              Save costs
            </button>
          ) : null}
        </div>
      ) : null}

      {p.appointment ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">{p.appointment.label.charAt(0).toUpperCase() + p.appointment.label.slice(1)}</p>
          <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">{p.appointment.shown ? `Booked for ${p.appointment.shown}.` : "Not booked yet."}</p>
          {p.canTick ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="datetime-local"
                value={when}
                onChange={(e) => setWhen(e.target.value)}
                aria-label={`${p.appointment.label} date and time`}
                className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.8125rem] text-[var(--ink)]"
              />
              <button type="button" disabled={pending || !when} onClick={() => book(when)} className="rounded-lg bg-[var(--accent)] px-3 py-1 text-[0.75rem] font-bold text-black disabled:opacity-60">
                {p.appointment.shown ? "Change" : "Book"}
              </button>
              {p.appointment.shown ? (
                <button type="button" disabled={pending} onClick={() => book(null)} className="rounded-lg border border-[var(--line)] px-3 py-1 text-[0.75rem] font-semibold text-[var(--ink)] disabled:opacity-60">
                  Clear
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {p.siteVisit ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Visits</p>
          <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">
            {p.siteVisit.planned > 0 ? `${p.siteVisit.planned} planned for this job. ` : ""}The visit is linked to this job, with the address from its booking.
          </p>
          <Link href={p.siteVisit.href} className="mt-2 inline-flex text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">{p.siteVisit.label}</Link>
        </div>
      ) : null}

      {p.repeatHref ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">Same again</p>
          <p className="mt-1 text-[0.8125rem] text-[var(--ink)]">Start a new job for this client with these answers filled in.</p>
          <Link href={p.repeatHref} className="mt-2 inline-flex text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">Repeat this order</Link>
        </div>
      ) : null}
    </div>
  );
}

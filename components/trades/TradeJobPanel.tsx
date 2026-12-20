"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { setStageCheckAction } from "@/app/(app)/jobs/[id]/trade-actions";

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
  approval: { stageLabel: string; link: string | null } | null;
  repeatHref: string | null;
  /** Earlier jobs for the same plate or serial, whoever brought them in. */
  history: { label: string; jobs: { href: string; jobNumber: string; when: string }[] } | null;
};

const card = "rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3";

export function TradeJobPanel(p: TradeJobPanelProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const anything = p.checklist || p.deposit?.due || p.approval || p.repeatHref || (p.history && p.history.jobs.length > 0);
  if (!anything) return null;

  const tick = (item: string, checked: boolean) =>
    start(async () => {
      const result = await setStageCheckAction(p.jobId, p.checklist!.stageKey, item, checked).catch(() => ({ ok: false, error: "Could not save. Try again." }));
      if (result.ok) router.refresh();
      else toast.error(result.error ?? "Could not save.");
    });

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {p.checklist ? (
        <div className={card}>
          <p className="text-[0.75rem] font-bold text-[var(--ink-muted)]">
            {p.stageLabel ? `${p.stageLabel} checklist` : "Checklist"} · {p.checklist.items.filter((i) => i.done).length} of {p.checklist.items.length}
          </p>
          <ul className="mt-2 space-y-1.5">
            {p.checklist.items.map((item) => (
              <li key={item.label}>
                <label className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={item.done}
                    disabled={!p.canTick || pending}
                    onChange={(e) => tick(item.label, e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  <span className={item.done ? "text-[var(--ink-muted)] line-through" : ""}>{item.label}</span>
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
            The client can approve the {p.approval.stageLabel.toLowerCase()} from their status link, and the job moves on by itself.
          </p>
          {p.approval.link ? (
            <p className="mt-1 break-all text-[0.75rem] text-[var(--ink-muted)]">{p.approval.link}</p>
          ) : (
            <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Tracking links are switched off for this business, so the client approves through you.</p>
          )}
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

"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { quickStatusAction } from "@/app/(app)/jobs/quick-status-actions";
import { closeRowMenus } from "@/components/shared/RowActionsMenu";

/**
 * A row's one-click next step ("Start diagnosis", "Mark ready", "Collected").
 * The server re-checks the move and runs the job page's own status change;
 * the result comes back as a toast and the list refreshes in place.
 */
export function QuickStatusButton({
  jobId,
  jobNumber,
  from,
  to,
  label,
  toStage,
  variant = "menu",
}: {
  jobId: string;
  jobNumber: string;
  from: string;
  to: string;
  label: string;
  /** The trade stage the move lands on, for a business with stages. */
  toStage?: string;
  /** "menu": first entry of the desktop row menu. "card": the phone list. */
  variant?: "menu" | "card";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      const result = await quickStatusAction(jobId, from, to, toStage).catch(() => ({ ok: false as const, error: "Couldn't update the job. Try again." }));
      if (result.ok) {
        toast.success(`${jobNumber}: ${result.done}`);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });

  const arrow = (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );

  if (variant === "menu") {
    // Was a button floating beside the menu on hover, drawn over the row's
    // Outside repair cost (design review AA1e).
    return (
      <button
        type="button"
        onClick={() => { closeRowMenus(); run(); }}
        disabled={pending}
        aria-label={`${label}: ${jobNumber}`}
        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-[var(--accent)] transition hover:bg-[var(--panel-strong)] disabled:cursor-progress disabled:opacity-60"
      >
        <span className="flex h-5 w-5 shrink-0 items-center justify-center opacity-80">{arrow}</span>
        <span className="min-w-0 flex-1">{pending ? "Saving…" : label}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={run}
      disabled={pending}
      aria-label={`${label}: ${jobNumber}`}
      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)]/12 px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--accent)] transition active:bg-[var(--accent)]/20 disabled:opacity-60"
    >
      {pending ? "Saving…" : label}
      {pending ? null : arrow}
    </button>
  );
}

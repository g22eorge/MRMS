"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { quickStatusAction } from "@/app/(app)/jobs/quick-status-actions";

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
  variant = "row",
}: {
  jobId: string;
  jobNumber: string;
  from: string;
  to: string;
  label: string;
  /** "row": the desktop table, shown on hover. "card": the phone list. */
  variant?: "row" | "card";
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      const result = await quickStatusAction(jobId, from, to).catch(() => ({ ok: false as const, error: "Couldn't update the job. Try again." }));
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

  return (
    <button
      type="button"
      onClick={run}
      disabled={pending}
      aria-label={`${label}: ${jobNumber}`}
      className={
        variant === "card"
          ? "inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)]/12 px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--accent)] transition active:bg-[var(--accent)]/20 disabled:opacity-60"
          // Hidden until the row is hovered or the button is focused, so the
          // table stays calm; keyboard users still reach it with Tab.
          : "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 py-1.5 text-[0.75rem] font-semibold text-[var(--ink)] shadow-[0_0_0_6px_var(--panel)] opacity-0 transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)] focus-visible:opacity-100 group-hover/row:opacity-100 disabled:opacity-60"
      }
    >
      {pending ? "Saving…" : label}
      {pending ? null : arrow}
    </button>
  );
}

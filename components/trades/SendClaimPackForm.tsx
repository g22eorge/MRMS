"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { sendClaimPackAction } from "@/app/(app)/jobs/[id]/trade-actions";

/**
 * Email the claim pack to the insurer from the claim pack page (a garage's
 * insurance job). The address is typed here; the quotation's PDF goes with it.
 */
export function SendClaimPackForm({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [to, setTo] = useState("");
  const [pending, start] = useTransition();

  function send() {
    start(async () => {
      const result = await sendClaimPackAction(jobId, to);
      if (result.ok) {
        toast.success(`Claim pack sent to ${to.trim()}`);
        setTo("");
        router.refresh();
      } else toast.error(result.error ?? "The claim pack did not send.");
    });
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <input
        type="email"
        required
        value={to}
        onChange={(e) => setTo(e.target.value)}
        placeholder="Insurer's email"
        aria-label="Insurer's email"
        maxLength={200}
        className="h-9 w-56 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-[0.8125rem] text-[var(--ink)]"
      />
      <button
        type="submit"
        disabled={pending || !to.trim()}
        className="h-9 rounded-lg bg-[var(--accent)] px-3 text-[0.8125rem] font-bold text-black disabled:opacity-60"
      >
        {pending ? "Sending" : "Email to insurer"}
      </button>
    </form>
  );
}

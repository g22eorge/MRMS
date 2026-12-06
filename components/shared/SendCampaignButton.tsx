"use client";

import { useState } from "react";
import { useConfirm } from "@/components/shared/useConfirm";

interface SendResult {
  sent: number;
  skipped: number;
  failed: number;
  errors: string[];
}

export function SendCampaignButton({ campaignId, pendingCount }: { campaignId: string; pendingCount: number }) {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [result, setResult] = useState<SendResult | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [ask, confirmDialog] = useConfirm();

  if (pendingCount === 0) return null;

  async function handleSend() {
    if (state === "loading") return;
    if (!(await ask({ title: "Send this campaign?", description: `It goes to ${pendingCount} ${pendingCount === 1 ? "person" : "people"} who have not had it yet.`, confirmLabel: "Send" }))) return;
    setState("loading");
    setResult(null);
    setErrMsg(null);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/send`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setErrMsg(data.error ?? "Send failed");
        setState("error");
        return;
      }
      setResult(data as SendResult);
      setState("done");
      // Reload to show the new statuses, unless there are reasons to read first.
      if (!(data as SendResult).errors?.length) setTimeout(() => window.location.reload(), 1200);
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Network error");
      setState("error");
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        onClick={handleSend}
        disabled={state === "loading"}
        className="btn-premium rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-60"
      >
        {state === "loading" ? "Sending…" : (
          <span className="inline-flex items-center gap-1.5">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
            {`Send to ${pendingCount} ${pendingCount === 1 ? "person" : "people"}`}
          </span>
        )}
      </button>
      {state === "done" && result && (
        <div className="text-xs" role="status">
          <p className="text-emerald-700 dark:text-emerald-400">
            Sent {result.sent}{result.skipped + result.failed > 0 ? ` · Not sent ${result.skipped + result.failed}` : ""}
          </p>
          {result.errors.length > 0 ? (
            <>
              <ul className="mt-1 space-y-0.5 text-[var(--ink-muted)]">
                {result.errors.map((reason) => <li key={reason}>{reason}</li>)}
              </ul>
              <button type="button" onClick={() => window.location.reload()} className="mt-1 font-semibold text-[var(--accent)]">
                Refresh the list
              </button>
            </>
          ) : null}
        </div>
      )}
      {state === "error" && errMsg && (
        <p className="text-xs text-red-600">✕ {errMsg}</p>
      )}
      {confirmDialog}
    </div>
  );
}

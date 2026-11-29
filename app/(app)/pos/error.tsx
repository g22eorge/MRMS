"use client";

import { useReloadIfStaleDeploy } from "@/components/page-state/stale-deploy";

export default function PosError({ error, reset }: { error: Error; reset: () => void }) {
  // A page from before a deploy reloads onto the new build instead of erroring.
  useReloadIfStaleDeploy(error);
  const digest = (error as Error & { digest?: string }).digest;

  return (
    <div className="dc-card p-5">
      <p className="text-[0.75rem] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">Point of Sale Error</p>
      <h2 className="mt-1 text-lg font-semibold text-[var(--ink)]">Could not load the POS page</h2>
      <p className="mt-1 text-sm text-[var(--ink-muted)]">
        Please retry. If this keeps happening, refresh the page or contact support
        {digest ? <> with code: <code className="mono text-xs">{digest}</code></> : null}.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          onClick={reset}
          className="btn-premium rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
        >
          Retry
        </button>
        <a
          href="/dashboard"
          className="btn-premium-secondary rounded-lg px-4 py-2.5 text-sm font-semibold"
        >
          Back to dashboard
        </a>
      </div>
    </div>
  );
}

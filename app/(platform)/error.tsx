"use client";

import { useReloadIfStaleDeploy } from "@/components/page-state/stale-deploy";
import { useReportCrash } from "@/lib/client-crash";
import { Button } from "@/components/ui/Button";

export default function PlatformError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // A page from before a deploy reloads onto the new build instead of erroring.
  useReloadIfStaleDeploy(error);
  useReportCrash(error);
  return (
    <div role="alert" className="space-y-3 rounded-xl border border-red-400/30 bg-red-500/10 p-4">
      <p className="text-[0.875rem] font-semibold text-red-700 dark:text-red-400">This page could not be opened.</p>
      <p className="mono break-all text-[0.75rem] text-red-700 dark:text-red-400">{error.message}</p>
      {error.digest ? <p className="text-[0.75rem] text-red-700 dark:text-red-400">Reference: {error.digest}</p> : null}
      <Button variant="secondary" size="sm" onClick={reset}>Try again</Button>
    </div>
  );
}

"use client";

import { PageErrorState } from "@/components/page-state";

export default function PosError({ error, reset }: { error: Error; reset: () => void }) {
  const digest = (error as Error & { digest?: string }).digest;

  return <PageErrorState eyebrow="Point of Sale Error" title="Could not load the POS page" digest={digest} onRetry={reset} error={error} />;
}

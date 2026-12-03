"use client";

import { PageErrorState } from "@/components/page-state";

export default function SalesError({ error, reset }: { error: Error; reset: () => void }) {
  const digest = (error as Error & { digest?: string }).digest;

  return <PageErrorState eyebrow="Sales Error" title="Could not load this sales page" digest={digest} onRetry={reset} error={error} />;
}

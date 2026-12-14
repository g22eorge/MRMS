"use client";

import { useReloadIfStaleDeploy } from "./stale-deploy";

import Link from "next/link";

import { useReportCrash } from "@/lib/client-crash";

import { PageStatePanel } from "./PageStatePanel";
import { readOnlyMessage } from "@/lib/read-only-refusal";

export function PageErrorState({
  eyebrow = "Page Error",
  title = "We could not load this screen",
  description = "Try again. If it keeps happening, refresh or contact support.",
  digest,
  onRetry,
  error,
  backHref = "/dashboard",
  backLabel = "Back to dashboard",
}: {
  eyebrow?: string;
  title?: string;
  description?: string;
  digest?: string | null;
  onRetry: () => void;
  /** The caught error; one from a newer deploy reloads the page instead. */
  error?: unknown;
  backHref?: string;
  backLabel?: string;
}) {
  const reloading = useReloadIfStaleDeploy(error);
  useReportCrash(error);
  if (reloading) {
    return (
      <PageStatePanel eyebrow="Updated" title="The app was just updated" description="Reloading this page with the new version…" align="start" />
    );
  }
  // A write refused because the account or workspace is read-only is not a
  // fault: say so, instead of "could not load" and a reference number.
  const readOnly = readOnlyMessage(digest);
  if (readOnly) {
    return (
      <PageStatePanel eyebrow="Read-only" title="Nothing was changed" description={readOnly} align="start">
        <button type="button" onClick={onRetry} className="btn-premium rounded-lg px-4 py-2.5 text-sm font-semibold text-white">
          Back to the page
        </button>
        <Link href={backHref} className="btn-premium-secondary rounded-lg px-4 py-2.5 text-sm font-semibold">
          {backLabel}
        </Link>
      </PageStatePanel>
    );
  }
  return (
    <PageStatePanel
      eyebrow={eyebrow}
      title={title}
      description={
        digest
          ? `${description} Reference: ${digest}.`
          : description
      }
      align="start"
    >
      <button type="button" onClick={onRetry} className="btn-premium rounded-lg px-4 py-2.5 text-sm font-semibold text-white">
        Retry
      </button>
      <Link href={backHref} className="btn-premium-secondary rounded-lg px-4 py-2.5 text-sm font-semibold">
        {backLabel}
      </Link>
    </PageStatePanel>
  );
}

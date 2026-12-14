"use client";

import { useEffect } from "react";

import { isStaleDeployError } from "@/components/page-state/stale-deploy";

/**
 * Tells the platform console that a page crashed in somebody's browser.
 *
 * The server only hears of its own errors. A job's History crashed for every
 * reader for six weeks with nothing recorded, because the failure was in the
 * browser. An error that carries a digest came from the server, which has
 * already recorded it; one from before a deploy is cured by the reload.
 */
export function shouldReportCrash(error: unknown): boolean {
  if (!error) return false;
  return !(error as { digest?: string }).digest && !isStaleDeployError(error);
}

const sent = new Set<string>();

export function useReportCrash(error: unknown): void {
  useEffect(() => {
    if (!shouldReportCrash(error)) return;
    const { message, stack } = error instanceof Error ? error : { message: String(error), stack: undefined };
    const path = window.location.pathname;
    // Pressing Retry on the same broken page is not a second crash.
    const key = `${path}|${message}`;
    if (sent.has(key)) return;
    sent.add(key);
    void fetch("/api/crash", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: message.slice(0, 500), stack: stack?.slice(0, 4000), path: path.slice(0, 300) }),
      keepalive: true,
    }).catch(() => {});
  }, [error]);
}

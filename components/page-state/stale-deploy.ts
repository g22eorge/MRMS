"use client";

import { useEffect, useState } from "react";

/**
 * A page loaded before a deploy and used after it calls server actions and
 * code chunks the new build no longer has. Next then throws "Failed to find
 * Server Action ... from an older or newer deployment" (or a chunk load
 * error), the nearest error screen catches it, and every button on the page
 * looks broken until the reader thinks to refresh. Deleting a quotation,
 * "Follow up all awaiting" and "Expire stale drafts" all failed this way
 * right after a release.
 *
 * Reloading picks up the new build, after which the same click works. One
 * reload per minute at most, so a genuine error can never loop.
 */
const STALE = /failed to find server action|older or newer deployment|server action .* (was )?not found|ChunkLoadError|loading (css )?chunk [\w./-]+ failed/i;
const KEY = "mrms.staleDeployReloadAt";

export function isStaleDeployError(error: unknown): boolean {
  if (!error) return false;
  const text = `${(error as { name?: string }).name ?? ""} ${(error as { message?: string }).message ?? ""}`;
  return STALE.test(text);
}

/** Reloads the page once when `error` comes from a newer deploy; returns whether it is doing so. */
export function useReloadIfStaleDeploy(error: unknown): boolean {
  // Decided once, on the first render of the error screen: reload unless this
  // tab already reloaded for the same reason in the last minute.
  const [willReload] = useState(() => {
    if (!isStaleDeployError(error) || typeof window === "undefined") return false;
    let last = 0;
    try {
      last = Number(window.sessionStorage.getItem(KEY) ?? 0);
    } catch {
      // Storage blocked: still reload; the guard is a nicety, not a need.
    }
    return Date.now() - last >= 60_000;
  });

  useEffect(() => {
    if (!willReload) return;
    try {
      window.sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      // ignore
    }
    window.location.reload();
  }, [willReload]);

  return willReload;
}

import { recordErrorEvent } from "@/lib/error-events";

/**
 * For a page read that falls back to an empty value when it fails (owner,
 * 2026-12-20). Hundreds of reads were written `.catch(() => 0)` or
 * `.catch(() => [])`, left over from when a table might not exist yet, so a
 * database hiccup showed staff "0 active jobs" or "nothing due" and nobody
 * heard of it. The fallback still keeps the rest of the page up, but the
 * failure now reaches the error log that the platform health page reads.
 *
 *   prisma.job.count({ where }).catch(readFailed("jobs/page", 0))
 */
export function readFailed<T>(where: string, fallback: T): (error: unknown) => T {
  return (error: unknown) => {
    console.error(`[read-failed] ${where}:`, error);
    void recordErrorEvent(error, { route: where, kind: "read-fallback" }).catch(() => {});
    return fallback;
  };
}

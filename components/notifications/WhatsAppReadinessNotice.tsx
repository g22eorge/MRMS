import Link from "next/link";

import { getWhatsAppReadiness } from "@/lib/notifications/whatsapp-readiness";

/**
 * Says that WhatsApp will not send, at the point where someone is about to
 * rely on it. Renders nothing at all once configured, so it costs a configured
 * business no screen space and never becomes noise to scroll past.
 */
export async function WhatsAppReadinessNotice({
  orgId,
  compact = false,
}: {
  orgId: string | undefined;
  /** For inline placements — the tab beside a message list, not a settings page. */
  compact?: boolean;
}) {
  const readiness = await getWhatsAppReadiness(orgId);
  if (readiness.ready) return null;

  if (compact) {
    return (
      <div role="status" className="flex items-center gap-2.5 rounded-xl bg-amber-500/10 px-3 py-2 text-[0.8125rem]">
        <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-amber-600 dark:text-amber-500">
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
        <p className="min-w-0 flex-1 text-amber-800 dark:text-amber-400">{readiness.headline}</p>
        {readiness.settingsHref ? (
          <Link href={readiness.settingsHref} className="shrink-0 font-semibold text-amber-900 underline-offset-2 hover:underline dark:text-[var(--accent)]">Set up →</Link>
        ) : null}
      </div>
    );
  }

  return (
    <div
      role="status"
      className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-[0.8125rem]"
    >
      <p className="font-semibold text-amber-500">{readiness.headline}</p>
      {!compact && <p className="mt-1 text-[var(--ink-muted)]">{readiness.detail}</p>}
      {readiness.settingsHref && (
        <Link
          href={readiness.settingsHref}
          className="mt-2 inline-block font-semibold text-[var(--accent)] underline underline-offset-2"
        >
          Set up WhatsApp
        </Link>
      )}
    </div>
  );
}

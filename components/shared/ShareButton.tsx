"use client";

import { useEffect, useState } from "react";

import { requestPdf } from "@/components/shared/PdfLinkHandler";

/**
 * Share a document PDF as a file: WhatsApp, Mail, Save to Files, Print.
 *
 * It used to share the link, which the person receiving it could not open
 * without signing in to this app. Where the device cannot share at all
 * (most desktops) it renders nothing, and the download link beside it stays.
 */
export function ShareButton({ url }: { url: string }) {
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(typeof navigator !== "undefined" && "share" in navigator), []);

  if (!canShare) return null;

  return (
    <button
      type="button"
      onClick={() => requestPdf(url, { share: true })}
      aria-label="Share document"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] text-[var(--ink-muted)] transition hover:border-[var(--accent)]/40 hover:text-[var(--ink)] hover:bg-[var(--panel-strong)]/50"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
        <polyline points="16 6 12 2 8 6" />
        <line x1="12" y1="2" x2="12" y2="15" />
      </svg>
    </button>
  );
}

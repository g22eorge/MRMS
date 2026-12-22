"use client";

import { useState } from "react";

/**
 * The business's own repair request form, to open or copy and share, and its
 * counter poster with a QR code (lib/repair-requests/public-form). Shown on
 * Intake and in Settings > Branding.
 */
export function PublicFormLink({ url, posterUrl, className = "" }: { url: string; posterUrl: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] ${className}`}>
      <span className="font-medium text-[var(--ink)]">Request form</span>
      <a href={url} target="_blank" rel="noreferrer" className="min-w-0 truncate text-[var(--accent)] underline underline-offset-2">
        {url.replace(/^https?:\/\//, "")}
      </a>
      <button type="button" onClick={copy} className="btn-premium-secondary rounded px-2 py-0.5 text-[0.6875rem]">
        {copied ? "Copied" : "Copy link"}
      </button>
      <a href={posterUrl} target="_blank" rel="noreferrer" className="btn-premium-secondary rounded px-2 py-0.5 text-[0.6875rem]">
        Print QR poster
      </a>
    </div>
  );
}

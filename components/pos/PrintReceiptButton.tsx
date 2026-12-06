"use client";

import { useRef, useState } from "react";

import { buttonClasses, type ButtonVariant } from "@/components/ui/Button";

/**
 * Sends a sale's receipt straight to the printer. The receipt is the same PDF
 * the Download button gives; it is loaded out of sight and the browser's print
 * window opens over the sale. If the browser will not print it from here, the
 * receipt opens in a new tab, where it can be printed.
 */
export function PrintReceiptButton({ href, variant = "secondary", label = "Print receipt" }: { href: string; variant?: ButtonVariant; label?: string }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [busy, setBusy] = useState(false);

  function print() {
    setBusy(true);
    frame.current?.remove();
    const el = document.createElement("iframe");
    el.setAttribute("aria-hidden", "true");
    el.tabIndex = -1;
    el.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
    let settled = false;
    const fallback = () => {
      if (settled) return;
      settled = true;
      setBusy(false);
      window.open(href, "_blank", "noopener,noreferrer");
    };
    // Some browsers never say a PDF has loaded; do not leave the button stuck.
    const giveUp = window.setTimeout(fallback, 6000);
    el.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(giveUp);
      setBusy(false);
      try {
        el.contentWindow?.focus();
        el.contentWindow?.print();
      } catch {
        fallback();
      }
    };
    el.onerror = () => { window.clearTimeout(giveUp); fallback(); };
    el.src = href;
    document.body.appendChild(el);
    frame.current = el;
  }

  return (
    <button type="button" onClick={print} disabled={busy} className={buttonClasses(variant, "sm")}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="6 9 6 2 18 2 18 9" />
        <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
        <rect x="6" y="14" width="12" height="8" />
      </svg>
      {busy ? "Getting the receipt…" : label}
    </button>
  );
}

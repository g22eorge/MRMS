"use client";

import Link from "next/link";
import { useState } from "react";

import { ALERT_DISMISS_COOKIE, type MessagingAlert } from "./messaging-alert";

/**
 * The "messages are failing" warning, with a close button. Closing it stores
 * the time of the newest failure in a cookie, so the server leaves it out on
 * the next load and brings it back only when a message fails after that.
 */
export function MessagingAlertBar({ alert, variant = "desktop" }: { alert: MessagingAlert; variant?: "desktop" | "mobile" }) {
  const [closed, setClosed] = useState(false);
  if (closed) return null;

  const close = () => {
    document.cookie = `${ALERT_DISMISS_COOKIE}=${alert.latestAt}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
    setClosed(true);
  };

  const mobile = variant === "mobile";
  const crit = mobile ? "text-red-400" : "text-[var(--dc-crit)]";
  const muted = mobile ? "text-[var(--ink-muted)]" : "text-[var(--dc-ink-3)]";

  return (
    <div className={`flex items-stretch rounded-xl ${mobile ? "bg-red-500/10" : "mb-3 bg-[var(--dc-crit)]/10"}`}>
      <Link
        href={alert.href}
        className={`flex min-w-0 flex-1 items-start gap-2.5 rounded-l-xl py-2.5 pl-3 pr-1 transition ${mobile ? "active:bg-red-500/15" : "hover:bg-[var(--dc-crit)]/5"}`}
      >
        <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`mt-0.5 shrink-0 ${crit}`}>
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
        <div className="min-w-0 flex-1">
          <p className={`font-semibold ${crit} ${mobile ? "text-[0.875rem]" : "text-[0.8125rem]"}`}>{alert.title}</p>
          <p className={`${muted} ${mobile ? "text-[0.75rem]" : "text-[0.6875rem]"}`}>{alert.detail}</p>
        </div>
        <span className={`shrink-0 self-center font-semibold ${crit} ${mobile ? "text-[0.8125rem]" : "text-[0.6875rem]"}`}>Fix →</span>
      </Link>
      <button
        type="button"
        onClick={close}
        aria-label="Close this warning"
        title="Close until another message fails"
        className={`flex shrink-0 items-center rounded-r-xl px-3 transition ${muted} ${mobile ? "active:bg-red-500/15" : "hover:bg-[var(--dc-crit)]/5 hover:text-[var(--dc-ink)]"}`}
      >
        <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round">
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </div>
  );
}

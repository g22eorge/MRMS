"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
  /** Where pressing it goes; null when there is nowhere to go. */
  href: string | null;
  job?: {
    id: string;
    jobNumber: string;
    client?: { fullName: string } | null;
  } | null;
}

function typeIcon(type: string) {
  switch (type) {
    case "APPROVAL_NEEDED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
        </span>
      );
    case "JOB_ASSIGNED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-blue-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
          </svg>
        </span>
      );
    case "ESTIMATE_SUBMITTED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-500/15 text-slate-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>
          </svg>
        </span>
      );
    case "JOB_CREATED":
    case "REPAIR_REQUEST_RECEIVED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-blue-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M12 18v-6"/><path d="M9 15h6"/>
          </svg>
        </span>
      );
    case "PAYMENT_RECEIVED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect width="20" height="14" x="2" y="5" rx="2"/><path d="M2 10h20"/>
          </svg>
        </span>
      );
    case "PAYOUT_GENERATED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-500/15 text-slate-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>
          </svg>
        </span>
      );
    case "QUOTATION_ACCEPTED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M20 6 9 17l-5-5"/>
          </svg>
        </span>
      );
    case "QUOTATION_REJECTED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M18 6 6 18"/><path d="m6 6 12 12"/>
          </svg>
        </span>
      );
    case "LEAD_WON":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
          </svg>
        </span>
      );
    case "LEAD_LOST":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-500/15 text-zinc-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
          </svg>
        </span>
      );
    case "PURCHASE_REQUEST_SUBMITTED":
    case "PURCHASE_REQUEST_APPROVED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-sky-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>
          </svg>
        </span>
      );
    case "STOCK_RECEIVED":
    case "STOCK_TRANSFER_UPDATED":
    case "STOCK_COUNT_APPROVED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-500/15 text-teal-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14"/><path d="M16.5 9.4 7.55 4.24"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" y1="22" x2="12" y2="12"/><polyline points="17 17 19 19 23 15"/>
          </svg>
        </span>
      );
    case "FIELD_VISIT_COMPLETED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-blue-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>
          </svg>
        </span>
      );
    case "COMPLAINT_RECEIVED":
    case "CREDIT_NOTE_ISSUED":
    case "REFUND_ISSUED":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>
          </svg>
        </span>
      );
    case "STOCK_LOW":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14"/>
            <path d="M16.5 9.4 7.55 4.24"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" y1="22" x2="12" y2="12"/>
            <circle cx="18.5" cy="15.5" r="2.5"/><path d="M20.27 17.27 22 19"/>
          </svg>
        </span>
      );
    case "STOCK_OUT":
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 10V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l2-1.14"/>
            <path d="M16.5 9.4 7.55 4.24"/><polyline points="3.29 7 12 12 20.71 7"/><line x1="12" y1="22" x2="12" y2="12"/>
            <line x1="17" y1="13" x2="22" y2="18"/><line x1="22" y1="13" x2="17" y2="18"/>
          </svg>
        </span>
      );
    default:
      return (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]/15 text-[var(--accent)]">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>
          </svg>
        </span>
      );
  }
}

/** `settings`: whether this person has a page to choose their notifications on. */
export function NotificationBell({ settings = true }: { settings?: boolean }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState(false);
  // Panel geometry — computed from the button's bounding rect on open
  const [rect, setRect] = useState<{ top: number; right: number; bottom: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  // Closed here already: a list asked for before the server heard of it must
  // not bring them back.
  const closed = useRef(new Set<string>());
  // Only the newest request may fill the list.
  const asked = useRef(0);
  const router = useRouter();

  const fetchNotifications = useCallback(async () => {
    const mine = ++asked.current;
    try {
      const res = await fetch(`/api/notifications?all=${showAll ? "true" : "false"}&limit=30`);
      if (mine !== asked.current) return;
      if (!res.ok || !res.headers.get("content-type")?.includes("application/json")) {
        setFetchError(true);
        return;
      }
      const data = await res.json();
      if (mine !== asked.current) return;
      const rows: Notification[] = data.notifications ?? [];
      const late = rows.filter((n) => !n.isRead && closed.current.has(n.id)).length;
      const known = rows.map((n) => (closed.current.has(n.id) ? { ...n, isRead: true } : n));
      setNotifications(showAll ? known : known.filter((n) => !n.isRead));
      setUnreadCount(Math.max(0, (data.unreadCount ?? 0) - late));
      setFetchError(false);
    } catch {
      if (mine === asked.current) setFetchError(true);
    } finally {
      if (mine === asked.current) setIsLoading(false);
    }
  }, [showAll]);

  // The view on screen now, for a request that finishes after it changed.
  const refetch = useRef(fetchNotifications);
  useEffect(() => { refetch.current = fetchNotifications; }, [fetchNotifications]);

  // Initial fetch + 30-second poll
  useEffect(() => {
    fetchNotifications();
    const id = setInterval(fetchNotifications, 30_000);
    return () => clearInterval(id);
  }, [fetchNotifications]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    function handle(e: MouseEvent) {
      const panel = document.getElementById("notif-panel");
      if (
        btnRef.current && !btnRef.current.contains(e.target as Node) &&
        panel && !panel.contains(e.target as Node)
      ) setIsOpen(false);
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [isOpen]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    function handle(e: KeyboardEvent) {
      if (e.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [isOpen]);

  // Close when the page scrolls, since the panel is fixed under the bell.
  // Scrolling the list inside the panel must not close it.
  useEffect(() => {
    if (!isOpen) return;
    const handle = (e: Event) => {
      const panel = document.getElementById("notif-panel");
      if (panel && e.target instanceof Node && panel.contains(e.target)) return;
      setIsOpen(false);
    };
    window.addEventListener("scroll", handle, true);
    return () => window.removeEventListener("scroll", handle, true);
  }, [isOpen]);

  function openPanel() {
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setRect({ top: r.bottom, right: window.innerWidth - r.right, bottom: r.bottom });
    }
    setIsOpen((v) => !v);
  }

  async function markRead(n: Notification) {
    // Only previously-unread rows move the badge: re-clicking a read row in
    // "show all" mode used to decrement into a desync until the next poll.
    setNotifications((prev) => {
      const target = prev.find((x) => x.id === n.id);
      if (!target || target.isRead) return prev;
      return showAll
        ? prev.map((x) => x.id === n.id ? { ...x, isRead: true } : x)
        : prev.filter((x) => x.id !== n.id);
    });
    setUnreadCount((c) => {
      const target = notifications.find((x) => x.id === n.id);
      return target && !target.isRead ? Math.max(0, c - 1) : c;
    });
    if (n.isRead) return;
    closed.current.add(n.id);
    const res = await fetch(`/api/notifications/${n.id}`, { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      closed.current.delete(n.id);
      toast.error("That notification could not be closed. Try again.");
    }
    // Not saved, or the list has room for the ones behind it: ask again.
    if (!res?.ok || (!showAll && notifications.length <= 10)) await refetch.current();
  }

  /** The close button. The keyboard moves to the next one, as the button it was on goes. */
  function closeOne(n: Notification, button: HTMLButtonElement) {
    const all = [...document.querySelectorAll<HTMLButtonElement>("#notif-panel [data-close]")];
    const i = all.indexOf(button);
    (all[i + 1] ?? all[i - 1] ?? document.getElementById("notif-panel"))?.focus({ preventScroll: true });
    void markRead(n);
  }

  // Mark all read → clear the entire list. Rolls back on failure so a dropped
  // request doesn't silently eat the badge and the list.
  async function markAllRead() {
    asked.current++; // a list on its way back must not refill this one
    setIsLoading(false);
    const snapshot = notifications;
    const snapshotCount = unreadCount;
    setNotifications((prev) => showAll ? prev.map((x) => ({ ...x, isRead: true })) : []);
    setUnreadCount(0);
    const res = await fetch("/api/notifications/read-all", { method: "POST" }).catch(() => null);
    if (!res || !res.ok) {
      setNotifications(snapshot);
      setUnreadCount(snapshotCount);
      toast.error("Those notifications could not be closed. Try again.");
      return;
    }
    await refetch.current();
  }

  // Click a notification: mark it read, close the panel, go to what it is about.
  function handleClick(n: Notification) {
    void markRead(n);
    setIsOpen(false);
    if (n.href) router.push(n.href);
  }

  // ── Panel positioning ───────────────────────────────────────────────────────
  const panelStyle: React.CSSProperties = (() => {
    if (!rect || typeof window === "undefined") return { display: "none" };
    const vw = window.innerWidth;
    const isMobile = vw < 640;

    if (isMobile) {
      // Full-width minus 16px margins, anchored to viewport right edge
      const width = Math.min(320, vw - 16);
      return {
        position: "fixed",
        top: rect.bottom + 6,
        right: 8,
        width,
        maxHeight: `min(400px, calc(100dvh - ${rect.bottom + 24}px))`,
        zIndex: 9999,
      };
    }

    // Desktop: align the panel's right edge with the button's right edge.
    const desiredWidth = Math.min(20 * 16, vw - 16);
    const safeRight = Math.max(8, rect.right);
    return {
      position: "fixed",
      top: rect.bottom + 6,
      right: safeRight,
      width: desiredWidth,
      maxHeight: `min(420px, calc(100dvh - ${rect.bottom + 24}px))`,
      zIndex: 9999,
    };
  })();

  return (
    <>
      {/* ── Bell button ── */}
      <button
        ref={btnRef}
        type="button"
        onClick={openPanel}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className="relative flex h-10 w-10 items-center justify-center rounded-[10px] p-0 text-[var(--dc-ink-2)] transition hover:bg-[var(--dc-panel-2)] hover:text-[var(--dc-ink)]"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/>
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>
        </svg>
        {unreadCount > 0 && (
          <span className="absolute right-0 top-0 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[var(--dc-accent)] px-0.5 text-[0.5625rem] font-bold leading-none text-[#1c1600] ring-2 ring-[var(--dc-side)]">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {/* ── Dropdown panel (portalled to body) ── */}
      {isOpen && typeof document !== "undefined" && createPortal(
        <div
          id="notif-panel"
          role="dialog"
          tabIndex={-1}
          aria-label="Notifications"
          style={{ ...panelStyle, animation: "notifPanelIn 120ms ease-out both" }}
          className="flex flex-col overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)] shadow-xl"
        >
          <style>{`
            @keyframes notifPanelIn {
              from { opacity: 0; transform: scale(0.97) translateY(-6px); }
              to   { opacity: 1; transform: scale(1) translateY(0); }
            }
          `}</style>

          {/* Header */}
          <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-2">
            <div className="flex items-center gap-1.5">
              <p className="text-[0.75rem] font-semibold text-[var(--ink)]">Notifications</p>
              {unreadCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[0.625rem] font-bold leading-none text-black">
                  {unreadCount}
                </span>
              )}
            </div>
            {notifications.some((n) => !n.isRead) && (
              <button
                onClick={markAllRead}
                className="text-[0.6875rem] font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
              >
                Mark all read
              </button>
            )}
          </div>

          {/* List */}
          {/* The list takes the room between header and footer and scrolls,
              so the footer stays reachable however many there are. */}
          <div className="min-h-0 flex-1 divide-y divide-[var(--line)]/60 overflow-y-auto overscroll-contain">
            {isLoading ? (
              <div>
                {[1, 2, 3].map((i) => (
                  <div key={i} className="flex items-start gap-3 px-4 py-3">
                    <div className="h-6 w-6 shrink-0 animate-pulse rounded-full bg-[var(--panel-strong)]" />
                    <div className="flex-1 space-y-1.5 pt-0.5">
                      <div className="h-3 w-2/3 animate-pulse rounded bg-[var(--panel-strong)]" />
                      <div className="h-2.5 w-full animate-pulse rounded bg-[var(--panel-strong)]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : fetchError ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <p className="text-sm font-medium text-[var(--ink-muted)]">Couldn&apos;t load notifications</p>
                <p className="text-xs text-[var(--ink-muted)]/70">Check your connection. It will try again shortly.</p>
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                <p className="text-sm font-medium text-[var(--ink-muted)]">
                  {showAll ? "No notifications yet" : "All caught up"}
                </p>
                <p className="text-xs text-[var(--ink-muted)]/70">
                  Status changes, approvals and assignments show up here.
                </p>
              </div>
            ) : (
              notifications.map((n) => (
                <div key={n.id} className={`flex items-stretch ${n.isRead ? "" : "bg-[var(--accent)]/5"}`}>
                <button
                  type="button"
                  onClick={() => handleClick(n)}
                  className="min-w-0 flex-1 py-2 pl-3 pr-1 text-left transition-colors hover:bg-[var(--panel-strong)]"
                >
                  <div className="flex items-start gap-2.5">
                    {typeIcon(n.type)}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className={`${n.type === "PORTAL_MESSAGE" ? "min-w-0 break-words" : "truncate"} text-[0.75rem] font-semibold leading-snug text-[var(--ink)]`}>
                          {n.title}
                        </p>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className="text-[0.625rem] text-[var(--ink-muted)]/60">
                            {formatDistanceToNow(new Date(n.createdAt), { addSuffix: false })}
                          </span>
                          {!n.isRead && <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />}
                        </span>
                      </div>
                      {/* A client's reply is read here, so it gets the room to be. */}
                      <p className={`${n.type === "PORTAL_MESSAGE" ? "whitespace-pre-line break-words" : "line-clamp-1"} text-[0.6875rem] leading-snug text-[var(--ink-muted)]`}>
                        {n.message}
                      </p>
                    </div>
                  </div>
                </button>
                {n.isRead ? null : (
                  <button
                    type="button"
                    data-close
                    onClick={(e) => closeOne(n, e.currentTarget)}
                    aria-label={`Close: ${n.title}`}
                    title="Close"
                    className="flex w-11 shrink-0 items-center justify-center text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
                  >
                    <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round">
                      <path d="M18 6 6 18" /><path d="m6 6 12 12" />
                    </svg>
                  </button>
                )}
                </div>
              ))
            )}
          </div>

          {/* Footer — single prominent View all */}
          <div className="relative border-t border-[var(--line)]">
            <button
              onClick={() => setShowAll((v) => !v)}
              className="block w-full px-3 py-2 text-center text-[0.75rem] font-semibold text-[var(--accent)] transition hover:bg-[var(--panel-strong)]"
            >
              {showAll ? "Show unread only" : "View all notifications"}
            </button>
            {settings ? <button
              onClick={() => { router.push("/settings/notifications"); setIsOpen(false); }}
              title="Notification settings"
              aria-label="Notification settings"
              className="absolute right-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-md text-[var(--ink-muted)]/60 transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
                <circle cx="12" cy="12" r="3"/>
              </svg>
            </button> : null}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

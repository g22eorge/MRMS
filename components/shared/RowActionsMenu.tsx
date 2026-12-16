"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal, useFormStatus } from "react-dom";

import { requestPdf } from "@/components/shared/PdfLinkHandler";

const CLOSE_EVENT = "row-menu:close-all";

/** Close any open row menu, for an item that acts without leaving the page. */
export function closeRowMenus() {
  document.dispatchEvent(new Event(CLOSE_EVENT));
}

interface Rect { top: number; left: number; right: number; bottom: number; width: number; height: number }

interface RowActionsMenuProps {
  children: React.ReactNode;
  label?: string;
  size?: "default" | "compact";
}

type MenuIcon =
  | "open"
  | "edit"
  | "download"
  | "receipt"
  | "delivery"
  | "whatsapp"
  | "payment"
  | "save"
  | "delete"
  | "quote"
  | "invoice"
  | "job"
  | "call"
  | "email"
  | "calendar"
  | "person"
  | "close";

const iconPaths: Record<MenuIcon, string[]> = {
  open: ["M7 17 17 7", "M7 7h10v10"],
  edit: ["M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5Z"],
  download: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "M7 10l5 5 5-5", "M12 15V3"],
  receipt: ["M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z", "M9 8h6", "M9 12h6", "M9 16h4"],
  delivery: ["M3 7h11v10H3z", "M14 10h4l3 3v4h-7z", "M7 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z", "M18 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z"],
  whatsapp: ["M20 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-4.2A8.5 8.5 0 1 1 20 11.5Z", "M9 8.5c.2 3 2.1 5 5.5 6l1.5-1.4-2.1-1.1-.9.8c-1.3-.6-2.2-1.4-2.8-2.8l.8-.9L10 7 9 8.5Z"],
  payment: ["M2 6h20v12H2z", "M2 10h20", "M6 15h4"],
  save: ["M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z", "M17 21v-8H7v8", "M7 3v5h8"],
  delete: ["M3 6h18", "M8 6V4h8v2", "M19 6l-1 14H6L5 6", "M10 11v5", "M14 11v5"],
  quote: ["M7 7h10", "M7 11h10", "M7 15h6", "M5 3h14a2 2 0 0 1 2 2v16l-4-3H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"],
  invoice: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z", "M14 2v6h6", "M8 13h8", "M8 17h5"],
  job: ["M10 6h4", "M4 8h16v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z", "M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"],
  call: ["M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2Z"],
  email: ["M3 5h18v14H3z", "m3 7 9 6 9-6"],
  calendar: ["M3 5h18v16H3z", "M3 10h18", "M8 3v4", "M16 3v4"],
  person: ["M20 21a8 8 0 0 0-16 0", "M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z"],
  close: ["M18 6 6 18", "M6 6l12 12"],
};

function MenuIconSvg({ icon }: { icon: MenuIcon }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {iconPaths[icon].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

export function RowActionsMenu({ children, label = "Actions", size = "default" }: RowActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState<Rect | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setOpen(false), []);

  // Close on outside click / Escape
  useEffect(() => {
    if (!open) return;
    function onMouse(e: MouseEvent) {
      const target = e.target as Node | null;
      // A dialog opened *from* this menu is not "outside" it. It renders in its
      // own portal, so by DOM containment it looks like anywhere else on the
      // page — and closing on mousedown unmounted the menu's children, taking
      // the confirm dialog's form with them, before the click that follows
      // could submit it. Destructive actions reached through a row menu
      // therefore did nothing at all: the dialog vanished and the record stayed.
      if (target instanceof Element && target.closest('[role="dialog"]')) return;
      if (
        btnRef.current && !btnRef.current.contains(target) &&
        popupRef.current && !popupRef.current.contains(target)
      ) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onScroll(event: Event) {
      // The listener is on `window` with capture, so it sees scrolls of *any*
      // descendant — including the panel's own inner scrollbar. Scrolling inside
      // the panel is the user reaching its lower half (the receipts menu carries
      // a whole edit form and is capped to the window, so it always scrolls).
      // Treating that as "the page moved" closed the menu mid-use and put "Save
      // Receipt" permanently out of reach.
      const target = event.target as Node | null;
      if (target && popupRef.current && (popupRef.current === target || popupRef.current.contains(target))) return;
      if (typingInPanel()) return;
      // The page moved under an open menu: follow the button while it is still
      // in view. Closing on every scroll lost the menu to scrolls nobody made,
      // such as the browser restoring the scroll position just after a page
      // loads, so a tap on More could open it and shut it again at once.
      const r = btnRef.current?.getBoundingClientRect();
      if (r && r.bottom > 0 && r.top < window.innerHeight) {
        setRect(r);
        return;
      }
      setOpen(false);
    }
    // Focusing a field in the panel (a call note, a date) makes a phone scroll
    // the field into view and open its keyboard, which resizes the window. Both
    // used to close the menu the moment the field was tapped, so nothing could
    // be typed into it.
    function typingInPanel() {
      const active = document.activeElement;
      return Boolean(active && popupRef.current?.contains(active));
    }
    function onResize() {
      if (typingInPanel()) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", onMouse);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onMouse);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  // Close when any other RowActionsMenu opens
  useEffect(() => {
    document.addEventListener(CLOSE_EVENT, close);
    return () => document.removeEventListener(CLOSE_EVENT, close);
  }, [close]);

  function toggle() {
    if (!open) {
      document.dispatchEvent(new Event(CLOSE_EVENT));
      if (btnRef.current) setRect(btnRef.current.getBoundingClientRect());
    }
    setOpen((v) => !v);
  }

  // Decide whether to open upward or downward based on available space
  const spaceBelow = rect ? window.innerHeight - rect.bottom : 0;
  const spaceAbove = rect ? rect.top : 0;
  const openDown = spaceBelow > 260 || spaceBelow >= spaceAbove;
  const popupRight = rect ? Math.max(8, window.innerWidth - rect.right) : 0;
  const compact = size === "compact";

  // A row menu can carry a full edit form — the receipts one does — so it is
  // routinely taller than the trigger and than the room beside it. A cap of the
  // whole window height was not enough: the panel opens flush against the
  // button, so a window-tall panel overflows by exactly the button's offset from
  // that edge, and its last rows are laid out off-screen where no scroll can
  // reach them. The cap has to be the room actually left in the direction the
  // panel opens.
  const MARGIN = 8;
  const GAP = 6;
  const availableHeight = rect ? Math.max(120, (openDown ? spaceBelow : spaceAbove) - 24) : 0;

  // The panel always touches its button. Opening down it hangs from the
  // button's bottom edge; opening up it sits on the button's top edge, anchored
  // by its own bottom. It used to be anchored by its top in both directions,
  // which put a short menu at the top of the window, far from the row that was
  // clicked. Its top cannot leave the window: the height is capped to the room
  // above the button.
  const vertical: React.CSSProperties = rect
    ? openDown
      ? { top: rect.bottom + GAP }
      : { bottom: Math.max(MARGIN, window.innerHeight - rect.top + GAP) }
    : {};

  // The panel hangs from the trigger's right edge, which suits a trigger at the
  // end of a row. On a card where the trigger sits at the start of the row —
  // stock transfers on a phone — that put most of the panel left of x=0, with
  // Approve and Cancel off-screen and unreachable. When there is no room to
  // the left of the trigger, hang it from the trigger's left edge instead.
  const minWidth = compact ? 188 : 220;
  const maxWidth = rect ? Math.min(compact ? 236 : 300, window.innerWidth - MARGIN * 2) : 0;
  const fitsFromRight = rect ? rect.right - maxWidth >= MARGIN : true;
  const horizontal: React.CSSProperties = rect
    ? fitsFromRight
      ? { right: popupRight }
      : { left: Math.max(MARGIN, Math.min(rect.left, window.innerWidth - maxWidth - MARGIN)) }
    : {};

  const popupStyle: React.CSSProperties = rect
    ? {
        position: "fixed",
        ...vertical,
        ...horizontal,
        zIndex: 9999,
        minWidth: Math.min(minWidth, maxWidth),
        maxWidth,
        maxHeight: compact ? Math.min(360, availableHeight) : availableHeight,
        overflowY: "auto",
        overscrollBehavior: "contain",
      }
    : {};

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-expanded={open}
        className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition
          ${open
            ? "border-[var(--accent)]/50 bg-[var(--accent)]/10 text-[var(--accent)]"
            : "border-transparent bg-transparent text-[var(--ink-muted)] hover:text-[var(--ink)] active:bg-[var(--panel-strong)] lg:border-[var(--line)] lg:bg-[var(--panel-strong)] lg:hover:border-[var(--accent)]/40"
          }`}
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>

      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={popupRef}
          className="dc-card overflow-hidden"
          onClickCapture={(event) => {
            const target = event.target as HTMLElement;
            // A link leaves the page; a MenuActionItem opens something of its own.
            if (target.closest("a, [data-menu-close]")) setTimeout(close, 0);
          }}
          style={{ ...popupStyle, animation: "rowMenuIn 100ms ease-out both" }}
        >
          {children}
          <style>{`
            @keyframes rowMenuIn {
              from { opacity: 0; transform: scale(0.96) translateY(${openDown ? "-4px" : "4px"}); }
              to   { opacity: 1; transform: scale(1)    translateY(0); }
            }
          `}</style>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Styled section header inside a RowActionsMenu */
export function MenuSection({ label }: { label: string }) {
  return (
    <p className="border-b border-[var(--line)] px-3 py-1.5 text-[0.8125rem] font-bold text-[var(--ink-muted)]/60">
      {label}
    </p>
  );
}

/** Styled destructive action row at the bottom of a menu */
export function MenuDestructiveRow({ children }: { children: React.ReactNode }) {
  return (
    <div className="border-t border-[var(--line)] px-3 py-2">
      {children}
    </div>
  );
}

export function MenuActionLink({
  href,
  children,
  icon = "open",
  external = false,
  tone = "default",
}: {
  href: string;
  children: React.ReactNode;
  icon?: MenuIcon;
  external?: boolean;
  tone?: "default" | "accent" | "success" | "danger";
}) {
  const toneClass =
    tone === "accent"
      ? "text-[var(--accent)]"
      : tone === "success"
        ? "text-emerald-700 dark:text-emerald-400"
        : tone === "danger"
          ? "text-red-600 dark:text-red-400"
          : "text-[var(--ink)]";
  return (
    <a
      href={href}
      target={external ? "_blank" : undefined}
      rel={external ? "noreferrer" : undefined}
      className={`flex w-full items-center gap-2.5 px-4 py-2.5 text-sm font-medium transition hover:bg-[var(--panel-strong)] ${toneClass}`}
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center opacity-80">
        <MenuIconSvg icon={icon} />
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </a>
  );
}

export function MenuActionButton({
  children,
  icon = "save",
  tone = "default",
  className = "",
}: {
  children: React.ReactNode;
  icon?: MenuIcon;
  tone?: "default" | "accent" | "success" | "danger";
  className?: string;
}) {
  const toneClass =
    tone === "accent"
      ? "text-[var(--accent)]"
      : tone === "success"
        ? "text-emerald-700 dark:text-emerald-400"
        : tone === "danger"
          ? "text-red-600 dark:text-red-400"
          : "text-[var(--ink)]";
  // Greys out while its form is being sent, so a second click cannot post,
  // raise or pause the same thing twice.
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending || undefined}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-[var(--panel-strong)] disabled:cursor-progress disabled:opacity-60 ${toneClass} ${className}`}
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center opacity-80">
        <MenuIconSvg icon={icon} />
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  );
}

/**
 * An item that does something on the page, such as opening a dialog, rather
 * than sending a form or following a link. The menu closes when it is chosen.
 */
export function MenuActionItem({
  children,
  onSelect,
  icon = "edit",
  tone = "default",
}: {
  children: React.ReactNode;
  onSelect: () => void;
  icon?: MenuIcon;
  tone?: "default" | "danger";
}) {
  const toneClass = tone === "danger" ? "text-red-600 dark:text-red-400" : "text-[var(--ink)]";
  return (
    <button
      type="button"
      data-menu-close
      onClick={onSelect}
      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold transition hover:bg-[var(--panel-strong)] ${toneClass}`}
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center opacity-80">
        <MenuIconSvg icon={icon} />
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  );
}

/**
 * Share the document itself from this device: on a phone the share sheet
 * opens with the PDF attached, ready for WhatsApp. It replaces "Open WhatsApp
 * link" items that sent the customer a link to /api/..., which only opens for
 * someone signed in here, so the customer got a sign-in page, not the document.
 */
export function MenuSharePdfButton({ href, children = "Share PDF (WhatsApp…)" }: { href: string; children?: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => requestPdf(href, { share: true })}
      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-emerald-700 transition hover:bg-[var(--panel-strong)] dark:text-emerald-400"
    >
      <span className="flex h-5 w-5 shrink-0 items-center justify-center opacity-80">
        <MenuIconSvg icon="whatsapp" />
      </span>
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  );
}

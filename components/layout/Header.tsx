"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";
import { NotificationBell } from "@/components/shared/NotificationBell";
import { useTheme, type Theme } from "@/components/layout/ThemeProvider";
import { AppLogo } from "@/components/ui/AppLogo";
import { canFollow } from "@/lib/nav/page-guards";
import { businessSettingsHome } from "@/lib/nav/settings-home";
import { can } from "@/lib/permissions";
import { getPrimaryHrefs } from "@/components/layout/BottomNav";

type HeaderProps = {
  userName: string;
  userEmail: string;
  role: string;
  permissions?: string[];
  isPlatformAdmin?: boolean;
  orgName?: string | null;
  /** A platform admin with no organisation: nothing that opens a workspace is shown. */
  platformOnly?: boolean;
};

function roleDisplay(role: string) {
  switch (role) {
    case "ADMIN": return "Admin";
    case "MANAGER": return "Manager";
    case "TECHNICIAN_INTERNAL": return "Tech";
    case "TECHNICIAN_EXTERNAL": return "Ext. Tech";
    case "OPS": return "Ops";
    case "FRONT_DESK": return "Front Desk";
    case "FINANCE": return "Finance";
    case "SALES": return "Sales";
    case "SALES_MANAGER": return "Sales Mgr";
    default: return role.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  }
}

function roleAccent(role: string): string {
  switch (role) {
    case "ADMIN":               return "bg-[var(--accent)] text-black";
    case "MANAGER":             return "bg-[var(--accent)]/20 text-[#9A7A00]";
    case "OPS":                 return "bg-[var(--accent)]/15 text-[#9A7A00]";
    case "TECHNICIAN_INTERNAL": return "bg-blue-500/10 text-blue-700 dark:text-blue-400";
    case "TECHNICIAN_EXTERNAL": return "bg-slate-500/10 text-slate-600 dark:text-slate-400";
    case "FRONT_DESK":          return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
    case "FINANCE":             return "bg-sky-500/10 text-sky-700 dark:text-sky-400";
    case "SALES":
    case "SALES_MANAGER":       return "bg-teal-500/10 text-teal-700 dark:text-teal-400";
    default:                    return "bg-[var(--panel-strong)] text-[var(--ink-muted)]";
  }
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";
}


// Derived from the bottom bar's actual primary items (single source of truth)
// instead of a separately maintained hardcoded list.
function isPrimaryMobileTab(pathname: string, role: string, permissions: string[]) {
  if (pathname === "/more") return true;
  return getPrimaryHrefs(role as never, permissions).has(pathname);
}

export function Header({
  userName,
  userEmail,
  role,
  permissions = [],
  isPlatformAdmin = false,
  platformOnly = false,
}: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const showMobileBack = !isPrimaryMobileTab(pathname, role, permissions);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // The gear is the business; the profile menu is you. Someone with no
  // business settings to change gets no gear.
  const settingsHome = platformOnly ? null : businessSettingsHome({ role, permissions });
  const showNotifications = !platformOnly && can.viewNotifications({ role: role as never, permissions });
  const choosesNotifications = showNotifications && canFollow("/settings/notifications", { role: role as never, permissions });

  const closeMenu = () => setMenuOpen(false);
  const go = (href: string) => { closeMenu(); router.push(href); };

  return (
    <>
      {/* ── Top header ────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-30 border-b border-[var(--dc-line)] bg-[var(--dc-side)]/85 px-4 backdrop-blur-md md:px-6">
        <div className="mx-auto flex h-14 w-full max-w-[1240px] items-center gap-3 xl:max-w-[1360px]">

          {/* Mobile: ← back button on sub-pages, logo on primary tabs */}
          {showMobileBack ? (
            <button
              type="button"
              onClick={() => router.back()}
              aria-label="Go back"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] p-0 text-[var(--dc-ink)] transition active:bg-[var(--dc-panel-2)] lg:hidden"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M19 12H5"/><path d="m12 5-7 7 7 7"/>
              </svg>
            </button>
          ) : (
            <Link
              href="/dashboard"
              // Shrinks to the room the icons leave: at full size the logo plus
              // search, alerts, help and the account button came to ~450px,
              // and a phone has 375, so the account button fell off the edge.
              className="flex min-w-0 shrink items-center lg:hidden transition-opacity hover:opacity-75"
            >
              <AppLogo variant="lockup" height={24} priority />
            </Link>
          )}

          {/* Desktop search — thin, flat, anchors the left side */}
          {platformOnly ? null : <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("open-command-palette"))}
            className="hidden h-9 w-64 items-center gap-2 rounded-[10px] border border-[var(--dc-line)] bg-[var(--dc-panel)] px-2.5 text-[0.8125rem] text-[var(--dc-ink-3)] transition hover:border-[var(--dc-ink-3)]/50 hover:text-[var(--dc-ink)] md:flex lg:w-72"
            aria-label="Open command palette"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
            </svg>
            Search
            <kbd className="ml-auto rounded-[5px] border border-[var(--dc-line)] px-1.5 py-0.5 text-[0.65625rem] font-semibold tracking-wide text-[var(--dc-ink-3)]">⌘K</kbd>
          </button>}

          {/* Spacer pushes the action group to the right edge */}
          <div className="flex-1" />

          {/* ── Action group — flat ghost icons, one visual rhythm ── */}
          <div className="flex items-center gap-1">
            {/* Mobile search */}
            {platformOnly ? null : <button
              type="button"
              onClick={() => window.dispatchEvent(new Event("open-command-palette"))}
              className="flex h-10 w-10 items-center justify-center rounded-[10px] p-0 text-[var(--dc-ink-2)] transition hover:bg-[var(--dc-panel-2)] hover:text-[var(--dc-ink)] md:hidden"
              aria-label="Open search"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
              </svg>
            </button>}

            {/* Notifications */}
            {showNotifications ? (
              <NotificationBell settings={choosesNotifications} />
            ) : null}

            {/* Help: one tap from every page, phone and laptop. */}
            {platformOnly ? null : <Link
              href="/help"
              title="Help"
              aria-label="Help"
              className="flex h-10 w-10 items-center justify-center rounded-[10px] p-0 text-[var(--dc-ink-2)] transition-colors hover:bg-[var(--dc-panel-2)] hover:text-[var(--dc-ink)]"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                <path d="M12 17h.01" />
              </svg>
            </Link>}

            {/* Settings gear: the business's settings — desktop only */}
            {settingsHome ? (
              <Link
                href={settingsHome}
                title="Settings"
                aria-label="Settings"
                className="hidden h-10 w-10 items-center justify-center rounded-[10px] p-0 text-[var(--dc-ink-2)] transition hover:bg-[var(--dc-panel-2)] hover:text-[var(--dc-ink)] sm:flex"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
                  <circle cx="12" cy="12" r="3"/>
                </svg>
              </Link>
            ) : null}
          </div>

          {/* Hairline divider between icons and identity */}
          <div className="hidden h-5 w-px bg-[var(--dc-line)] sm:block" aria-hidden="true" />

          {/* ── User menu — minimal: avatar + first name + chevron ── */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="flex h-10 items-center gap-2 rounded-[10px] py-0 pl-1.5 pr-1.5 transition hover:bg-[var(--dc-panel-2)] sm:pr-1.5"
              title="Account menu"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-[var(--dc-accent)] text-[0.75rem] font-black text-[#1c1600] select-none">
                {initials(userName)}
              </div>
              <span className="hidden max-w-[110px] truncate py-0.5 text-[0.78125rem] font-semibold leading-tight text-[var(--dc-ink)] sm:block">
                {userName.split(" ")[0]}
              </span>
              <svg className="hidden sm:block h-3.5 w-3.5 text-[var(--dc-ink-3)] transition-transform duration-150" style={{ transform: menuOpen ? "rotate(180deg)" : "none" }} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 10.94l3.71-3.71a.75.75 0 1 1 1.06 1.06l-4.24 4.24a.75.75 0 0 1-1.06 0L5.21 8.29a.75.75 0 0 1 .02-1.08Z" clipRule="evenodd" />
              </svg>
            </button>

            {/* Dropdown */}
            {menuOpen && (
              <>
                {/* Backdrop */}
                <div className="fixed inset-0 z-40" onClick={closeMenu} />
                <div
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-2xl border border-[var(--dc-line)] bg-[var(--dc-panel)] shadow-xl"
                >
                  {/* Identity */}
                  <div className="flex items-center gap-2.5 border-b border-[var(--dc-line)] px-3.5 py-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--dc-accent)] text-[0.8125rem] font-black text-[#1c1600]">
                      {initials(userName)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate text-[0.8125rem] font-bold text-[var(--dc-ink)]">{userName}</p>
                        <span className={`shrink-0 rounded-full px-1.5 py-[2px] text-[0.625rem] font-bold leading-none ${roleAccent(role)}`}>
                          {roleDisplay(role)}
                        </span>
                      </div>
                      <p className="truncate text-[0.75rem] text-[var(--dc-ink-3)]">{userEmail}</p>
                    </div>
                  </div>

                  {/* Menu items */}
                  <div className="py-1">
                    <MenuItem icon={
                      <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4"><path fillRule="evenodd" d="M10 2.75a4.25 4.25 0 1 0 0 8.5 4.25 4.25 0 0 0 0-8.5ZM4.5 16.25A5.5 5.5 0 0 1 10 11.5h0a5.5 5.5 0 0 1 5.5 4.75.75.75 0 0 1-.743.875H5.243a.75.75 0 0 1-.743-.875Z" clipRule="evenodd" /></svg>
                    } label="Your profile" onClick={() => go("/settings/profile")} />
                    {choosesNotifications ? (
                      <MenuItem icon={
                        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4"><path fillRule="evenodd" d="M10 2a6 6 0 0 0-6 6c0 1.887-.454 3.665-1.257 5.234a.75.75 0 0 0 .515 1.076 32.91 32.91 0 0 0 3.256.508 3.5 3.5 0 0 0 6.972 0 32.903 32.903 0 0 0 3.256-.508.75.75 0 0 0 .515-1.076A11.448 11.448 0 0 1 16 8a6 6 0 0 0-6-6ZM8.05 14.943a33.54 33.54 0 0 0 3.9 0 2 2 0 0 1-3.9 0Z" clipRule="evenodd" /></svg>
                      } label="Notifications" onClick={() => go("/settings/notifications")} />
                    ) : null}
                  </div>

                  <ThemeChoice />

                  {/* Admin section */}
                  {role === "ADMIN" && !platformOnly && (
                    <div className="border-t border-[var(--dc-line)] py-1">
                      <MenuItem icon={
                        <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4"><path d="M11 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/><path d="M2.046 15.253c-.18.01-.34-.092-.382-.266a6.5 6.5 0 0 1 11.672 0c-.042.174-.202.276-.382.266a34.816 34.816 0 0 0-10.908 0Z"/><path d="M16.75 9.5a.75.75 0 0 0-1.5 0v1.25H14a.75.75 0 0 0 0 1.5h1.25V13.5a.75.75 0 0 0 1.5 0v-1.25H18a.75.75 0 0 0 0-1.5h-1.25V9.5Z"/></svg>
                      } label="Manage users" onClick={() => go("/settings/users")} />
                    </div>
                  )}

                  {/* Platform admin */}
                  {isPlatformAdmin && (
                    <div className="border-t border-[var(--dc-line)] py-1">
                      <Link
                        role="menuitem"
                        href="/platform"
                        className="flex min-h-10 w-full items-center gap-2.5 px-3 py-2 text-[0.75rem] font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)]/8"
                        onClick={closeMenu}
                      >
                        <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                          <path fillRule="evenodd" d="M9.661 2.237a.531.531 0 0 1 .678 0 11.947 11.947 0 0 0 7.078 2.749.5.5 0 0 1 .479.425c.069.52.104 1.05.104 1.589 0 5.162-3.26 9.563-7.834 11.256a.48.48 0 0 1-.332 0C5.26 16.563 2 12.162 2 7c0-.538.035-1.069.104-1.589a.5.5 0 0 1 .48-.425 11.947 11.947 0 0 0 7.077-2.749Z" clipRule="evenodd" />
                        </svg>
                        Platform
                      </Link>
                    </div>
                  )}

                  {/* Sign out */}
                  <div className="border-t border-[var(--dc-line)] py-1">
                    <button
                      role="menuitem"
                      type="button"
                      disabled={isSigningOut}
                      onClick={async () => {
                        setIsSigningOut(true);
                        const result = await authClient.signOut();
                        if (result.error) {
                          toast.error(result.error.message || "Sign out failed");
                          setIsSigningOut(false);
                          return;
                        }
                        closeMenu();
                        router.push("/login");
                        router.refresh();
                      }}
                      className="flex min-h-10 w-full items-center gap-2.5 px-3 py-2 text-[0.75rem] font-semibold text-red-600 transition hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
                    >
                      <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                        <path fillRule="evenodd" d="M3 4.25A2.25 2.25 0 0 1 5.25 2h5.5A2.25 2.25 0 0 1 13 4.25v2a.75.75 0 0 1-1.5 0v-2a.75.75 0 0 0-.75-.75h-5.5a.75.75 0 0 0-.75.75v11.5c0 .414.336.75.75.75h5.5a.75.75 0 0 0 .75-.75v-2a.75.75 0 0 1 1.5 0v2A2.25 2.25 0 0 1 10.75 18h-5.5A2.25 2.25 0 0 1 3 15.75V4.25Z" clipRule="evenodd" />
                        <path fillRule="evenodd" d="M19 10a.75.75 0 0 0-.75-.75H8.704l1.048-1.08a.75.75 0 1 0-1.004-1.115l-2.5 2.571a.75.75 0 0 0 0 1.05l2.5 2.572a.75.75 0 1 0 1.004-1.116l-1.048-1.079h9.546A.75.75 0 0 0 19 10Z" clipRule="evenodd" />
                      </svg>
                      {isSigningOut ? "Signing out…" : "Sign out"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

    </>
  );
}

/* ── Menu item helper ─────────────────────────────────────────────────────── */
function MenuItem({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      role="menuitem"
      type="button"
      className="flex w-full items-center gap-2.5 px-3.5 py-1.5 text-[0.75rem] font-medium text-[var(--dc-ink)] transition hover:bg-[var(--dc-panel-2)]"
      onClick={onClick}
    >
      <span className="shrink-0 text-[var(--dc-ink-3)]">{icon}</span>
      {label}
    </button>
  );
}

/* ── Theme choice ─────────────────────────────────────────────────────────── */
const THEME_OPTIONS: { key: Theme; label: string; swatch: string }[] = [
  { key: "system", label: "System", swatch: "linear-gradient(135deg,#F5F3EF 0 50%,#0B1220 50% 100%)" },
  { key: "light", label: "Light", swatch: "#F5F3EF" },
  { key: "blackgold", label: "Black and gold", swatch: "linear-gradient(135deg,#0A0A0A 0 58%,#C9A227 58% 100%)" },
  { key: "navy", label: "Navy and gold", swatch: "linear-gradient(135deg,#0B1220 0 58%,#C9A227 58% 100%)" },
];

/**
 * The theme choice inside the profile menu: how the app looks is the
 * person's own setting, so it sits with them rather than in the top bar.
 * The menu stays open after a pick so the change can be seen at once.
 */
function ThemeChoice() {
  const { theme, setTheme } = useTheme();
  const active = THEME_OPTIONS.find((o) => o.key === theme) ?? THEME_OPTIONS[0];

  return (
    <div className="border-t border-[var(--dc-line)] px-3.5 py-2.5" role="group" aria-label="Appearance">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[0.75rem] font-medium text-[var(--dc-ink)]">Appearance</p>
        <p className="truncate text-[0.6875rem] text-[var(--dc-ink-3)]">{active.label}</p>
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        {THEME_OPTIONS.map((o) => {
          const isActive = o.key === theme;
          return (
            <button
              key={o.key}
              type="button"
              role="menuitemradio"
              aria-checked={isActive}
              aria-label={o.label}
              title={o.label}
              onClick={() => setTheme(o.key)}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] p-0 transition hover:bg-[var(--dc-panel-2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--dc-accent)] ${isActive ? "bg-[var(--dc-panel-2)]" : ""}`}
            >
              <span
                className={`h-6 w-6 shrink-0 rounded-full ring-1 ring-black/15 dark:ring-white/15 ${isActive ? "outline outline-2 outline-offset-2 outline-[var(--dc-accent)]" : ""}`}
                style={{ background: o.swatch }}
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

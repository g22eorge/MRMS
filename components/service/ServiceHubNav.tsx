"use client";

import Link from "next/link";

import { ScrollStrip } from "@/components/shared/ScrollStrip";
import { usePathname } from "next/navigation";

import { SERVICE_ROUTES, SERVICE_NAV } from "@/lib/service/routes";
import { canFollow, type LinkUser } from "@/lib/nav/page-guards";

function isActive(pathname: string, href: string) {
  // Overview must not stay lit on the sub-module routes.
  if (href === SERVICE_ROUTES.home) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Service hub tab bar — the same tab-pill nav rendered at the top of every
 * service page (Overview / Field / Technicians / Complaints) so the module
 * reads as one hub (like the Finance/Documents shells). The sub-modules are
 * top-level routes, so this is dropped inline per page rather than via layout.
 */
export function ServiceHubNav({ viewer, workersLabel }: { viewer: LinkUser; /** A trade's word for its workers, in place of "Technicians". */ workersLabel?: string }) {
  const pathname = usePathname();
  // Only the sections this person can open; a single tab is no hub at all.
  const tabs = SERVICE_NAV.filter((item) => canFollow(item.href, viewer));
  if (tabs.length < 2) return null;
  return (
    <ScrollStrip label="Service sections" className="flex gap-1.5 border-b border-[var(--line)] pb-3">
      {tabs.map((item) => {
        const selected = isActive(pathname, item.href);
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={selected ? "page" : undefined}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-[0.8125rem] font-semibold transition ${
              selected
                ? "bg-[var(--accent)] text-black"
                : "text-[var(--ink-muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            }`}
          >
            {item.key === "technicians" && workersLabel ? workersLabel : item.label}
          </Link>
        );
      })}
    </ScrollStrip>
  );
}

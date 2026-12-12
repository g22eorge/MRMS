"use client";

/**
 * Which site this is, for what it shows as its own name and logo.
 *
 * care.eagleinfosolutions.com is Eagle Info's own shop and shows Eagle Info
 * Solutions; every other host (app.eagleinfosolutions.com, a commercial
 * domain, localhost) is the Duukar product. Decided once per request in the
 * root layout from the host (lib/org.ts, isCareDomain).
 */
import { createContext, useContext } from "react";

export type Site = "care" | "app";

const SiteContext = createContext<Site>("app");

export function SiteBrandProvider({ site, children }: { site: Site; children: React.ReactNode }) {
  return <SiteContext.Provider value={site}>{children}</SiteContext.Provider>;
}

export function useSite(): Site {
  return useContext(SiteContext);
}

/** The name the site calls itself. */
export function siteName(site: Site): string {
  return site === "care" ? "Eagle Info Solutions" : "Duukar";
}

export function useSiteName(): string {
  return siteName(useSite());
}

/** The site's own name as text, for server pages that cannot call the hook. */
export function SiteName() {
  return <>{useSiteName()}</>;
}

/**
 * The product credit line. Care is Eagle Info's shop running on Duukar, so it
 * says so; on the product's own site the name alone is enough.
 */
export function SiteCredit({ withYear = false }: { withYear?: boolean }) {
  const site = useSite();
  const year = withYear ? `© ${new Date().getFullYear()} ` : "";
  // Duukar stands on its own name: its pages and the businesses on it never
  // name Eagle Info.
  if (site === "app") return <>{withYear ? `${year}Duukar` : "Powered by Duukar"}</>;
  // With the year it signs a page (sign-in); without, it sits under the
  // business's own name in the sidebar, so the credit alone is enough.
  return <>{withYear ? `${year}Eagle Info Solutions · Powered by Duukar` : "Powered by Duukar"}</>;
}

/**
 * Visitor numbers for the repair shop's public pages, through Umami Cloud.
 *
 * Runs on care.eagleinfosolutions.com only: never on Duukar's addresses, which
 * run this same code, and never on a staff, sign-in or client-portal page. A
 * page is counted only if it is listed in `countedPage`, so a new page is left
 * out until someone adds it.
 *
 * The count is sent from here rather than by Umami's own script, so no outside
 * code runs beside customer details. It carries the page's general address and
 * nothing else from it: no job number, search parameters, page title or form
 * contents. No cookies.
 */

/** Umami > Settings > Websites. Shared with www.eagleinfosolutions.com; filter by Hostname. Not a secret. */
const WEBSITE_ID = "fb325a4e-ac45-411e-9561-9e8e3be545a1";

export const COUNTED_HOST = "care.eagleinfosolutions.com";
/** Allowed in the Content-Security-Policy for COUNTED_HOST only (next.config.ts). */
export const COUNT_ORIGIN = "https://gateway.umami.is";

export type CountedEvent = "Repair request sent" | "Repair status seen";

const COUNTED_PAGES = new Set(["/", "/status", "/feedback", "/privacy", "/terms"]);

/** The address to count a page under, or null when the page must not be counted. */
export function countedPage(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (COUNTED_PAGES.has(path)) return path;
  // The rest of this address is the customer's job number.
  if (path.startsWith("/status/")) return "/status/job";
  return null;
}

/** Only which website sent the visitor: its address, never the page or search on it. */
export function referringSite(referrer: string): string {
  try {
    const url = new URL(referrer);
    return /^https?:$/.test(url.protocol) && url.hostname !== COUNTED_HOST ? `${url.origin}/` : "";
  } catch {
    return "";
  }
}

export type Visit = { hostname: string; pathname: string; referrer: string; language: string; screen: string };

/** What would be sent for this visit, or null when nothing may be. */
export function countBody(visit: Visit, event?: CountedEvent) {
  const url = visit.hostname === COUNTED_HOST ? countedPage(visit.pathname) : null;
  if (!url) return null;
  return {
    type: "event",
    payload: {
      website: WEBSITE_ID,
      hostname: COUNTED_HOST,
      url,
      referrer: referringSite(visit.referrer),
      language: visit.language,
      screen: visit.screen,
      ...(event ? { name: event } : {}),
    },
  };
}

/** The browser keeps the first referrer for the whole visit, so it goes with the first page view only. */
let referrerSent = false;

/** Count a page view, or an event on the page. Never throws: counting must not break a page. */
export function sendCount(event?: CountedEvent) {
  try {
    const body = countBody(
      {
        hostname: window.location.hostname,
        pathname: window.location.pathname,
        referrer: event || referrerSent ? "" : document.referrer,
        language: navigator.language,
        screen: `${window.screen.width}x${window.screen.height}`,
      },
      event,
    );
    if (!body) return;
    if (!event) referrerSent = true;
    void fetch(`${COUNT_ORIGIN}/api/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "omit",
      referrerPolicy: "no-referrer",
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Same reason.
  }
}

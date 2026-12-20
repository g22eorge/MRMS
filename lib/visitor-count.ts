/**
 * Visitor numbers for the public pages, through Umami Cloud.
 *
 * Runs on two sites: the repair shop (care.eagleinfosolutions.com) and Duukar's
 * own pages (duukar.com). Never on a business's own address, which runs this
 * same code, and never on a staff, sign-in or client-portal page. A page is
 * counted only if it is listed in `countedPage` or `duukarPage`, so a new page
 * is left out until someone adds it.
 *
 * The count is sent from here rather than by Umami's own script, so no outside
 * code runs beside customer details. It carries the page's general address and
 * nothing else from it: no job number, page title or form contents. On
 * duukar.com the campaign tags (utm_source and the rest) go with the first page
 * view, so Umami can show which link or banner sent the visit; no other search
 * parameter is ever sent. No cookies.
 */

/** Umami > Settings > Websites. Shared with www.eagleinfosolutions.com; filter by Hostname. Not a secret. */
const WEBSITE_ID = "fb325a4e-ac45-411e-9561-9e8e3be545a1";

export const COUNTED_HOST = "care.eagleinfosolutions.com";
/** Duukar's own pages. Counted under the hostname duukar.com: in Umami, filter by Hostname. */
export const DUUKAR_HOST = "duukar.com";
export const DUUKAR_HOSTS = [DUUKAR_HOST, `www.${DUUKAR_HOST}`];
/** Every address that may send counts. */
export const COUNTING_HOSTS = [COUNTED_HOST, ...DUUKAR_HOSTS];
/** Allowed in the Content-Security-Policy for COUNTING_HOSTS only (next.config.ts). */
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

/** The Duukar page to count, or null when the page must not be counted. */
export function duukarPage(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (["/", "/privacy", "/terms"].includes(path)) return path;
  if (/^\/for\/[a-z0-9-]{1,60}$/.test(path)) return path;
  return null;
}

const CAMPAIGN_TAGS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];

/** The campaign tags from a page address, and nothing else from it, as "?utm_source=..." or "". */
export function campaignTags(search: string): string {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return "";
  }
  const kept = new URLSearchParams();
  for (const tag of CAMPAIGN_TAGS) {
    const value = params.get(tag)?.trim().slice(0, 100);
    if (value) kept.set(tag, value);
  }
  const query = kept.toString();
  return query ? `?${query}` : "";
}

/** Only which website sent the visitor: its address, never the page or search on it. */
export function referringSite(referrer: string): string {
  try {
    const url = new URL(referrer);
    return /^https?:$/.test(url.protocol) && !COUNTING_HOSTS.includes(url.hostname) ? `${url.origin}/` : "";
  } catch {
    return "";
  }
}

export type Visit = {
  hostname: string;
  pathname: string;
  /** The page address's search part. Read on duukar.com only, for campaign tags. */
  search?: string;
  referrer: string;
  language: string;
  screen: string;
};

/** Which site a visit is on, the page to count it under, or null when nothing may be sent. */
function countedVisit(visit: Visit, event?: CountedEvent): { hostname: string; url: string } | null {
  if (visit.hostname === COUNTED_HOST) {
    const url = countedPage(visit.pathname);
    return url ? { hostname: COUNTED_HOST, url } : null;
  }
  // The repair shop's events are its own; Duukar's pages send page views only.
  if (DUUKAR_HOSTS.includes(visit.hostname) && !event) {
    const page = duukarPage(visit.pathname);
    return page ? { hostname: DUUKAR_HOST, url: page + campaignTags(visit.search ?? "") } : null;
  }
  return null;
}

/** What would be sent for this visit, or null when nothing may be. */
export function countBody(visit: Visit, event?: CountedEvent) {
  const counted = countedVisit(visit, event);
  if (!counted) return null;
  return {
    type: "event",
    payload: {
      website: WEBSITE_ID,
      hostname: counted.hostname,
      url: counted.url,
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
        // Campaign tags, like the referrer, belong to the first page view only.
        search: event || referrerSent ? "" : window.location.search,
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

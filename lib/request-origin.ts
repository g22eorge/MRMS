/**
 * Whether a request began on another site, from the browser's own
 * Sec-Fetch-Site header. Same-origin requests, and ones with no origin at all
 * (an address typed or bookmarked, or a client that does not send the header),
 * are not from another site.
 */
export function arrivedFromAnotherSite(secFetchSite: string | null) {
  return secFetchSite === "cross-site" || secFetchSite === "same-site";
}

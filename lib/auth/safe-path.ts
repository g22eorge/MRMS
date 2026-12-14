/** Set by proxy.ts: the page asked for, which a page cannot otherwise see. */
export const ASKED_PAGE_HEADER = "x-asked-page";

/**
 * Where to go after signing in: a page of this app, or the dashboard.
 *
 * The value comes from a link (/login?callbackURL=...), so anyone can write
 * it. It is read the way a browser reads it, which drops tabs and treats a
 * backslash as a slash: "/<tab>/evil.example" is another site, not a page here.
 */
export function pageAfterSignIn(requested: unknown): string {
  const home = "/dashboard";
  if (typeof requested !== "string" || !requested.startsWith("/")) return home;
  try {
    const here = "http://app.invalid";
    const url = new URL(requested, here);
    // Resolved first, so "/x/..//evil.example" is judged by where it ends up.
    if (url.origin !== here || url.pathname.startsWith("//")) return home;
    if (/^\/(api|login)(\/|$)/i.test(url.pathname)) return home;
    return url.pathname + url.search;
  } catch {
    return home;
  }
}

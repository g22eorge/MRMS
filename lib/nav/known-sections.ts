/**
 * The first part of every address this app serves ("/jobs/123" -> "jobs").
 *
 * The proxy sends a signed-out visitor to sign-in for an address that starts
 * with one of these, and lets any other address through so Next answers it
 * with the not-found page: a mistyped link says "not found" instead of asking
 * someone to sign in to a page that does not exist.
 *
 * tests/unit/unknown-address.test.ts lists the folders under app/ and the
 * redirect sources in next.config and fails if one is missing here, because a
 * section left out would reach its page without the proxy's sign-in check
 * (the page's own session check would still refuse it).
 */
export const KNOWN_TOP_SEGMENTS: ReadonlySet<string> = new Set([
  // app/(app)
  "admin", "ai-insights", "clients", "communications", "complaints", "dashboard", "documents", "field", "finance", "help",
  "intake", "inventory", "jobs", "more", "payables", "payout-followups", "pos", "reports", "sales", "service",
  "settings", "stock", "targets", "technicians", "warranty",
  // app/(auth), app/(onboarding), app/(platform), app/(portal), app/(public), app/(legal)
  "change-password", "forgot-password", "invite", "login", "register", "reset-password", "onboarding", "platform",
  "portal", "feedback", "for", "privacy", "terms",
  // app/
  "address", "api", "company", "doc", "pwa-icon", "repair", "status", "unsubscribe", ".well-known",
  // next.config redirects
  "app", "outbox", "profile", "repair-request",
]);

export function isKnownAddress(pathname: string): boolean {
  const first = pathname.split("/").filter(Boolean)[0] ?? "";
  return first === "" || KNOWN_TOP_SEGMENTS.has(first.toLowerCase());
}

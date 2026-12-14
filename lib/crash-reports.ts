import { fingerprintOf, pathOnly, withoutAddresses } from "@/lib/error-events";

/**
 * What a browser said when a page crashed, made safe to keep and to email.
 *
 * Anyone can post to the route behind this, so nothing in it is trusted: the
 * lengths are cut, and email addresses, phone numbers and web links go. What is
 * emailed also goes through withoutLinks.
 */
export type CrashReport = { message: string; stack: string | null; path: string | null; route: string; fingerprint: string };

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\0/g, "").slice(0, max).trim() : "");

/** A sign-in, invite or status address can hold a secret as one long part. */
function withoutSecrets(path: string): string {
  return path.split("/").map((part) => (part.length >= 22 && /[0-9A-Z]/.test(part) ? "[id]" : part)).join("/");
}

/** /jobs/EIS-JOB-2026-12-0009 and /jobs/EIS-JOB-2026-12-0010 are one page. */
export function routeOf(path: string): string {
  return path.split("/").map((part) => (/\d/.test(part) ? "[id]" : part)).join("/");
}

/** For an email: a mail app turns "evil.example" into a link, and "evil . example" not. */
export function withoutLinks(words: string): string {
  return words.replace(/([a-z0-9-])\.(?=[a-z])/gi, "$1 . ");
}

export function readCrashReport(body: unknown): CrashReport | null {
  if (!body || typeof body !== "object") return null;
  const raw = body as Record<string, unknown>;
  const message = withoutAddresses(text(raw.message, 500)).replace(/\S*:\/\/\S+/g, "(link)");
  if (!message) return null;
  const asked = pathOnly(text(raw.path, 300));
  // An address of this site, not a link to another.
  const path = asked && /^(?!.*(?:\/\/|:))\//.test(asked) ? withoutAddresses(withoutSecrets(asked)) : null;
  const route = routeOf(path ?? "");
  return { message, stack: withoutAddresses(text(raw.stack, 4000)) || null, path, route, fingerprint: fingerprintOf(message, route) };
}

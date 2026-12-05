/**
 * The key in a rating or complaint link sent to a client. Those pages take no
 * sign-in, so the key is what shows the visitor was sent the link: it is
 * derived from the record and the server's secret, and cannot be worked out
 * from a job or complaint number alone. Nothing is stored.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type FeedbackLinkKind = "job-rating" | "complaint-outcome";

function secret(): string {
  const value = process.env.BETTER_AUTH_SECRET;
  if (!value) throw new Error("BETTER_AUTH_SECRET is not set; feedback links cannot be signed");
  return value;
}

export function feedbackKey(kind: FeedbackLinkKind, recordId: string): string {
  return createHmac("sha256", secret()).update(`feedback:${kind}:${recordId}`).digest("base64url").slice(0, 22);
}

export function feedbackKeyMatches(kind: FeedbackLinkKind, recordId: string, given: string | null | undefined): boolean {
  if (!given) return false;
  const expected = Buffer.from(feedbackKey(kind, recordId));
  const actual = Buffer.from(given);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

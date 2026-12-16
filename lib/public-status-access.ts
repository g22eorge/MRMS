import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Who may see a job on the public status page.
 *
 * The page is reached by a job number, and job numbers run in sequence, so the
 * number alone proves nothing. The visitor also gives the last four digits of
 * the phone number the job was booked under; once they have, their browser
 * keeps a signed pass for that one job so they are not asked again.
 */
const PASS_DAYS = 90;

function secret(): string {
  const value = process.env.BETTER_AUTH_SECRET;
  if (!value) throw new Error("BETTER_AUTH_SECRET is not set");
  return value;
}

function sign(jobId: string): string {
  return createHmac("sha256", secret()).update(`public-status:${jobId}`).digest("base64url");
}

export function statusPassCookieName(jobId: string): string {
  return `jst_${createHmac("sha256", "cookie-name").update(jobId).digest("hex").slice(0, 16)}`;
}

export function statusPassValue(jobId: string): string {
  return sign(jobId);
}

export function statusPassIsValid(jobId: string, value: string | undefined | null): boolean {
  if (!value) return false;
  const expected = Buffer.from(sign(jobId));
  const given = Buffer.from(value);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export const STATUS_PASS_MAX_AGE_SECONDS = PASS_DAYS * 24 * 60 * 60;

/** Do these four digits end the phone number on file? */
export function phoneTailMatches(phoneOnFile: string | null | undefined, typed: string): boolean {
  const onFile = (phoneOnFile ?? "").replace(/\D/g, "");
  const given = typed.replace(/\D/g, "");
  if (onFile.length < 4 || given.length !== 4) return false;
  const tail = Buffer.from(onFile.slice(-4));
  return timingSafeEqual(tail, Buffer.from(given));
}

/**
 * A job number as a client types it on the "Track your repair" form. Job
 * numbers are stored in capitals (EIS-JOB-2612-0005, older ones EIS/JOB/2026/11/0005); people
 * type them in lower case, with spaces, or paste the whole tracking link.
 */
export function normalizeJobNumberInput(typed: string): string {
  let value = typed.trim();
  const fromLink = value.match(/\/status\/(.+)$/i);
  if (fromLink) value = fromLink[1];
  try {
    value = decodeURIComponent(value);
  } catch {
    // Not URL-encoded; use it as typed.
  }
  return value
    .replace(/[?#].*$/, "")
    .replace(/\s+/g, "")
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .toUpperCase();
}

/** The public page for one job: slash-form numbers stay as path segments. */
export function statusPathFor(jobNumber: string): string {
  return `/status/${jobNumber.split("/").map(encodeURIComponent).join("/")}`;
}

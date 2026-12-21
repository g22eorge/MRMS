import { createHash } from "node:crypto";

/**
 * Refuse passwords that appear in public leak lists (Have I Been Pwned's
 * Pwned Passwords). Only the first five characters of the password's SHA-1
 * hash leave the server, so the service never learns the password; it answers
 * with every leaked hash that starts the same way, and the match is made here.
 *
 * Used wherever a person chooses their own password: sign-up, reset, the
 * forced change, Settings -> Profile, and accepting an invite. Passwords an
 * administrator sets for someone else are temporary and changed at first
 * sign-in, so they are not checked.
 *
 * When the service cannot be reached the password is allowed: a leak check
 * that fails closed would stop every sign-up while the service is down.
 * PASSWORD_LEAK_CHECK=off turns the check off.
 */

export const LEAKED_PASSWORD_MESSAGE =
  "That password has appeared in a public data leak, so others may try it. Choose a different one.";

const RANGE_URL = "https://api.pwnedpasswords.com/range/";

/** The number of times this hash suffix appears in a range answer. Pure. */
export function leakCount(rangeBody: string, hashSuffix: string): number {
  const wanted = `${hashSuffix.toUpperCase()}:`;
  for (const line of rangeBody.split(/\r?\n/)) {
    if (line.toUpperCase().startsWith(wanted)) {
      const n = Number(line.slice(wanted.length).trim());
      return Number.isFinite(n) ? n : 0;
    }
  }
  return 0;
}

export async function passwordIsLeaked(
  password: string,
  fetcher: typeof fetch = fetch,
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  if (!password || env.PASSWORD_LEAK_CHECK === "off") return false;
  const sha1 = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  try {
    const res = await fetcher(`${RANGE_URL}${sha1.slice(0, 5)}`, {
      headers: { "Add-Padding": "true", "User-Agent": "Duukar password check" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return false;
    return leakCount(await res.text(), sha1.slice(5)) > 0;
  } catch {
    return false;
  }
}

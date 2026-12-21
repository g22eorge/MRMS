/**
 * A robot check (Cloudflare Turnstile) on sign-up, so a script cannot open
 * accounts by the thousand.
 *
 * Off until both keys are set on the server, from a Turnstile widget made in
 * Cloudflare for duukar.com:
 *   TURNSTILE_SITE_KEY    shown to the browser by the register page
 *   TURNSTILE_SECRET_KEY  used here to ask Cloudflare whether the check passed
 * The register form sends the browser's answer in the x-captcha-response
 * header, and proxy.ts refuses a sign-up without a passing one.
 */

export const ROBOT_CHECK_HEADER = "x-captcha-response";
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function robotCheckSiteKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const site = env.TURNSTILE_SITE_KEY?.trim();
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  return site && secret ? site : null;
}

export function robotCheckOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return robotCheckSiteKey(env) !== null;
}

/**
 * Ask Cloudflare whether this answer passed. No answer, a failed one, or no
 * reply from Cloudflare all count as not passed: the person can try again,
 * a script cannot slip through while the check is down.
 */
export async function robotCheckPassed(
  answer: string | null,
  ip: string | null,
  fetcher: typeof fetch = fetch,
  env: NodeJS.ProcessEnv = process.env,
): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  if (!answer || answer.length > 2048) return false;
  try {
    const body = new URLSearchParams({ secret, response: answer });
    if (ip && ip !== "unknown") body.set("remoteip", ip);
    const res = await fetcher(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

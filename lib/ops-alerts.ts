/**
 * Emails the owner when something goes wrong that they would otherwise learn
 * of from a customer: a new error on the server, or a burst of failed sign-ins
 * that looks like someone guessing passwords.
 *
 * Goes to OPS_ALERT_EMAIL, or to REPAIR_REQUEST_ALERT_EMAIL (the inbox that
 * already gets crash and repair request alerts) when that is not set. Nothing
 * is sent when neither is set. Each kind is capped so an outage cannot flood
 * the inbox: one email per distinct error a day and ten in all a day; one
 * burst alert an hour; one paused-account alert per account an hour.
 * An alert never raises an error of its own.
 */

export const SIGN_IN_BURST = { limit: 30, windowMs: 10 * 60_000 };

export function opsAlertTo(env: NodeJS.ProcessEnv = process.env): string | null {
  return env.OPS_ALERT_EMAIL?.trim() || env.REPAIR_REQUEST_ALERT_EMAIL?.trim() || null;
}

async function allowed(key: string, limit: number, windowMs: number): Promise<boolean> {
  const { checkRateLimit } = await import("@/lib/rate-limit");
  return (await checkRateLimit(key, { limit, windowMs })).allowed;
}

/** A server error, at most once a day for each distinct one. */
export async function alertServerError(input: { message: string; route: string | null; fingerprint: string }): Promise<void> {
  try {
    const to = opsAlertTo();
    if (!to) return;
    if (!(await allowed(`ops-alert:err:${input.fingerprint}`, 1, 86_400_000))) return;
    if (!(await allowed("ops-alert:err-all", 10, 86_400_000))) return;
    const { sendOpsAlert } = await import("@/lib/email");
    await sendOpsAlert(to, "A page failed on the server", [
      `Where: ${input.route || "an unknown page"}`,
      `What: ${input.message}`,
      "Later failures of the same kind today are counted on the platform console's Errors page, not emailed.",
    ]);
  } catch {
    // An alert must never raise an error of its own.
  }
}

/**
 * Called on each failed sign-in. Counts them across every account; past 30 in
 * ten minutes, someone is likely guessing, and the owner hears once an hour.
 * When this account's own sign-in has just been paused, the owner hears that
 * too, once an hour for the account.
 */
export async function noteFailedSignIn(email: string, accountPaused: boolean): Promise<void> {
  try {
    const to = opsAlertTo();
    const burst = !(await allowed("signin-fail-all", SIGN_IN_BURST.limit, SIGN_IN_BURST.windowMs));
    if (!to) return;
    const { sendOpsAlert } = await import("@/lib/email");
    if (burst && (await allowed("ops-alert:signin-burst", 1, 3_600_000))) {
      await sendOpsAlert(to, "Many failed sign-ins on Duukar", [
        `More than ${SIGN_IN_BURST.limit} sign-ins failed in the last ten minutes, across all accounts.`,
        "Someone may be guessing passwords. Each account pauses after ten wrong tries, and each internet address is slowed.",
      ]);
    }
    if (accountPaused && email && (await allowed(`ops-alert:paused:${email.trim().toLowerCase()}`, 1, 3_600_000))) {
      await sendOpsAlert(to, "A Duukar account's sign-in was paused", [
        `Sign-in for ${email.trim().toLowerCase()} is paused for fifteen minutes after ten wrong passwords.`,
        "If that person was not trying to sign in, ask them to change their password and turn on two-step sign-in.",
      ]);
    }
  } catch {
    // An alert must never raise an error of its own.
  }
}

import { suspensionMessage, type OrgAccess } from "@/lib/billing-access";

/**
 * A write refused because the person or the workspace is read-only.
 *
 * In production the framework strips a server error's message before it
 * reaches the browser and keeps only its `digest`. So the reason is carried in
 * the digest, and the error pages turn it back into words with
 * {@link readOnlyMessage}; without that the person saw "could not load this
 * page" and a reference number for something that was working as intended.
 */

const PREFIX = "READ_ONLY:";
const ACCOUNT = "Your account is read-only, so nothing was changed. Ask an administrator if you need to make changes.";

type Reason = "ACCOUNT" | NonNullable<OrgAccess["reason"]>;
const REASONS: readonly Reason[] = ["ACCOUNT", "INACTIVE", "TRIAL_EXPIRED", "PAST_DUE", "CANCELLED"];

const say = (reason: Reason) =>
  reason === "ACCOUNT" ? ACCOUNT : suspensionMessage({ isSuspended: true, reason }) ?? "This workspace is read-only.";

/** The error to throw. Its message is kept for logs and for callers that show it inline. */
export function readOnlyRefusal(reason: Reason, message: string): Error {
  return Object.assign(new Error(message), { digest: `${PREFIX}${reason}` });
}

/**
 * A write refused because its part of the app is switched off for the
 * business (Settings -> Billing, modules). Carried in the digest for the same
 * reason as a read-only refusal.
 */
const MODULE_PREFIX = "MODULE_OFF:";
export const MODULE_OFF_MESSAGE =
  "This part of the app is switched off for your business, so nothing was changed. An administrator can switch it on in Settings, Billing.";

export function moduleOffRefusal(module: string): Error {
  return Object.assign(new Error(MODULE_OFF_MESSAGE), { digest: `${MODULE_PREFIX}${module}` });
}

/** The words for a read-only or switched-off refusal's digest; null for any other error. */
export function readOnlyMessage(digest: string | null | undefined): string | null {
  if (digest?.startsWith(MODULE_PREFIX)) return MODULE_OFF_MESSAGE;
  if (!digest?.startsWith(PREFIX)) return null;
  const reason = digest.slice(PREFIX.length) as Reason;
  return REASONS.includes(reason) ? say(reason) : null;
}

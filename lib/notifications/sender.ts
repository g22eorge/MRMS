import { EIS_ORG_ID } from "@/lib/org";

/**
 * The From address for an email sent on behalf of an organisation.
 *
 * Eagle Info's own shop (care) keeps the sender it has always had. Every
 * Duukar business sends from DUUKAR_EMAIL_FROM (e.g. "Duukar
 * <hello@duukar.com>") once that is set, which happens only after the domain
 * is verified with Resend; until then this returns undefined and the caller's
 * existing sender applies.
 *
 * Decided by the organisation, not by the process: one scheduler drives both
 * sites through care's process, so a Duukar business's campaign or reminder is
 * often sent from there.
 */
export function senderForOrg(
  orgId: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): string | undefined {
  if (orgId === EIS_ORG_ID) return undefined;
  return duukarSender(env);
}

/** Duukar's own account emails: sign-up, trial, billing, password reset. */
export function duukarSender(env: Record<string, string | undefined> = process.env): string | undefined {
  const value = env.DUUKAR_EMAIL_FROM?.trim();
  return value ? value : undefined;
}

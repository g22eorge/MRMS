import { EIS_ORG_ID } from "@/lib/org";
import { prisma } from "@/lib/prisma";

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

/**
 * `senderForOrg` with the business's own name in front of the address, so its
 * client sees who is writing: "Kato Repairs" <hello@duukar.com>.
 */
export async function senderNamedForOrg(orgId: string | null | undefined): Promise<string | undefined> {
  const sender = senderForOrg(orgId);
  if (!sender || !orgId) return sender;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } }).catch(() => null);
  return withSenderName(sender, org?.name);
}

/** The address client and alert emails go from when nothing else is configured. */
export const DEFAULT_ALERTS_FROM = "Duukar Alerts <alerts@app.eagleinfosolutions.com>";

/**
 * The From line for an email to a business's client: the business's own name
 * on whichever address sends for it (design review AH1c).
 */
export async function clientSenderForOrg(
  orgId: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): Promise<string | undefined> {
  const address = senderForOrg(orgId, env) || env.RESEND_ALERTS_FROM?.trim() || env.RESEND_FROM?.trim() || DEFAULT_ALERTS_FROM;
  if (!orgId) return address;
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } }).catch(() => null);
  return withSenderName(address, org?.name);
}

/** Put a name on a From address. A name that leaves nothing printable changes nothing. */
export function withSenderName(sender: string, name: string | null | undefined): string {
  const address = /<([^<>]+)>\s*$/.exec(sender)?.[1]?.trim() ?? sender.trim();
  // Quotes, brackets and line breaks would end the name or start a new header.
  const clean = (name ?? "").replace(/[\u0000-\u001f\u007f"<>\\]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 70);
  return clean ? `"${clean}" <${address}>` : sender;
}

/** Duukar's own account emails: sign-up, trial, billing, password reset. */
export function duukarSender(env: Record<string, string | undefined> = process.env): string | undefined {
  const value = env.DUUKAR_EMAIL_FROM?.trim();
  return value ? value : undefined;
}

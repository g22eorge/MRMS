import { commercialOrigin } from "@/lib/commercial-domain";
import { EIS_ORG_ID } from "@/lib/org";

/**
 * The address to build a link on for one business's clients or staff.
 *
 * Decided by the business, not by the process: one scheduler drives both sites
 * through care's process, so the process's own address would put Eagle Info's
 * domain in another business's message. Both processes share the database and
 * the link-signing secret, so a link opens on either.
 *
 * COMMERCIAL_APP_URL unset (development, a single install) means there is one
 * address, the process's own. Empty when none is configured: callers leave the
 * link out.
 */
export function linkOriginForOrg(
  orgId: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): string {
  if (orgId && orgId !== EIS_ORG_ID && env.COMMERCIAL_APP_URL?.trim()) return commercialOrigin(env);
  return (env.NEXT_PUBLIC_APP_URL?.trim() || env.APP_URL?.trim() || "").replace(/\/$/, "");
}

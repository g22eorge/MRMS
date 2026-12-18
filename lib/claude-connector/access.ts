import { timingSafeEqual } from "node:crypto";

/**
 * Who may use the Claude connector (`/api/claude/mcp/<key>`).
 *
 * The connector is off unless both variables are set. It serves exactly one
 * organisation, the one named by CLAUDE_CONNECTOR_ORG_ID, and never takes an
 * org from the request, so it cannot read another tenant on app.
 * CLAUDE_CONNECTOR_HOST, when set, also limits it to one address (care).
 * Changing or removing CLAUDE_CONNECTOR_KEY switches every copy of the old
 * address off at once.
 */
export type ConnectorAccess = { orgId: string };

export const MIN_KEY_LENGTH = 32;

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function connectorAccess(
  key: string | undefined,
  host: string | null | undefined,
  env: Record<string, string | undefined> = process.env,
): ConnectorAccess | null {
  const expected = env.CLAUDE_CONNECTOR_KEY?.trim();
  const orgId = env.CLAUDE_CONNECTOR_ORG_ID?.trim();
  if (!expected || expected.length < MIN_KEY_LENGTH || !orgId) return null;
  if (!key || !sameSecret(key, expected)) return null;

  const onlyHost = env.CLAUDE_CONNECTOR_HOST?.trim().toLowerCase();
  if (onlyHost) {
    const actual = (host ?? "").split(":")[0].trim().toLowerCase();
    if (actual !== onlyHost) return null;
  }
  return { orgId };
}

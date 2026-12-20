import { createHmac, timingSafeEqual } from "node:crypto";

import { linkOriginForOrg } from "@/lib/org-links";

/**
 * The link at the foot of every campaign email that stops offers to that
 * person (owner, 2026-12-20). Campaign emails go out from a shared sending
 * address, so a reply never reached the business and there was no way to opt
 * out at all: the surest way for mail providers to block the address, which
 * would stop invoices and password resets too.
 *
 * The token names the business and the client or lead, and is signed with the
 * server's secret, so it cannot be changed to reach anyone else. It does not
 * expire: a person may open an old offer and still want out.
 */
type Payload = { o: string; k: "c" | "l"; i: string };

function sign(body: string): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set");
  return createHmac("sha256", secret).update(`campaign-unsubscribe:${body}`).digest("base64url");
}

export function unsubscribeToken(orgId: string, who: { clientId?: string | null; leadId?: string | null }): string | null {
  const payload: Payload | null = who.clientId
    ? { o: orgId, k: "c", i: who.clientId }
    : who.leadId
      ? { o: orgId, k: "l", i: who.leadId }
      : null;
  if (!payload) return null;
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readUnsubscribeToken(token: string): { orgId: string; kind: "client" | "lead"; id: string } | null {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined || token.length > 400) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
    if (typeof p.o !== "string" || typeof p.i !== "string" || (p.k !== "c" && p.k !== "l")) return null;
    return { orgId: p.o, kind: p.k === "c" ? "client" : "lead", id: p.i };
  } catch {
    return null;
  }
}

/** The address to put in the email, or null when the site has none configured. */
export function unsubscribeUrl(orgId: string, who: { clientId?: string | null; leadId?: string | null }, env: Record<string, string | undefined> = process.env): string | null {
  // Sign-in cannot work without the secret either, so this only bites a
  // half-configured test machine; there the email goes without the link.
  if (!env.BETTER_AUTH_SECRET) return null;
  const token = unsubscribeToken(orgId, who);
  const origin = linkOriginForOrg(orgId, env);
  return token && origin ? `${origin}/unsubscribe/${token}` : null;
}

/** The footer an offer email ends with. */
export function withUnsubscribeFooter(body: string, url: string | null): string {
  if (!url) return body;
  return `${body.trimEnd()}\n\n—\nTo stop getting these emails, open: ${url}`;
}

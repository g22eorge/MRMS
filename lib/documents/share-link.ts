import { createHmac, timingSafeEqual } from "node:crypto";

import { linkOriginForOrg } from "@/lib/org-links";

/**
 * A link a client can tap, from WhatsApp or anywhere, to open one document's
 * PDF with no sign-in: https://care.../doc/<token>.
 *
 * The token names the business, the document and the day it stops working,
 * and is signed with the server's secret, so it cannot be guessed or changed
 * to reach another document. Nothing is stored: a link works until it expires,
 * or until BETTER_AUTH_SECRET changes, which stops every link at once.
 * Opening one renders the document as it stands then (app/doc/[token]).
 */
export const DOCUMENT_LINK_DAYS = 30;

type Payload = { o: string; k: string; i: string; e: number; p?: string };

function secret(): string {
  const value = process.env.BETTER_AUTH_SECRET;
  if (!value) throw new Error("BETTER_AUTH_SECRET is not set");
  return value;
}

function sign(body: string): string {
  return createHmac("sha256", secret()).update(`document-link:${body}`).digest("base64url");
}

export function documentLinkToken(params: {
  orgId: string;
  kind: string;
  id: string;
  /** Printed as preparer on repair quotations, repair invoices and job cards. */
  preparedBy?: string | null;
  now?: Date;
  days?: number;
}): { token: string; expiresAt: Date } {
  const now = params.now ?? new Date();
  const expiresAt = new Date(now.getTime() + (params.days ?? DOCUMENT_LINK_DAYS) * 86_400_000);
  const payload: Payload = { o: params.orgId, k: params.kind, i: params.id, e: Math.floor(expiresAt.getTime() / 1000) };
  if (params.preparedBy?.trim()) payload.p = params.preparedBy.trim().slice(0, 80);
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { token: `${body}.${sign(body)}`, expiresAt };
}

export type DocumentLinkCheck =
  | { status: "ok"; orgId: string; kind: string; id: string; preparedBy: string | null }
  | { status: "expired" }
  | { status: "invalid" };

export function readDocumentLinkToken(token: string, now: Date = new Date()): DocumentLinkCheck {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined || token.length > 600) return { status: "invalid" };
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { status: "invalid" };
  let payload: Payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
  } catch {
    return { status: "invalid" };
  }
  if (typeof payload.o !== "string" || typeof payload.k !== "string" || typeof payload.i !== "string" || typeof payload.e !== "number") {
    return { status: "invalid" };
  }
  if (payload.e * 1000 < now.getTime()) return { status: "expired" };
  return { status: "ok", orgId: payload.o, kind: payload.k, id: payload.i, preparedBy: payload.p ?? null };
}

/** The full address to send, or null when the site has no address configured. */
export function documentLinkUrl(orgId: string, token: string, env: Record<string, string | undefined> = process.env): string | null {
  const origin = linkOriginForOrg(orgId, env);
  return origin ? `${origin}/doc/${token}` : null;
}

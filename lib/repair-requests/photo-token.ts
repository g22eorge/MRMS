import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Lets whoever has just sent a repair request add photos to it, for an hour.
 * They have no account, and a request's own id is not a secret worth trusting.
 */
const LASTS_MS = 60 * 60_000;

function sign(value: string): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("BETTER_AUTH_SECRET is not set; photo links cannot be signed");
  return createHmac("sha256", secret).update(`request-photo:${value}`).digest("base64url");
}

export function requestPhotoToken(requestId: string, now = Date.now()): string {
  const value = `${requestId}.${now + LASTS_MS}`;
  return `${value}.${sign(value)}`;
}

/** The request a token is for, or null when it is wrong or has ended. */
export function requestFromPhotoToken(token: string, now = Date.now()): string | null {
  const [requestId, until, signature, ...rest] = token.split(".");
  if (!requestId || !until || !signature || rest.length > 0) return null;
  const given = Buffer.from(signature);
  const right = Buffer.from(sign(`${requestId}.${until}`));
  if (given.length !== right.length || !timingSafeEqual(given, right)) return null;
  return Number(until) > now ? requestId : null;
}

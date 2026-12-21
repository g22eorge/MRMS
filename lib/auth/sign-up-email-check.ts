import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

/**
 * A new sign-up proves it owns its email before its workspace opens.
 *
 * Without this, anyone could open a business in someone else's name, and a
 * script could open thousands, each sending from the shared Duukar address.
 * The check sits in onboarding, not at sign-in: an account that already has a
 * business is never asked, invited staff join an existing business and never
 * reach onboarding, and Google cannot make an account (lib/auth.ts).
 *
 * A six-digit code is emailed, kept only as a keyed hash in the Verification
 * table for 15 minutes, and allows 5 wrong tries before a new code is needed.
 *
 * Off when the server cannot send email (no RESEND_API_KEY), since nobody
 * could then sign up at all, or when SIGNUP_EMAIL_CHECK=off.
 */

export const CODE_MINUTES = 15;
export const MAX_TRIES = 5;
const IDENTIFIER_PREFIX = "signup-email:";

export function signUpEmailCheckOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SIGNUP_EMAIL_CHECK !== "off" && Boolean(env.RESEND_API_KEY?.trim());
}

export function identifierFor(userId: string): string {
  return `${IDENTIFIER_PREFIX}${userId}`;
}

export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

function secret(): string {
  const value = process.env.BETTER_AUTH_SECRET;
  if (!value) throw new Error("BETTER_AUTH_SECRET is not set");
  return value;
}

/** Stored form: <hash>.<wrong tries>. The code itself is never stored. */
export function storedValue(userId: string, code: string, tries = 0): string {
  return `${hashCode(userId, code)}.${tries}`;
}

function hashCode(userId: string, code: string): string {
  return createHmac("sha256", secret()).update(`${userId}:${code}`).digest("base64url");
}

export function parseStored(value: string): { hash: string; tries: number } | null {
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const tries = Number(value.slice(dot + 1));
  if (!Number.isInteger(tries) || tries < 0) return null;
  return { hash: value.slice(0, dot), tries };
}

export type CodeCheck = "ok" | "wrong" | "expired" | "too_many" | "none" | "slow_down";

/** Pure comparison, so it can be tested without a database. */
export function compareCode(
  userId: string,
  typed: string,
  stored: { value: string; expiresAt: Date } | null,
  now = new Date(),
): CodeCheck {
  if (!stored) return "none";
  const parsed = parseStored(stored.value);
  if (!parsed) return "none";
  if (stored.expiresAt.getTime() <= now.getTime()) return "expired";
  if (parsed.tries >= MAX_TRIES) return "too_many";
  const clean = typed.replace(/\D/g, "");
  if (clean.length !== 6) return "wrong";
  const a = Buffer.from(hashCode(userId, clean));
  const b = Buffer.from(parsed.hash);
  return a.length === b.length && timingSafeEqual(a, b) ? "ok" : "wrong";
}

/**
 * Email a new code, replacing any earlier one. Limited to one a minute and
 * five an hour per account, so the page cannot be used to flood an inbox.
 */
export async function sendSignUpCode(user: { id: string; email: string; name?: string | null }): Promise<
  { sent: true } | { sent: false; reason: "wait" | "mail_failed" }
> {
  const { checkRateLimit } = await import("@/lib/rate-limit");
  const minute = await checkRateLimit(`signup-code:min:${user.id}`, { limit: 1, windowMs: 60_000 });
  if (!minute.allowed) return { sent: false, reason: "wait" };
  const hour = await checkRateLimit(`signup-code:hour:${user.id}`, { limit: 5, windowMs: 60 * 60_000 });
  if (!hour.allowed) return { sent: false, reason: "wait" };

  const { prisma } = await import("@/lib/prisma");
  const code = newCode();
  const identifier = identifierFor(user.id);
  await prisma.$transaction([
    prisma.verification.deleteMany({ where: { identifier } }),
    prisma.verification.create({
      data: { identifier, value: storedValue(user.id, code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) },
    }),
  ]);
  const { sendSignUpCodeEmail } = await import("@/lib/email");
  const ok = await sendSignUpCodeEmail(user.email, user.name || "there", code, CODE_MINUTES);
  return ok ? { sent: true } : { sent: false, reason: "mail_failed" };
}

/** True when a code is waiting and still good, so the page need not send another. */
export async function hasLiveCode(userId: string): Promise<boolean> {
  const { prisma } = await import("@/lib/prisma");
  const row = await prisma.verification.findFirst({ where: { identifier: identifierFor(userId), expiresAt: { gt: new Date() } } });
  const parsed = row ? parseStored(row.value) : null;
  return Boolean(parsed && parsed.tries < MAX_TRIES);
}

/**
 * Check a typed code. On success the email is marked confirmed and the code
 * removed. Each try is claimed in the database before the code is compared, so
 * many guesses sent at once still use up the five tries: only one of them can
 * claim a given count, and the others are refused without being compared.
 */
export async function confirmSignUpCode(userId: string, typed: string): Promise<CodeCheck> {
  const { checkRateLimit } = await import("@/lib/rate-limit");
  const pace = await checkRateLimit(`signup-code-check:${userId}`, { limit: 10, windowMs: 60_000 });
  if (!pace.allowed) return "slow_down";

  const { prisma } = await import("@/lib/prisma");
  const identifier = identifierFor(userId);
  const row = await prisma.verification.findFirst({ where: { identifier }, orderBy: { createdAt: "desc" } });
  const parsed = row ? parseStored(row.value) : null;
  if (!row || !parsed) return "none";
  if (row.expiresAt.getTime() <= Date.now()) return "expired";
  if (parsed.tries >= MAX_TRIES) return "too_many";

  const claim = await prisma.verification.updateMany({
    where: { id: row.id, value: row.value },
    data: { value: `${parsed.hash}.${parsed.tries + 1}` },
  });
  if (claim.count !== 1) return "wrong";

  const result = compareCode(userId, typed, row);
  if (result === "ok") {
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { emailVerified: true } }),
      prisma.verification.deleteMany({ where: { identifier } }),
    ]);
  }
  return result;
}

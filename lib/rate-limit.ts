/**
 * Fixed-window rate limiter.
 *
 * Counts live in a shared `RateLimit` table so they aggregate across every app
 * instance — a per-process Map is useless behind more than one container. On any
 * database error it falls back to an in-memory window rather than failing the
 * request.
 *
 * Previously this used a raw `@libsql/client/web` connection, justified as being
 * "edge-safe, unlike the Prisma libsql adapter". There is no edge middleware in
 * this app: every call site is a node route handler or server action, so plain
 * Prisma is fine and the second database driver is gone.
 *
 * `checkRateLimit` is async; every call site must `await` it.
 */

import { clientIpFrom } from "@/lib/client-ip";

type Entry = { count: number; resetAt: number };
type Result = { allowed: boolean; retryAfterMs: number };

const store = new Map<string, Entry>();

function checkMemory(key: string, opts: { limit: number; windowMs: number }): Result {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || entry.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + opts.windowMs });
    return { allowed: true, retryAfterMs: 0 };
  }
  if (entry.count >= opts.limit) {
    return { allowed: false, retryAfterMs: entry.resetAt - now };
  }
  entry.count++;
  return { allowed: true, retryAfterMs: 0 };
}

export async function checkRateLimit(
  key: string,
  opts: { limit: number; windowMs: number },
): Promise<Result> {
  const now = new Date();
  const resetNew = new Date(now.getTime() + opts.windowMs);

  // Import prisma lazily to avoid build-time initialization
  const { prisma } = await import("@/lib/prisma");

  try {
    // One atomic statement: start a new window if the old one has expired,
    // otherwise increment. Expressed as raw SQL because the "reset or
    // increment" branch cannot be written as a Prisma upsert — `update` has no
    // access to the existing row's values.
    const rows = await prisma.$queryRaw<Array<{ count: number; resetAt: Date }>>`
      INSERT INTO "RateLimit" ("key", "count", "resetAt")
      VALUES (${key}, 1, ${resetNew})
      ON CONFLICT ("key") DO UPDATE SET
        "count"   = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN 1 ELSE "RateLimit"."count" + 1 END,
        "resetAt" = CASE WHEN "RateLimit"."resetAt" <= ${now} THEN ${resetNew} ELSE "RateLimit"."resetAt" END
      RETURNING "count", "resetAt"
    `;

    const row = rows[0];
    const count = Number(row?.count ?? 1);
    const resetAt = row?.resetAt ? new Date(row.resetAt).getTime() : resetNew.getTime();

    if (count > opts.limit) {
      return { allowed: false, retryAfterMs: Math.max(0, resetAt - now.getTime()) };
    }
    return { allowed: true, retryAfterMs: 0 };
  } catch {
    // Fail open to the in-memory limiter rather than breaking the request.
    return checkMemory(key, opts);
  }
}

export function rateLimitHeaders(retryAfterMs: number) {
  return {
    "Retry-After": String(Math.ceil(retryAfterMs / 1000)),
    "X-RateLimit-Reset": String(Date.now() + retryAfterMs),
  };
}

// ── Named limit profiles ──────────────────────────────────────────────────────

/**
 * Profiles — pick the one that matches the sensitivity of the endpoint.
 *
 * Usage:
 *   const result = await rateLimit.auth(ip);
 *   if (!result.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
 */
export const rateLimit = {
  /** Login / register — 10 attempts per 15 minutes per IP. */
  auth: (ip: string) =>
    checkRateLimit(`auth:${ip}`, { limit: 10, windowMs: 15 * 60 * 1000 }),

  /** Public intake / repair-request form — 5 submissions per hour per IP. */
  publicForm: (ip: string) =>
    checkRateLimit(`form:${ip}`, { limit: 5, windowMs: 60 * 60 * 1000 }),

  /** Invite generation — 20 invites per hour per org. */
  invite: (orgId: string) =>
    checkRateLimit(`invite:${orgId}`, { limit: 20, windowMs: 60 * 60 * 1000 }),

  /** Job creation — 60 jobs per hour per org (well above any real usage). */
  jobCreate: (orgId: string) =>
    checkRateLimit(`job:${orgId}`, { limit: 60, windowMs: 60 * 60 * 1000 }),

  /**
   * Destructive platform-admin operations — 10 per 10 minutes per admin.
   *
   * The guard in front of these already restricts them to a platform admin, so
   * this is not about keeping strangers out. It bounds what a hijacked admin
   * session can do in a burst, and it stops a repeated click re-running a
   * schema repair or a demo seed while the first is still working. Generous
   * enough that no honest use will meet it.
   */
  platformAdmin: (userId: string) =>
    checkRateLimit(`platform-admin:${userId}`, { limit: 10, windowMs: 10 * 60 * 1000 }),

  /**
   * File uploads — 120 per 10 minutes per user. The intake form sends one photo
   * at a time, so a delivery of several devices is dozens of them.
   */
  upload: (userId: string) =>
    checkRateLimit(`upload:${userId}`, { limit: 120, windowMs: 10 * 60 * 1000 }),

  /** Webhook endpoints — 200 per minute per IP (Pesapal IPN callbacks). */
  webhook: (ip: string) =>
    checkRateLimit(`webhook:${ip}`, { limit: 200, windowMs: 60 * 1000 }),

  /** General API — 100 requests per minute per IP. */
  api: (ip: string) =>
    checkRateLimit(`api:${ip}`, { limit: 100, windowMs: 60 * 1000 }),
} as const;

// ── IP extraction helper ──────────────────────────────────────────────────────

/**
 * Extract the real client IP from a Next.js request or Request object.
 * Falls back to a safe sentinel value so rate limiting still works.
 */
export function getClientIp(
  req: { headers: { get(name: string): string | null } },
): string {
  return clientIpFrom(req.headers);
}

// ── Per-account sign-in limit ─────────────────────────────────────────────────

/**
 * Failed sign-ins are also counted per account, whatever address they come
 * from: an address limit alone does nothing against guesses spread over many
 * addresses. Ten failures in fifteen minutes pause that account's sign-in for
 * the rest of the window. No account is exempt.
 */
const ACCOUNT_SIGN_IN = { limit: 10, windowMs: 15 * 60 * 1000 };

function accountKey(scope: string, email: string) {
  return `${scope}-acct:${email.trim().toLowerCase()}`;
}

/** Whether this account's sign-in is paused. Reads only; counts nothing. */
export async function accountSignInPaused(scope: string, email: string): Promise<Result> {
  if (!email.trim() || authRateLimitBypassed()) return { allowed: true, retryAfterMs: 0 };
  const key = accountKey(scope, email);
  try {
    const { prisma } = await import("@/lib/prisma");
    const row = await prisma.rateLimit.findUnique({ where: { key }, select: { count: true, resetAt: true } });
    const now = Date.now();
    if (row && row.resetAt.getTime() > now && row.count >= ACCOUNT_SIGN_IN.limit) {
      return { allowed: false, retryAfterMs: row.resetAt.getTime() - now };
    }
  } catch {
    // Unreadable counter: the address limit still applies.
  }
  return { allowed: true, retryAfterMs: 0 };
}

/** Count one failed sign-in against the account. */
export async function recordFailedSignIn(scope: string, email: string): Promise<void> {
  if (!email.trim() || authRateLimitBypassed()) return;
  const result = await checkRateLimit(accountKey(scope, email), ACCOUNT_SIGN_IN);
  // The owner hears of a burst across accounts, or of this account pausing (lib/ops-alerts.ts).
  const { noteFailedSignIn } = await import("@/lib/ops-alerts");
  await noteFailedSignIn(email, !result.allowed);
}

// ── Test bypass ───────────────────────────────────────────────────────────────

/**
 * Whether auth rate limiting is suspended for an automated test run.
 *
 * The e2e suite signs in dozens of times in a few minutes and was tripping the
 * 10-per-minute auth limiter partway through, so later specs failed with
 * "Login failed" for reasons that had nothing to do with the code under test.
 * The flag existed but only the route handler honoured it — proxy.ts throttles
 * the same paths and runs first, so the bypass never took effect anywhere.
 * Defined here so both consult one rule.
 *
 * The flag alone is not the guard. Setting it by accident in a production
 * environment would remove the primary defence against credential stuffing, so
 * the database has to agree: the bypass applies only when the connection points
 * at a throwaway test database. NODE_ENV cannot be used for this — `next start`
 * sets it to production for the test server too.
 *
 * This condition used to read `!process.env.TURSO_DATABASE_URL`, which was a
 * sound guard while every real deployment was Turso-backed. After the move to
 * Postgres that variable is never set anywhere, which left the flag guarding
 * itself. An allowlist on the database name cannot rot the same way: it fails
 * closed when the URL is absent, unparseable, or simply not a test database.
 */
const TEST_DATABASE_SUFFIXES = ["_scratch", "_test"];

export function authRateLimitBypassed(): boolean {
  if (process.env.E2E_DISABLE_RATE_LIMIT !== "1") return false;
  const url = process.env.DATABASE_URL;
  if (!url) return false;
  let name: string;
  try {
    name = new URL(url).pathname.replace(/^\//, "");
  } catch {
    return false;
  }
  return TEST_DATABASE_SUFFIXES.some((suffix) => name.endsWith(suffix));
}

import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { verifyPassword } from "better-auth/crypto";
import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/lib/auth";
import { LEAKED_PASSWORD_MESSAGE, passwordIsLeaked } from "@/lib/auth/leaked-password";
import { getDeploymentContext } from "@/lib/deployment-context";
import { checkIsPlatformAdmin } from "@/lib/platform-admin";
import { prisma } from "@/lib/prisma";
import {
  accountSignInPaused,
  authRateLimitBypassed,
  checkRateLimit,
  getClientIp,
  rateLimitHeaders,
  recordFailedSignIn,
} from "@/lib/rate-limit";

export const runtime = "nodejs";

const { GET: _GET, POST: _POST } = toNextJsHandler(auth);

export { _GET as GET };

/**
 * POST handler — wraps the BetterAuth handler with rate limiting for
 * authentication endpoints that are susceptible to brute-force attacks.
 *
 * The custom /api/login route already has rate limiting, but callers that
 * bypass it and POST directly to /api/auth/sign-in/email (e.g. the authClient
 * SDK) had no protection.  This closes that gap.
 *
 * Limits applied:
 *   • /sign-in/email          — 10 attempts per minute per IP
 *   • /sign-up/email          — 5 attempts per 10 minutes per IP
 *   • /reset-password / /send-verification-email  — 5 per 10 minutes per IP
 *
 * All other paths (OAuth callbacks, session refresh, sign-out) pass through
 * without rate limiting.
 */
export async function POST(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const ip = getClientIp(request);

  // Registration is a commercial-only feature. /register already redirects on
  // care, but the endpoint behind it answered on every deployment, so the page
  // was the only thing closed: anyone could create an account row in care's
  // database, and tell a real staff address from an invented one by the
  // difference between "user already exists" and success. Gate the endpoint,
  // not just the page.
  if (path.endsWith("/sign-up/email")) {
    const { mode } = await getDeploymentContext();
    if (mode === "CARE_SINGLE_TENANT") {
      return NextResponse.json(
        { message: "Registration is closed on this deployment.", code: "SIGNUP_DISABLED" },
        { status: 403 },
      );
    }
  }

  // A platform-admin address is reserved. The console trusts the address plus
  // the ADMIN role, sign-up verifies no email, and onboarding makes the creator
  // an ADMIN: so an address on the allowlist with no account yet could be
  // registered by anyone. Those accounts are made with
  // scripts/ensure-platform-admin.ts, never through sign-up.
  if (path.endsWith("/sign-up/email")) {
    const body = await request.clone().json().catch(() => null);
    if (typeof body?.email === "string" && checkIsPlatformAdmin(body.email.trim())) {
      return NextResponse.json(
        { message: "That email address cannot be registered here.", code: "EMAIL_RESERVED" },
        { status: 403 },
      );
    }
  }

  // Connecting Google adds a way in, so it takes the password, not only a
  // browser someone left signed in.
  if (path.endsWith("/link-social")) {
    const session = await auth.api.getSession({ headers: request.headers });
    if (!session) return NextResponse.json({ message: "Sign in first.", code: "UNAUTHORIZED" }, { status: 401 });
    const flagged = await prisma.user.findUnique({ where: { id: session.user.id }, select: { mustChangePassword: true } });
    if (!flagged || flagged.mustChangePassword) {
      return NextResponse.json({ message: "Choose your own password first.", code: "PASSWORD_CHANGE_REQUIRED" }, { status: 403 });
    }
    const rl = await checkRateLimit(`connect-google:${session.user.id}`, { limit: 10, windowMs: 15 * 60_000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { message: "Too many attempts. Wait a few minutes.", code: "RATE_LIMITED" },
        { status: 429, headers: rateLimitHeaders(rl.retryAfterMs) },
      );
    }
    const body = await request.clone().json().catch(() => null);
    const account = await prisma.account.findFirst({ where: { userId: session.user.id, providerId: "credential" }, select: { password: true } });
    const right = typeof body?.password === "string" && account?.password
      ? await verifyPassword({ hash: account.password, password: body.password }).catch(() => false)
      : false;
    if (!right) return NextResponse.json({ message: "That password isn't right.", code: "INVALID_PASSWORD" }, { status: 403 });
  }

  // No account is exempt: the platform admin's sign-in is the most valuable
  // one to guess at, so it gets the same limits as everyone else.
  const isExempt = authRateLimitBypassed();
  const isSignIn = path.endsWith("/sign-in/email");
  const isResetRequest = path.endsWith("/forget-password") || path.endsWith("/request-password-reset");
  let email = "";
  if (isSignIn || isResetRequest) {
    const body = await request.clone().json().catch(() => null);
    email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  }

  if (!isExempt && isSignIn && email) {
    const paused = await accountSignInPaused("login", email);
    if (!paused.allowed) {
      return NextResponse.json(
        { message: "Too many failed attempts for this account. Please wait a few minutes.", code: "RATE_LIMITED" },
        { status: 429, headers: rateLimitHeaders(paused.retryAfterMs) },
      );
    }
  }

  if (!isExempt) {
    let rl: { allowed: boolean; retryAfterMs: number } | null = null;

    if (path.endsWith("/sign-in/email")) {
      rl = await checkRateLimit(`ba-signin:${ip}`, { limit: 10, windowMs: 60_000 });
    } else if (path.endsWith("/sign-up/email")) {
      rl = await checkRateLimit(`ba-signup:${ip}`, { limit: 5, windowMs: 10 * 60_000 });
    } else if (
      path.endsWith("/reset-password") ||
      path.endsWith("/send-verification-email") ||
      path.endsWith("/forget-password") ||
      path.endsWith("/request-password-reset")
    ) {
      rl = await checkRateLimit(`ba-passreset:${ip}`, { limit: 5, windowMs: 10 * 60_000 });
    }

    // The code step of two-step sign-in. The library locks an account after
    // repeated wrong codes; this stops one address trying many accounts.
    if (!rl && path.includes("/two-factor/verify-")) {
      rl = await checkRateLimit(`ba-2fa:${ip}`, { limit: 10, windowMs: 5 * 60_000 });
    }

    // Reset emails are also capped per address they are sent to.
    if ((!rl || rl.allowed) && isResetRequest && email) {
      rl = await checkRateLimit(`ba-passreset-acct:${email}`, { limit: 3, windowMs: 60 * 60_000 });
    }

    if (rl && !rl.allowed) {
      return NextResponse.json(
        { message: "Too many requests. Please wait before trying again.", code: "RATE_LIMITED" },
        { status: 429, headers: rateLimitHeaders(rl.retryAfterMs) },
      );
    }
  }

  // A password a person chooses must not be one from a public leak
  // (lib/auth/leaked-password.ts). Sign-up sends `password`, a reset `newPassword`.
  if (path.endsWith("/sign-up/email") || path.endsWith("/reset-password")) {
    const body = await request.clone().json().catch(() => null);
    const chosen = typeof body?.newPassword === "string" ? body.newPassword : typeof body?.password === "string" ? body.password : "";
    if (chosen && (await passwordIsLeaked(chosen))) {
      return NextResponse.json({ message: LEAKED_PASSWORD_MESSAGE, code: "PASSWORD_COMPROMISED" }, { status: 400 });
    }
  }

  const response = await _POST(request);
  if (isSignIn && email && (response.status === 401 || response.status === 403)) {
    await recordFailedSignIn("login", email);
  }
  return response;
}

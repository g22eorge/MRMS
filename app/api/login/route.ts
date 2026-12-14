import { clientIpFrom } from "@/lib/client-ip";
import { pageAfterSignIn } from "@/lib/auth/safe-path";
import { NextRequest, NextResponse } from "next/server";

import { auth } from "@/lib/auth";
import { resolveLoginRedirect } from "@/lib/platform/login-redirect";
import { prisma } from "@/lib/prisma";
import { accountSignInPaused, checkRateLimit, rateLimitHeaders, recordFailedSignIn } from "@/lib/rate-limit";

type LoginPayload = {
  email?: string;
  password?: string;
  callbackURL?: string;
  rememberMe?: boolean;
};

type ResolvedUser = {
  email: string;
  isActive: number;
};

function toHostOnlyCookie(cookie: string) {
  // Prevent cross-domain cookie mismatches between custom and vercel domains.
  // If BetterAuth emits a Domain attribute tied to one host, remove it so the
  // browser stores the cookie for the current host only.
  return cookie.replace(/;\s*Domain=[^;]*/gi, "");
}

export async function POST(request: NextRequest) {
  const ip = clientIpFrom(request.headers);

  try {
    const body = (await request.json()) as LoginPayload;
    const email = String(body.email ?? "").trim();

    // Rate-limit every login attempt by IP — no account is exempt (the
    // platform-admin email must not be the least-protected login path).
    const rl = await checkRateLimit(`login:${ip}`, { limit: 10, windowMs: 60_000 });
    if (!rl.allowed) {
      return NextResponse.json(
        { message: "Too many login attempts. Please wait a minute.", code: "RATE_LIMITED" },
        { status: 429, headers: rateLimitHeaders(rl.retryAfterMs) },
      );
    }
    const password = String(body.password ?? "");
    // Only a path within this app. The value comes from the request body and is
    // echoed back in x-login-redirect, which the login form assigns straight to
    // window.location.href — so an absolute URL here is an open redirect that
    // lands the user on another site immediately after a genuine sign-in, with
    // the app's own login page as the referrer. "//host" is rejected too: the
    // browser reads a protocol-relative URL as another origin.
    const callbackURL = pageAfterSignIn(body.callbackURL);
    const rememberMe = Boolean(body.rememberMe);

    if (!email || !password) {
      return NextResponse.json({ message: "Email and password are required" }, { status: 400 });
    }

    const rows = await prisma.$queryRaw<ResolvedUser[]>`
      SELECT "email", "isActive"
      FROM "User"
      WHERE lower("email") = lower(${email})
      LIMIT 1
    `;

    // The same account from many addresses: counted per account as well.
    const paused = await accountSignInPaused("login", email);
    if (!paused.allowed) {
      return NextResponse.json(
        { message: "Too many failed attempts for this account. Please wait a few minutes.", code: "RATE_LIMITED" },
        { status: 429, headers: rateLimitHeaders(paused.retryAfterMs) },
      );
    }

    const resolved = rows[0] ?? null;
    if (!resolved) {
      await recordFailedSignIn("login", email);
      return NextResponse.json(
        { message: "Invalid email or password", code: "INVALID_EMAIL_OR_PASSWORD" },
        { status: 401 },
      );
    }

    if (!resolved.isActive) {
      return NextResponse.json(
        { message: "This account is deactivated. Contact an administrator.", code: "ACCOUNT_DISABLED" },
        { status: 403 },
      );
    }

    // Call BetterAuth in-process — avoids HTTP self-fetch which is unreliable
    // in serverless environments where the origin URL may not match BETTER_AUTH_URL.
    // `||`, not `??`: an env var set to an empty string is present but useless,
    // and `??` would let it through — producing `new Request("/api/auth/...")`,
    // which throws ERR_INVALID_URL and turns every login into a 500.
    const authBaseURL =
      process.env.BETTER_AUTH_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      new URL(request.url).origin;

    const syntheticRequest = new Request(`${authBaseURL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: new Headers({
        "content-type": "application/json",
        accept: "application/json",
        origin: authBaseURL,
      }),
      body: JSON.stringify({
        email: resolved.email,
        password,
        // Not the page asked for: BetterAuth refuses some addresses outright,
        // and a right password would then count as a wrong one.
        callbackURL: "/dashboard",
        rememberMe,
      }),
    });

    const upstream = await auth.handler(syntheticRequest);

    const text = await upstream.text();

    if (!upstream.ok) {
      if (upstream.status === 401 || upstream.status === 403) await recordFailedSignIn("login", email);
      console.error("[login] BetterAuth rejected sign-in", {
        status: upstream.status,
        body: text,
        authBaseURL,
        email: resolved.email,
      });
    }

    const response = new NextResponse(text, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json",
      },
    });

    if (upstream.ok) {
      const redirectTo = await resolveLoginRedirect(resolved.email, callbackURL);
      response.headers.set("x-login-redirect", redirectTo);
    }

    const setCookies = upstream.headers.getSetCookie?.() ?? [];
    if (setCookies.length > 0) {
      for (const cookie of setCookies) {
        response.headers.append("set-cookie", toHostOnlyCookie(cookie));
      }
    } else {
      const singleSetCookie = upstream.headers.get("set-cookie");
      if (singleSetCookie) {
        response.headers.set("set-cookie", toHostOnlyCookie(singleSetCookie));
      }
    }

    return response;
  } catch (err) {
    console.error("[login] Unexpected error", err);
    return NextResponse.json(
      { message: "Sign in failed. Please try again.", code: "LOGIN_FAILED" },
      { status: 500 },
    );
  }
}

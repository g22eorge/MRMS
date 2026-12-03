import { NextResponse, type NextRequest } from "next/server";
import { cookies, headers } from "next/headers";

import { auth } from "@/lib/auth";
import { arrivedFromAnotherSite } from "@/lib/request-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Force-sign-out route.
 *
 * This is the alternative fix for the /login <-> /dashboard redirect loop on
 * care.* domains when a logged-in user has an orgId that doesn't match
 * EIS_ORG_ID. Pointing the org/deployment guards at this route (instead of
 * /login) guarantees the session is actually invalidated before the login
 * page is rendered, so the loop cannot sustain itself.
 *
 * The previous redirect target (/login) saw an active session and bounced the
 * user straight back to /dashboard, where requireOrgSession bounced them back
 * to /login again — infinitely. This route breaks that cycle by clearing the
 * BetterAuth session server-side before redirecting.
 */
export async function POST(req: NextRequest) {
  try {
    await auth.api.signOut({
      headers: await headers(),
    });
  } catch {
    // Even if the auth server refuses, we manually clear cookies below.
  }

  const res = NextResponse.redirect(new URL("/login", req.url), 303);
  const store = await cookies();
  const sessionCookie = store.get("better-auth.session_token");
  if (sessionCookie) {
    res.cookies.set(sessionCookie.name, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }
  // Some deployments prefix the cookie; clear that too.
  const prefixed = store.get("__Secure-better-auth.session_token");
  if (prefixed) {
    res.cookies.set(prefixed.name, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: true,
      maxAge: 0,
    });
  }
  return res;
}

/**
 * A link is enough to reach GET, so another site could sign someone out by
 * getting them to follow one. The server's own redirects and the app's own
 * forms arrive as same-origin (or with no origin at all, typed or bookmarked)
 * and sign out directly. Anything that began on another site gets a page with
 * a button instead, which also ends the redirect loop described above, since
 * nothing is redirected.
 */
export async function GET(req: NextRequest) {
  if (arrivedFromAnotherSite(req.headers.get("sec-fetch-site"))) {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign out</title></head><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0"><form method="post" action="/api/auth/force-logout" style="text-align:center"><p>Sign out of this account?</p><button type="submit" style="padding:.6rem 1.2rem;font-size:1rem">Sign out</button></form></body></html>`;
    return new NextResponse(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  return POST(req);
}

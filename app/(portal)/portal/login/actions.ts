"use server";

import { clientIpFrom } from "@/lib/client-ip";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { loginPortalUser } from "@/lib/portal-auth";
import { accountSignInPaused, checkRateLimit, recordFailedSignIn } from "@/lib/rate-limit";

export type PortalLoginState = { error?: string };

export async function portalLoginAction(_state: PortalLoginState, formData: FormData): Promise<PortalLoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password" };

  // Throttle before the (bcrypt-per-candidate) verification — the portal is a
  // separate auth surface, so it needs its own limit against credential stuffing.
  const ip = clientIpFrom(await headers());
  const rl = await checkRateLimit(`portal-login:${ip}:${email.toLowerCase()}`, { limit: 8, windowMs: 15 * 60 * 1000 });
  if (!rl.allowed) return { error: "Too many login attempts. Please wait a few minutes and try again." };

  const paused = await accountSignInPaused("portal", email);
  if (!paused.allowed) return { error: "Too many login attempts. Please wait a few minutes and try again." };

  const { ok, closed } = await loginPortalUser(email, password);
  if (closed) return { error: "This client portal is closed. Please contact your service provider." };
  if (!ok) {
    await recordFailedSignIn("portal", email);
    return { error: "Invalid email or password" };
  }

  redirect("/portal/dashboard");
}

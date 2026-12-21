"use client";

import Link from "next/link";
import { FormEvent, useRef, useState } from "react";
import { toast } from "sonner";

import { GoogleMark } from "@/components/ui/GoogleMark";
import { pageAfterSignIn } from "@/lib/auth/safe-path";

export function LoginForm({
  allowSignup = true,
  google = false,
  googleElsewhere = null,
  refusal = null,
}: {
  allowSignup?: boolean;
  /** Whether this server has Google's keys (lib/auth/google.ts). */
  google?: boolean;
  /** Set when Google sign-in has to start on another of the app's addresses. */
  googleElsewhere?: string | null;
  /** Why the last Google sign-in was turned away. */
  refusal?: string | null;
  /**
   * Passed from the server page rather than read here: `NEXT_PUBLIC_*` in a
   * client component is frozen at build time, and the Docker image is built
   * with none set, so reading it here was always undefined in production.
   */
  supportWhatsappNumber?: string;
}) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const rememberMe = Boolean(data.get("rememberMe"));

    // The page they were sent here from, such as a link in an email.
    const callbackURL = pageAfterSignIn(new URLSearchParams(window.location.search).get("callbackURL"));

    setIsPending(true);
    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ email, password, callbackURL, rememberMe }),
      });

      if (!response.ok) {
        const errorBody = (await response.json().catch(() => ({}))) as { message?: string };
        toast.error(errorBody.message || "Invalid credentials");
        return;
      }

      // Password accepted, but this account has two-step sign-in: no session
      // exists yet, only a short-lived cookie that the code step completes.
      const body = (await response.clone().json().catch(() => ({}))) as { twoFactorRedirect?: boolean };
      if (body.twoFactorRedirect) {
        window.location.href = `/login/verify?callbackURL=${encodeURIComponent(callbackURL)}`;
        return;
      }

      window.location.href = response.headers.get("x-login-redirect") ?? "/dashboard";
    } catch {
      toast.error("Sign in failed. Please try again.");
    } finally {
      setIsPending(false);
    }
  };

  const continueWithGoogle = async () => {
    setIsPending(true);
    if (googleElsewhere) {
      window.location.href = `${googleElsewhere}/login${window.location.search}`;
      return;
    }
    try {
      const response = await fetch("/api/auth/sign-in/social", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider: "google",
          callbackURL: pageAfterSignIn(new URLSearchParams(window.location.search).get("callbackURL")),
          errorCallbackURL: "/login",
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { url?: string };
      if (response.ok && body.url) {
        window.location.href = body.url;
        return;
      }
      toast.error(response.status === 429 ? "Too many attempts. Wait a minute." : "Couldn't reach Google. Try again.");
    } catch {
      toast.error("Couldn't reach Google. Try again.");
    }
    setIsPending(false);
  };

  return (
    <form ref={formRef} onSubmit={onSubmit} className="dl-form">
      {refusal ? <p role="alert" className="dl-alert">{refusal}</p> : null}

      {/* Email */}
      <div className="dl-field">
        <label className="dl-label" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="dl-input"
        />
      </div>

      {/* Password */}
      <div className="dl-field">
        <label className="dl-label" htmlFor="password">
          Password
        </label>
        <div className="dl-input-wrap">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            className="dl-input dl-input--reveal"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className="dl-reveal"
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      {/* Remember / Forgot */}
      <div className="dl-form__row">
        <label className="dl-check">
          <input
            type="checkbox"
            name="rememberMe"
          />
          Remember me
        </label>
        <Link href="/forgot-password" className="dl-link">
          Forgot password?
        </Link>
      </div>

      {/* Submit */}
      <button
        disabled={isPending}
        type="submit"
        className="dl-btn dl-btn--block mt-2"
      >
        {isPending ? "Signing in…" : "Sign in"}
      </button>

      {google ? (
        <button
          type="button"
          disabled={isPending}
          onClick={continueWithGoogle}
          className="dl-btn dl-btn--quiet dl-btn--block"
        >
          <GoogleMark /> Sign in with Google
        </button>
      ) : null}

      {allowSignup ? (
        <p className="dl-form__note">
          New here?{" "}
          <Link href="/register" className="dl-link">
            Create a free account
          </Link>
        </p>
      ) : null}
      <p className="dl-form__note installed:hidden">
        <Link href="/help/install" className="dl-link">
          Install the app on your phone or computer
        </Link>
      </p>
    </form>
  );
}

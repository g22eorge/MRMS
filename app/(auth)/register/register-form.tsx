"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";
import { ROBOT_CHECK_HEADER } from "@/lib/auth/robot-check";
import Link from "next/link";
import Script from "next/script";

/** Cloudflare's robot check, put on the page by its script (lib/auth/robot-check.ts). */
type TurnstileApi = {
  render: (el: HTMLElement, options: { sitekey: string; theme?: string }) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};
const turnstile = () => (globalThis as { turnstile?: TurnstileApi }).turnstile;

/**
 * The page's security policy lets Cloudflare's script run only when /register
 * itself was the page the browser loaded (next.config.ts). Arriving by an
 * in-app link keeps the previous page's policy, which blocks the check, so the
 * page loads itself once more.
 */
function loadedAsRegisterPage(): boolean {
  const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  if (!entry) return true;
  try {
    return new URL(entry.name).pathname === "/register";
  } catch {
    return true;
  }
}

/** The sign-in library's refusals in plain words; the app's own refusals as they are. */
const LIBRARY_REFUSALS: Record<string, string> = {
  USER_ALREADY_EXISTS: "An account with this email already exists. Sign in instead.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "An account with this email already exists. Sign in instead.",
  INVALID_EMAIL: "Check the email address.",
  PASSWORD_TOO_SHORT: "Password must be at least 8 characters.",
  PASSWORD_TOO_LONG: "That password is too long.",
  INVALID_ORIGIN: "Sign-up didn't go through. Reload the page and try again.",
  ROBOT_CHECK_FAILED: "Tick the check that you are not a robot, then try again.",
};

function signUpRefusal(error: { code?: string; message?: string }): string {
  return (error.code && LIBRARY_REFUSALS[error.code]) || error.message || "Sign-up didn't go through. Try again.";
}

export function RegisterForm({ robotCheckSiteKey = null }: { robotCheckSiteKey?: string | null }) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const robotBox = useRef<HTMLDivElement>(null);
  const robotWidget = useRef<string | null>(null);

  useEffect(() => {
    if (robotCheckSiteKey && !loadedAsRegisterPage()) window.location.reload();
  }, [robotCheckSiteKey]);

  // Drawn by hand, not by the script's own page scan, so it draws again when
  // the form is shown a second time without the script loading again.
  const drawRobotCheck = useCallback(() => {
    const api = turnstile();
    if (!api || !robotCheckSiteKey || !robotBox.current || robotWidget.current) return;
    robotWidget.current = api.render(robotBox.current, { sitekey: robotCheckSiteKey, theme: "dark" });
  }, [robotCheckSiteKey]);

  useEffect(() => {
    drawRobotCheck();
    return () => {
      if (robotWidget.current) turnstile()?.remove(robotWidget.current);
      robotWidget.current = null;
    };
  }, [drawRobotCheck]);

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const confirm = String(data.get("confirmPassword") ?? "");

    if (password !== confirm) {
      toast.error("Passwords don't match.");
      return;
    }
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }

    const robotAnswer = String(data.get("cf-turnstile-response") ?? "");
    if (robotCheckSiteKey && !robotAnswer) {
      toast.error(LIBRARY_REFUSALS.ROBOT_CHECK_FAILED);
      return;
    }

    setIsPending(true);
    try {
      const { error } = await authClient.signUp.email({
        name,
        email,
        password,
        callbackURL: "/onboarding",
        ...(robotCheckSiteKey ? { fetchOptions: { headers: { [ROBOT_CHECK_HEADER]: robotAnswer } } } : {}),
      });

      if (error) {
        toast.error(signUpRefusal(error));
        // Each answer works once; a new try needs a new check.
        if (robotWidget.current) turnstile()?.reset(robotWidget.current);
        return;
      }

      router.replace("/onboarding");
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {/* Full name */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-white/60" htmlFor="name">
          Full name
        </label>
        <input
          id="name"
          name="name"
          type="text"
          required
          autoComplete="name"
          className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/45 focus:border-[#C9A227]/50 focus:bg-white/8 focus:ring-2 focus:ring-[#C9A227]/15"
        />
      </div>

      {/* Email */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-white/60" htmlFor="email">
          Work email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/45 focus:border-[#C9A227]/50 focus:bg-white/8 focus:ring-2 focus:ring-[#C9A227]/15"
        />
      </div>

      {/* Password */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-white/60" htmlFor="password">
          Password
        </label>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="new-password"
            placeholder="Min. 8 characters"
            className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 pr-20 text-sm text-white outline-none transition placeholder:text-white/45 focus:border-[#C9A227]/50 focus:bg-white/8 focus:ring-2 focus:ring-[#C9A227]/15"
          />
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg px-2 py-1 text-xs font-medium text-white/60 transition hover:text-white/60"
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      {/* Confirm password */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-white/60" htmlFor="confirmPassword">
          Confirm password
        </label>
        <input
          id="confirmPassword"
          name="confirmPassword"
          type={showPassword ? "text" : "password"}
          required
          autoComplete="new-password"
          placeholder="Repeat password"
          className="w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition placeholder:text-white/45 focus:border-[#C9A227]/50 focus:bg-white/8 focus:ring-2 focus:ring-[#C9A227]/15"
        />
      </div>

      {robotCheckSiteKey ? (
        <>
          <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={drawRobotCheck} />
          <div ref={robotBox} />
        </>
      ) : null}

      {/* Submit */}
      <button
        disabled={isPending}
        type="submit"
        className="mt-2 w-full rounded-xl bg-[#C9A227] py-3 text-sm font-semibold text-black transition hover:bg-[#c9a430] disabled:opacity-50"
      >
        {isPending ? "Creating account…" : "Create account"}
      </button>

      <p className="text-center text-[0.8125rem] text-white/60">
        By signing up you agree to our{" "}
        <Link href="/terms" className="text-[#C9A227] underline-offset-2 hover:underline">terms of service</Link>.
      </p>
    </form>
  );
}

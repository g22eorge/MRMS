"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

import { GoogleMark } from "@/components/ui/GoogleMark";
import { buttonClasses } from "@/components/ui/Button";

const field =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

function DisconnectButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClasses("danger", "md")}>
      {pending ? "Disconnecting" : "Disconnect"}
    </button>
  );
}

/** Connect or disconnect Google for the signed-in user. Connecting takes the password. */
export function GoogleCard({
  connected,
  needsTwoStep,
  elsewhere,
  refusal,
  disconnect,
}: {
  connected: boolean;
  /** A platform account without two-step sign-in: lib/auth.ts refuses Google for it. */
  needsTwoStep: boolean;
  /** Set when connecting has to start on another of the app's addresses. */
  elsewhere: string | null;
  refusal: string | null;
  disconnect: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(refusal);

  async function connect(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/link-social", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider: "google",
          password,
          callbackURL: "/settings/profile",
          errorCallbackURL: "/settings/profile",
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { url?: string; code?: string };
      if (res.ok && body.url) {
        window.location.href = body.url;
        return;
      }
      setError(
        body.code === "INVALID_PASSWORD" ? "That password isn't right."
          : res.status === 401 ? "Your session has ended. Sign in again."
          : res.status === 429 ? "Too many attempts. Wait a few minutes."
            : "Couldn't connect Google. Try again.",
      );
    } catch {
      setError("Couldn't connect Google. Try again.");
    }
    setPending(false);
  }

  return (
    <section className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <h2 className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Sign in with Google</h2>

      <div className="space-y-3 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-[0.8125rem] text-[var(--ink-muted)]">
            {needsTwoStep
              ? "Turn on two-step sign-in first."
              : connected ? "Connected. Your password still works." : "Not connected."}
          </p>
          {asking ? null : connected ? (
            <form action={disconnect}>
              <DisconnectButton />
            </form>
          ) : needsTwoStep ? null : (
            <button type="button" className={buttonClasses("secondary", "md")} onClick={() => {
              if (elsewhere) {
                window.location.href = `${elsewhere}/settings/profile`;
                return;
              }
              setError(null);
              setAsking(true);
            }}>
              <GoogleMark /> Connect Google
            </button>
          )}
        </div>

        {asking && !connected && !needsTwoStep ? (
          <form onSubmit={connect} className="max-w-sm space-y-3">
            <div>
              <label htmlFor="google-password" className={labelClass}>Your password</label>
              <input id="google-password" type="password" name="password" required autoComplete="current-password" className={field} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={pending} className={buttonClasses("primary", "md")}>{pending ? "Checking" : "Continue to Google"}</button>
              <button type="button" className={buttonClasses("secondary", "md")} onClick={() => { setError(null); setAsking(false); }}>Cancel</button>
            </div>
          </form>
        ) : null}

        {error ? <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </section>
  );
}

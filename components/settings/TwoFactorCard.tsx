"use client";

import QRCode from "qrcode";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { buttonClasses } from "@/components/ui/Button";

/**
 * Two-step sign-in for the signed-in user: turn it on with an authenticator
 * app, or turn it off. Turning it on is three small steps on one card —
 * password, scan and confirm, then save the backup codes — and it only takes
 * effect once a first code has been accepted, so a half-finished setup cannot
 * lock anyone out.
 */
const field =
  "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50";
const labelClass = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";
const primary = buttonClasses("primary", "md");
const quiet = buttonClasses("secondary", "md");
const quietDanger = buttonClasses("danger", "md");

type Step = "idle" | "password" | "scan" | "codes" | "turnOff";

async function post(path: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/auth/two-factor/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

/** Only a wrong password is called one: a limit or an ended session is not. */
function passwordRefusal(status: number, code: unknown) {
  if (code === "INVALID_PASSWORD") return "That password isn't right.";
  if (status === 401) return "Your session has ended. Sign in again.";
  if (status === 429) return "Too many attempts. Wait a few minutes.";
  return "Something went wrong. Try again.";
}

export function TwoFactorCard({ enabled: initiallyEnabled }: { enabled: boolean }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initiallyEnabled);
  const [step, setStep] = useState<Step>("idle");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [setupKey, setSetupKey] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);

  const run = async (work: () => Promise<void>) => {
    setPending(true);
    setError(null);
    try {
      await work();
    } catch {
      setError("Something went wrong. Try again.");
    }
    setPending(false);
  };

  const start = (form: FormData) =>
    run(async () => {
      const { ok, status, data } = await post("enable", { password: String(form.get("password") ?? "") });
      if (!ok) return setError(passwordRefusal(status, data.code));
      const uri = String(data.totpURI ?? "");
      setQr(await QRCode.toDataURL(uri, { margin: 1, width: 200 }));
      setSetupKey(new URL(uri).searchParams.get("secret"));
      setBackupCodes(Array.isArray(data.backupCodes) ? (data.backupCodes as string[]) : []);
      setStep("scan");
    });

  const confirm = (form: FormData) =>
    run(async () => {
      const { ok } = await post("verify-totp", { code: String(form.get("code") ?? "").replace(/\s+/g, "") });
      if (!ok) return setError("That code isn't right. Codes change every 30 seconds.");
      setEnabled(true);
      setStep("codes");
      // The Google card beside this one may depend on it.
      router.refresh();
    });

  const turnOff = (form: FormData) =>
    run(async () => {
      const { ok, status, data } = await post("disable", { password: String(form.get("password") ?? "") });
      if (!ok) return setError(passwordRefusal(status, data.code));
      setEnabled(false);
      setStep("idle");
      router.refresh();
    });

  const submit = (handler: (form: FormData) => Promise<void>) => (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void handler(new FormData(event.currentTarget));
  };

  return (
    <section className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <h2 className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Two-step sign-in</h2>

      <div className="space-y-3 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-[0.8125rem] text-[var(--ink-muted)]">
            {enabled ? "On. Signing in asks for a code from your authenticator app." : "A code from your phone when you sign in."}
          </p>
          {step === "idle" ? (
            <button type="button" className={enabled ? quietDanger : quiet} onClick={() => { setError(null); setStep(enabled ? "turnOff" : "password"); }}>
              {enabled ? "Turn off" : "Turn on"}
            </button>
          ) : null}
        </div>

        {step === "password" ? (
          <form onSubmit={submit(start)} className="max-w-sm space-y-3">
            <div>
              <label htmlFor="two-step-password" className={labelClass}>Your password</label>
              <input id="two-step-password" type="password" name="password" required autoComplete="current-password" className={field} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={pending} className={primary}>{pending ? "Checking" : "Continue"}</button>
              <button type="button" className={quiet} onClick={() => setStep("idle")}>Cancel</button>
            </div>
          </form>
        ) : null}

        {step === "scan" ? (
          <div className="space-y-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">Scan this with Google Authenticator, Authy or a similar app, then enter the code it shows.</p>
            <div className="flex flex-wrap items-start gap-4">
              {qr ? (
                // eslint-disable-next-line @next/next/no-img-element -- a data URL generated in the browser
                <img src={qr} alt="QR code for your authenticator app" width={160} height={160} className="rounded-lg bg-white p-1.5" />
              ) : null}
              <div className="min-w-0 flex-1 basis-56 space-y-3">
                {setupKey ? (
                  <p className="text-[0.8125rem] text-[var(--ink-muted)]">
                    Can&apos;t scan? Enter this key by hand:
                    <span className="mono mt-1 block break-all rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-[0.75rem] text-[var(--ink)]">{setupKey}</span>
                  </p>
                ) : null}
                <form onSubmit={submit(confirm)} className="space-y-3">
                  <div>
                    <label htmlFor="f-code" className={labelClass}>Six-digit code</label>
                    <input id="f-code" name="code" required inputMode="numeric" autoComplete="one-time-code" className={`${field} max-w-[12rem] tabular-nums`} />
                  </div>
                  <button type="submit" disabled={pending} className={primary}>{pending ? "Checking" : "Confirm"}</button>
                </form>
              </div>
            </div>
          </div>
        ) : null}

        {step === "codes" ? (
          <div className="space-y-2 border-t border-[var(--line)] pt-3">
            <p className="text-[0.8125rem] font-semibold text-[var(--ink)]">Two-step sign-in is on. Save these backup codes.</p>
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">Each works once if you lose your phone. They won&apos;t be shown again.</p>
            <ul className="mono grid grid-cols-2 gap-1 text-[0.8125rem] text-[var(--ink)] sm:grid-cols-5">
              {backupCodes.map((code) => <li key={code}>{code}</li>)}
            </ul>
            <button type="button" className={quiet} onClick={() => { setBackupCodes([]); setQr(null); setSetupKey(null); setStep("idle"); }}>
              I&apos;ve saved them
            </button>
          </div>
        ) : null}

        {step === "turnOff" ? (
          <form onSubmit={submit(turnOff)} className="max-w-sm space-y-3">
            <div>
              <label htmlFor="two-step-off-password" className={labelClass}>Your password</label>
              <input id="two-step-off-password" type="password" name="password" required autoComplete="current-password" className={field} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={pending} className={quietDanger}>{pending ? "Checking" : "Turn off"}</button>
              <button type="button" className={quiet} onClick={() => setStep("idle")}>Cancel</button>
            </div>
          </form>
        ) : null}

        {error ? <p role="alert" className="text-[0.8125rem] text-red-600 dark:text-red-400">{error}</p> : null}
      </div>
    </section>
  );
}

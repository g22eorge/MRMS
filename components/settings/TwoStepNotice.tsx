import Link from "next/link";

import { TWO_STEP_SETUP_PAGE, twoStepRequiredFrom } from "@/lib/auth/two-step-policy";

function dateWords(at: Date): string {
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Kampala" });
}

/**
 * Asks an owner, manager or finance account to turn on two-step sign-in
 * (lib/auth/two-step-policy.ts). "due" before the date, "required" after it.
 */
export function TwoStepNotice({ status, onSetupPage = false }: { status: "due" | "required"; onSetupPage?: boolean }) {
  const from = twoStepRequiredFrom();
  const text =
    status === "required"
      ? "Your account can move money or manage people, so it now needs two-step sign-in. Turn it on below to open the rest of the app."
      : `Your account can move money or manage people, so two-step sign-in becomes required${from ? ` on ${dateWords(from)}` : ""}. It takes a minute with an authenticator app.`;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[0.8125rem] text-amber-800 dark:text-amber-300"
    >
      <p>{text}</p>
      {onSetupPage ? null : (
        <Link href={TWO_STEP_SETUP_PAGE} className="font-semibold underline-offset-2 hover:underline">
          Turn it on
        </Link>
      )}
    </div>
  );
}

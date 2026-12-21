// Reads the live session; never prerender.
import type { Metadata } from "next";
export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";

import { EmailCheckForm } from "./EmailCheckForm";
import { OnboardingForm } from "./OnboardingForm";
import { CODE_MINUTES, hasLiveCode, sendSignUpCode, signUpEmailCheckOn } from "@/lib/auth/sign-up-email-check";
import { prisma } from "@/lib/prisma";
import { getCurrentUserRole } from "@/lib/session";
import { getEffectivePlanPrices } from "@/lib/plan-prices";
import { tradesOfferedAtSignUp } from "@/lib/trades/release";
import { publicNewTrades } from "@/lib/trades/new-trade-server";

export const metadata: Metadata = { title: "Set up your business" };

export default async function OnboardingPage() {
  const { user } = await getCurrentUserRole();

  // Already onboarded — send to app.
  if (user?.orgId) {
    redirect("/dashboard");
  }

  // A new account proves it owns its email before its workspace opens
  // (lib/auth/sign-up-email-check.ts). The first code goes out on arrival.
  if (user && signUpEmailCheckOn()) {
    const account = await prisma.user.findUnique({ where: { id: user.id }, select: { emailVerified: true } });
    if (!account?.emailVerified) {
      const sent = (await hasLiveCode(user.id)) ? null : await sendSignUpCode({ id: user.id, email: user.email, name: user.name });
      const firstSend = sent && !sent.sent ? sent.reason : null;
      return (
        <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-16">
          <div className="w-full max-w-md space-y-6">
            <h1 className="text-center text-2xl font-bold tracking-tight">Set up your business</h1>
            <EmailCheckForm email={user.email} minutes={CODE_MINUTES} firstSend={firstSend} />
          </div>
        </div>
      );
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-16">
      <div className="w-full max-w-2xl space-y-8">
        {/* Logo / wordmark */}
        <div className="space-y-2 text-center">
          <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent)] text-black">
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-7 w-7">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Set up your business</h1>
        </div>

        <OnboardingForm
          prices={await getEffectivePlanPrices()}
          trades={await (async () => {
            const listed = (await tradesOfferedAtSignUp()).map((t) => ({ key: t.key, name: t.name, description: t.description }));
            // New trades a platform administrator made public (lib/trades/new-trade),
            // before "Something else", which stays last.
            const made = (await publicNewTrades()).map((p) => ({ key: `profile:${p.id}`, name: p.name, description: p.description, base: p.baseKey }));
            const other = listed.filter((t) => t.key === "custom");
            return [...listed.filter((t) => t.key !== "custom"), ...made, ...other];
          })()}
        />

        <p className="text-center text-xs text-[var(--ink-muted)]">
          Signed in as <span className="font-medium">{user?.email}</span>
        </p>
      </div>
    </div>
  );
}

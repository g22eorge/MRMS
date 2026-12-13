// Reads the live session; never prerender.
export const dynamic = "force-dynamic";

import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { RegisterForm } from "./register-form";
import { AppLogoDark } from "@/components/ui/AppLogo";
import { getDeploymentContext } from "@/lib/deployment-context";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { SiteCredit } from "@/components/layout/SiteBrand";
import { BackToHome } from "@/components/auth/BackToHome";

export const metadata: Metadata = {
  robots: { index: true, follow: true },
  alternates: { canonical: "/register" },
};

export default async function RegisterPage() {
  // Care is single-tenant — self-serve signup would only create an orphan org
  // that requireOrgSession force-logs-out. Bounce to login. Commercial allows it.
  const { mode } = await getDeploymentContext();
  if (mode === "CARE_SINGLE_TENANT") redirect("/login");

  const session = await getSession();
  const validUser = session?.user
    ? await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { id: true, isActive: true, orgId: true },
      })
    : null;

  // Already logged in and onboarded → go to app.
  if (validUser?.isActive && validUser.orgId) redirect("/dashboard");
  // Logged in but no org → finish onboarding.
  if (validUser?.isActive) redirect("/onboarding");

  return (
    <main className="theme-blackgold min-h-dvh bg-[#0a0a0a]">
      {/* Ambient glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute left-1/2 top-0 h-[500px] w-[700px] -translate-x-1/2 rounded-full bg-[#C9A227]/8 blur-[120px]" />
      </div>

      <div className="grid min-h-dvh grid-cols-1 lg:grid-cols-[1fr_1fr]">

        {/* ── Left: branding panel ── */}
        <section className="relative hidden flex-col justify-between overflow-hidden bg-[linear-gradient(150deg,#0d0d0d_0%,#161616_50%,#1a1500_100%)] p-12 lg:flex">
          <div className="pointer-events-none absolute -left-16 top-1/3 h-80 w-80 rounded-full bg-[#C9A227]/10 blur-[80px]" />
          <div className="pointer-events-none absolute -right-10 bottom-20 h-60 w-60 rounded-full bg-[#C9A227]/6 blur-[60px]" />

          <Link href="/" aria-label="Home page" className="relative self-start">
            <AppLogoDark variant="lockup" height={40} priority />
          </Link>

          <div className="relative space-y-8">
            <div>
              <p className="text-xs font-semibold text-[#C9A227]/70">Business OS</p>
              <h1 className="mt-3 text-3xl font-semibold leading-snug text-white xl:text-4xl">
                Your operations,<br />fully organised
              </h1>
              <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/55">
                Set up your workspace in a minute.
              </p>
            </div>

            <div className="space-y-3">
              {[
                { icon: "◈", text: "Role-based access for your whole team" },
                { icon: "◈", text: "Client data stays private from external techs" },
                { icon: "◈", text: "Full audit trail on every job and status change" },
              ].map((item) => (
                <div key={item.text} className="flex items-start gap-3">
                  <span className="mt-0.5 text-[#C9A227]/60 text-xs">{item.icon}</span>
                  <p className="text-sm text-white/55">{item.text}</p>
                </div>
              ))}
            </div>
          </div>

          <p className="relative text-[0.8125rem] text-white/60"><SiteCredit withYear /></p>
        </section>

        {/* ── Right: register form ── */}
        <section className="flex min-h-dvh items-center justify-center px-5 py-10 lg:min-h-0 lg:bg-[#0d0d0d] lg:px-12">
          <div className="w-full max-w-sm">

            {/* Mobile logo */}
            <div className="mb-8 flex justify-center lg:hidden">
              <Link href="/" aria-label="Home page">
                <AppLogoDark variant="lockup" height={36} priority />
              </Link>
            </div>

            <BackToHome className="mb-5" />
            <h2 className="text-2xl font-semibold text-white">Create your account</h2>
            <p className="mt-1.5 text-sm text-white/60">No credit card needed.</p>

            <div className="mt-8">
              <RegisterForm />
            </div>

            <p className="mt-6 text-center text-xs text-white/60">
              Already have an account?{" "}
              <Link href="/login" className="text-[#C9A227]/70 transition hover:text-[#C9A227]">
                Sign in
              </Link>
            </p>
          </div>
        </section>

      </div>
    </main>
  );
}

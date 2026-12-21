// Reads the live session; never prerender.
export const dynamic = "force-dynamic";

import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { RegisterForm } from "./register-form";
import { robotCheckSiteKey } from "@/lib/auth/robot-check";
import { AppLogoLight } from "@/components/ui/AppLogo";
import { getDeploymentContext } from "@/lib/deployment-context";
import { getSession } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { SiteCredit } from "@/components/layout/SiteBrand";
import { BackToHome } from "@/components/auth/BackToHome";
// The landing's paper, faces and buttons (scoped to .duuka-landing).
import "@/app/landing.css";

export const metadata: Metadata = {
  title: "Create your account",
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
    <main className="duuka-landing">
      <div className="dl-auth">

        {/* ── Left: what they are signing up for (laptops only) ── */}
        <section className="dl-auth__aside">
          <Link href="/" aria-label="Home page" className="self-start">
            <AppLogoLight variant="lockup" height={36} priority />
          </Link>

          <div>
            <h1>Set up your shop, then book in the first job.</h1>
            <p className="dl-auth__lead">Name your business on the next screen.</p>

            <ul className="dl-auth__points">
              {[
                "Jobs in your trade\u2019s own stages, with sales, stock and the books beside them",
                "Each person sees only their own work",
                "Free to start, with no card",
              ].map((text) => (
                <li key={text}>
                  <span aria-hidden className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--dl-accent-deep)]" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="dl-auth__credit"><SiteCredit withYear /></p>
        </section>

        {/* ── Right: the sign up form ── */}
        <section className="dl-auth__main">
          <div className="dl-auth__box">

            {/* Logo only on phones; laptops show it in the left column. */}
            <div className="dl-auth__mobile-logo">
              <Link href="/" aria-label="Home page">
                <AppLogoLight variant="lockup" height={32} priority />
              </Link>
            </div>

            <BackToHome tone="paper" className="mb-5" />
            <h2>Create your account</h2>
            <p className="dl-auth__sub">No credit card needed.</p>

            <div className="mt-8">
              <RegisterForm robotCheckSiteKey={robotCheckSiteKey()} />
            </div>

            <p className="dl-form__note mt-6">
              Already have an account?{" "}
              <Link href="/login" className="dl-link">
                Sign in
              </Link>
            </p>
          </div>
        </section>

      </div>
    </main>
  );
}

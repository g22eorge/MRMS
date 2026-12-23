// Reads the live session and the DB; never prerender.
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { LoginForm } from "@/app/(auth)/login/login-form";
import { AppLogoLight } from "@/components/ui/AppLogo";
import { googleElsewhere, googleKeys, googleRefusal } from "@/lib/auth/google";
import { getDeploymentContext } from "@/lib/deployment-context";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { SiteCredit } from "@/components/layout/SiteBrand";
import { BackToHome } from "@/components/auth/BackToHome";
import Link from "next/link";
// The landing's paper, faces and buttons (scoped to .duuka-landing).
import "@/app/landing.css";

export const metadata: Metadata = {
  title: "Sign in",
  // Kept out of search: it took most of Duukar's search appearances, so new
  // visitors landed on a sign-in form instead of the home page or /register.
  robots: { index: false, follow: true },
  alternates: { canonical: "/login" },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const { error } = await searchParams;
  const google = googleKeys() !== null;
  const session = await getSession();
  // Care is single-tenant — no self-serve signup. Commercial keeps it.
  const { mode } = await getDeploymentContext();
  const allowSignup = mode !== "CARE_SINGLE_TENANT";
  const validUser = session?.user
    ? await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { id: true, isActive: true },
      })
    : null;

  if (validUser?.isActive) {
    redirect("/dashboard");
  }

  return (
    <main className="duuka-landing">
      <div className="dl-auth">

        {/* ── Left: what the app holds (laptops only) ── */}
        <section className="dl-auth__aside">
          <Link href="/" aria-label="Home page" className="self-start">
            <AppLogoLight variant="lockup" height={36} priority />
          </Link>

          <div>
            <h1>See what came in today and what is still owed.</h1>
            <p className="dl-auth__lead">Jobs, sales, stock and the books, for the whole team.</p>

            <ul className="dl-auth__list">
              {[
                {
                  label: "Jobs", desc: "Work orders and their stages",
                  icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>,
                },
                {
                  label: "Stock", desc: "Items, suppliers and counts",
                  icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/></svg>,
                },
                {
                  label: "Clients and sales", desc: "Clients, leads and follow ups",
                  icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
                },
                {
                  label: "Documents", desc: "Quotes, invoices and receipts",
                  icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/></svg>,
                },
                {
                  // A ledger, not a dollar sign: the amounts are shillings.
                  label: "Money", desc: "Payments, expenses and profit",
                  icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21Z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>,
                },
                {
                  label: "Reports", desc: "Takings, targets and exports",
                  icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>,
                },
                {
                  label: "Messages", desc: "WhatsApp, SMS and email",
                  icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>,
                },
                {
                  label: "Users and access", desc: "Who sees what",
                  icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></svg>,
                },
              ].map((m) => (
                <li key={m.label}>
                  {m.icon}
                  <b>{m.label}</b>
                  <span>{m.desc}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="dl-auth__credit"><SiteCredit withYear /></p>
        </section>

        {/* ── Right: the sign in form ── */}
        <section className="dl-auth__main">
          <div className="dl-auth__box">

            {/* Logo only on phones; laptops show it in the left column. */}
            <div className="dl-auth__mobile-logo">
              <Link href="/" aria-label="Home page">
                <AppLogoLight variant="lockup" height={32} priority />
              </Link>
            </div>

            <BackToHome tone="paper" className="mb-5" />
            <h2>Sign in</h2>

            <div className="mt-8">
              <LoginForm google={google} googleElsewhere={googleElsewhere((await headers()).get("host"))} refusal={google ? googleRefusal(error) : null} allowSignup={allowSignup} supportWhatsappNumber={process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || undefined} />
            </div>
          </div>
        </section>

      </div>
    </main>
  );
}

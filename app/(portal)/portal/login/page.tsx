import { redirect } from "next/navigation";

import { clientPageBusinessName } from "@/lib/client-tab-title";
import { getPortalSession } from "@/lib/portal-auth";
import { PortalLoginForm } from "./PortalLoginForm";

export const dynamic = "force-dynamic";

export default async function PortalLoginPage({ searchParams }: { searchParams: Promise<{ closed?: string }> }) {
  const closed = (await searchParams).closed === "1";
  const existing = await getPortalSession();
  if (existing) redirect("/portal/dashboard");
  const business = await clientPageBusinessName();

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <p className="text-[0.75rem] font-bold text-[var(--accent)]">{business ? `${business} · Client portal` : "Client portal"}</p>
          <h1 className="mt-1 text-xl font-black text-[var(--ink)]">{business ? "Sign in to track your repairs" : "Sign in to track your jobs"}</h1>
        </div>
        {closed ? (
          <p role="status" className="rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-3 text-center text-[0.8125rem] text-[var(--ink)]">
            This client portal is closed. Please contact {business ?? "the business that gave you your login"}.
          </p>
        ) : null}
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 shadow-sm">
          <PortalLoginForm />
        </div>
        <p className="text-center text-[0.75rem] text-[var(--ink-muted)]">
          Forgotten your password? Ask {business ?? "the business that gave you your login"} to reset it.
        </p>
      </div>
    </div>
  );
}

// Reads the live session; never prerender.
export const dynamic = "force-dynamic";

import { headers } from "next/headers";

import { getCurrentUserRole } from "@/lib/session";
import { ChangePasswordForm } from "@/components/settings/ChangePasswordForm";
import { ProfileForm } from "@/components/settings/ProfileForm";
import { GoogleCard } from "@/components/settings/GoogleCard";
import { TwoFactorCard } from "@/components/settings/TwoFactorCard";
import { googleElsewhere, googleKeys, googleRefusal } from "@/lib/auth/google";
import { userHasPlatformConsoleAccess } from "@/lib/platform/login-redirect";
import { prisma } from "@/lib/prisma";
import { LOCALES, localeOrDefault } from "@/lib/i18n";
import { LanguageForm } from "@/components/settings/LanguageForm";
import { disconnectGoogleAction, setOrgLocaleAction } from "./actions";
import { readFailed } from "@/lib/read-failed";
import { TwoStepNotice } from "@/components/settings/TwoStepNotice";
import { twoStepStatus } from "@/lib/auth/two-step-policy";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ error?: string | string[] }> }) {
  const { error } = await searchParams;
  const { user } = await getCurrentUserRole();
  const orgLocale = user?.orgId
    ? localeOrDefault((await prisma.organization.findUnique({ where: { id: user.orgId }, select: { locale: true } }).catch(readFailed("(app)/settings/profile/page.tsx", null)))?.locale)
    : null;
  const security = user?.id
    ? await prisma.user.findUnique({ where: { id: user.id }, select: { twoFactorEnabled: true } }).catch(readFailed("(app)/settings/profile/page.tsx", null))
    : null;
  const google = googleKeys() && user?.id
    ? {
        connected: (await prisma.account.count({ where: { userId: user.id, providerId: "google" } })) > 0,
        needsTwoStep: !security?.twoFactorEnabled && (await userHasPlatformConsoleAccess(user.email)),
        elsewhere: googleElsewhere((await headers()).get("host")),
      }
    : null;

  return (
    <div className="max-w-3xl space-y-4">
      {(() => {
        const status = twoStepStatus({ role: user.role, twoFactorEnabled: security?.twoFactorEnabled });
        return status === "ok" ? null : <TwoStepNotice status={status} onSetupPage />;
      })()}
      <ProfileForm name={user.name} email={user.email} role={user.role} phone={user.phone} />
      <ChangePasswordForm />
      <TwoFactorCard enabled={Boolean(security?.twoFactorEnabled)} />
      {google ? <GoogleCard key={String(google.connected)} {...google} refusal={googleRefusal(error)} disconnect={disconnectGoogleAction} /> : null}
      {user.role === "ADMIN" && orgLocale !== null ? (
        <section className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
          <h2 className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Language</h2>
          <div className="space-y-3 px-4 py-3">
            <p className="text-[0.8125rem] text-[var(--ink-muted)]">For everyone in your business. Documents and messages stay in English.</p>
            <LanguageForm current={orgLocale} options={LOCALES} action={setOrgLocaleAction} />
          </div>
        </section>
      ) : null}
    </div>
  );
}

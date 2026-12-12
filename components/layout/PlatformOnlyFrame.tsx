import type { Role } from "@prisma/client";
import type { ReactNode } from "react";

import { ClientOnlySidebar } from "@/components/layout/ClientOnlySidebar";
import { ConnectionGuard } from "@/components/layout/ConnectionGuard";
import { Header } from "@/components/layout/Header";
import { PageThemeHeader } from "@/components/layout/PageThemeHeader";
import { SiteBrandProvider } from "@/components/layout/SiteBrand";
import { IdleLogout } from "@/components/shared/IdleLogout";
import { PopupMenuDismiss } from "@/components/shared/PopupMenuDismiss";
import { FlashToast } from "@/components/ui/FlashToast";

/**
 * AppFrame for a platform admin who belongs to no organisation. The same
 * sidebar and header, with only the Platform links: every workspace page would
 * send them straight back here.
 */
export function PlatformOnlyFrame({
  user,
  sectionNav,
  viewingBanner,
  children,
}: {
  user: { name: string; email: string; role: Role; permissions?: string[] };
  sectionNav: ReactNode;
  viewingBanner: ReactNode;
  children: ReactNode;
}) {
  return (
    <SiteBrandProvider site="app">
      {viewingBanner}
      <div className="min-h-dvh overflow-x-clip md:flex md:h-screen md:overflow-hidden">
        <IdleLogout />
        <ClientOnlySidebar role={user.role} permissions={user.permissions} isPlatformAdmin platformOnly />
        <div className="relative flex min-h-screen min-w-0 flex-1 flex-col overflow-x-clip md:h-full md:min-h-0">
          <Header userName={user.name} userEmail={user.email} role={user.role} permissions={user.permissions} isPlatformAdmin platformOnly />
          <main className="fade-in flex-1 overflow-x-hidden px-4 pb-[var(--mobile-shell-bottom)] pt-[var(--mobile-shell-top)] md:min-h-0 md:overflow-y-auto md:px-6 md:pb-8">
            <div className="calm-scope mobile-page-shell mx-auto w-full max-w-lg md:max-w-[1240px] md:space-y-5 xl:max-w-[1360px]">
              <PageThemeHeader role={user.role} permissions={user.permissions} />
              <FlashToast />
              <ConnectionGuard />
              {sectionNav}
              {children}
            </div>
          </main>
        </div>
        <PopupMenuDismiss />
      </div>
    </SiteBrandProvider>
  );
}

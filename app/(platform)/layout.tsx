// Every page here reads the live session, so none may be prerendered.
export const dynamic = "force-dynamic";

import { AppFrame } from "@/components/layout/AppFrame";
import { ImpersonationBanner } from "@/components/layout/ImpersonationBanner";
import { PlatformOnlyFrame } from "@/components/layout/PlatformOnlyFrame";
import { HubTabs } from "@/components/shared/HubTabs";
import { PLATFORM_SECTION } from "@/lib/nav/sidebar-model";
import { consoleOrgSession } from "@/lib/org-context";
import { requirePlatformAdmin } from "@/lib/platform-admin";
import { IMPERSONATION_MAX_AGE_MS, readImpersonation } from "@/lib/platform/impersonation";
import { prisma } from "@/lib/prisma";

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  const workspace = await consoleOrgSession();

  const viewing = await readImpersonation(admin.email);
  const viewed = viewing ? await prisma.organization.findUnique({ where: { id: viewing.orgId }, select: { name: true } }) : null;
  const viewingBanner = viewing ? (
    <ImpersonationBanner orgName={viewed?.name ?? null} startedAt={viewing.startedAt} maxAgeMs={IMPERSONATION_MAX_AGE_MS} onConsole />
  ) : null;

  // Below lg there is no sidebar, so the console's pages are tabs there.
  const sectionNav = (
    <div className="lg:hidden">
      <HubTabs items={PLATFORM_SECTION.items.map(({ href, label }) => ({ href, label }))} />
    </div>
  );

  return workspace ? (
    <AppFrame workspace={workspace} quickAction={false} sectionNav={sectionNav} viewingBanner={viewingBanner}>{children}</AppFrame>
  ) : (
    <PlatformOnlyFrame user={admin} sectionNav={sectionNav} viewingBanner={viewingBanner}>{children}</PlatformOnlyFrame>
  );
}

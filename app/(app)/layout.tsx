// The whole segment reads the live session (requireOrgSession here and in nested
// layouts), so no page beneath it may be prerendered at build time — the build
// crashes on it. Covers every page in this segment in one place.
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { cache } from "react";

import { AppFrame } from "@/components/layout/AppFrame";
import { EIS_ORG_ID, EIS_ORG_NAME } from "@/lib/org";
import { requireOrgSession } from "@/lib/org-context";
import { TwoStepNotice } from "@/components/settings/TwoStepNotice";
import { twoStepStatus } from "@/lib/auth/two-step-policy";

// Once signed in, the brand follows the account, not the address: Eagle Info's
// own staff see Eagle Info Solutions on app.* too, and every other business
// sees Duukar on care.* too. Signed-out pages still go by the host (root
// layout). Cached so the metadata and the layout share one session lookup.
const orgSession = cache(requireOrgSession);

export async function generateMetadata(): Promise<Metadata> {
  const { orgId } = await orgSession();
  const name = orgId === EIS_ORG_ID ? EIS_ORG_NAME : "Duukar";
  return { title: { absolute: name, template: `%s | ${name}` }, appleWebApp: { capable: true, title: name, statusBarStyle: "black" } };
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const workspace = await orgSession();
  // Before two-step sign-in becomes required for this account, a notice on
  // every page (lib/auth/two-step-policy.ts). After it, getCurrentUserRole
  // already sends the account to Settings -> Profile.
  const twoStep = workspace.user
    ? twoStepStatus({ role: workspace.user.role, twoFactorEnabled: workspace.user.twoFactorEnabled })
    : "ok";
  return (
    <AppFrame workspace={workspace}>
      {twoStep === "due" ? (
        <div className="mb-4">
          <TwoStepNotice status="due" />
        </div>
      ) : null}
      {children}
    </AppFrame>
  );
}

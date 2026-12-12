// The whole segment reads the live session (requireOrgSession here and in nested
// layouts), so no page beneath it may be prerendered at build time — the build
// crashes on it. Covers every page in this segment in one place.
export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import { cache } from "react";

import { AppFrame } from "@/components/layout/AppFrame";
import { EIS_ORG_ID, EIS_ORG_NAME } from "@/lib/org";
import { requireOrgSession } from "@/lib/org-context";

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
  return <AppFrame workspace={await orgSession()}>{children}</AppFrame>;
}

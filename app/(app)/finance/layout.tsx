// The whole segment reads the live session (requireOrgSession here and in nested
// layouts), so no page beneath it may be prerendered at build time — the build
// crashes on it. Covers every page in this segment in one place.
export const dynamic = "force-dynamic";

import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { FinanceShell } from "@/components/finance/FinanceShell";
import { canAccessFinanceHub, financeNavForRole } from "@/lib/finance/routes";
import { OrgModule, requireModule } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";

export default async function FinanceLayout({ children }: { children: ReactNode }) {
  const { user } = await requireOrgSession();
  if (!canAccessFinanceHub(user.role)) {
    redirect("/dashboard");
  }
  // The menus hide Finance when Invoicing is switched off; this stops the
  // address being typed.
  await requireModule(OrgModule.INVOICING);

  const items = financeNavForRole(user.role);

  return <FinanceShell items={items}>{children}</FinanceShell>;
}

// The whole segment reads the live session (requireOrgSession here and in nested
// layouts), so no page beneath it may be prerendered at build time — the build
// crashes on it. Covers every page in this segment in one place.
export const dynamic = "force-dynamic";

import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { FinanceShell } from "@/components/finance/FinanceShell";
import { financeNavFor } from "@/lib/finance/routes";
import { OrgModule, requireModule } from "@/lib/module-access";
import { requireOrgSession } from "@/lib/org-context";

export default async function FinanceLayout({ children }: { children: ReactNode }) {
  const { user } = await requireOrgSession();
  // Someone who only enters their own expenses has the one tab. Every page
  // under here checks for itself as well (tests/unit/person-limits.test.ts).
  const items = financeNavFor(user);
  if (items.length === 0) redirect("/dashboard");
  // The menus hide Finance when Invoicing is switched off; this stops the
  // address being typed.
  await requireModule(OrgModule.INVOICING);

  return <FinanceShell items={items}>{children}</FinanceShell>;
}

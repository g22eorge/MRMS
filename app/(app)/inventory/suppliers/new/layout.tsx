// The page below is a client component and cannot check the session itself.
// Same rule as the suppliers list and the save action.
export const dynamic = "force-dynamic";

import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { pageAdmits } from "@/lib/nav/page-guards";
import { getCurrentUserRole } from "@/lib/session";

export default async function NewSupplierGate({ children }: { children: ReactNode }) {
  const { user } = await getCurrentUserRole();
  if (!pageAdmits("/inventory/suppliers", user)) redirect("/inventory");
  return <>{children}</>;
}

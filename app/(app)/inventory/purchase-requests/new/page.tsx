import { redirect } from "next/navigation";

import { prisma, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { NewPurchaseRequestForm } from "./NewPurchaseRequestForm";

export const dynamic = "force-dynamic";

export default async function NewPurchaseRequestPage({ searchParams }: { searchParams?: Promise<{ item?: string }> }) {
  const startWith = (await searchParams)?.item;
  const { user, orgId, org } = await requireOrgSession();
  if (!can.manageInventory(user)) redirect("/inventory");

  const [suppliers, parts] = await Promise.all([
    prisma.supplier.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.part.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, sku: true, name: true, unitCost: true } }),
  ]);

  return (
    <div className="space-y-4">
      <RecordActionBar backHref="/inventory/purchase-requests" title="New purchase request" />

      <NewPurchaseRequestForm suppliers={suppliers} showCosts={can.viewCosts(user)} parts={toClientSafe(can.viewCosts(user) ? parts : parts.map((p) => ({ ...p, unitCost: null })))} startWithPartId={parts.some((p) => p.id === startWith) ? startWith : undefined} currency={org.baseCurrency} />
    </div>
  );
}

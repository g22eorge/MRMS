import { redirect } from "next/navigation";
import { prisma, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { pageAdmits } from "@/lib/nav/page-guards";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { NewPurchaseOrderForm } from "./NewPurchaseOrderForm";

export const dynamic = "force-dynamic";

export default async function NewPurchaseOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ supplierId?: string; fast?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  if (!pageAdmits("/inventory/purchase-orders/new", user)) redirect("/inventory");

  const { supplierId, fast } = await searchParams;

  const [suppliers, parts] = await Promise.all([
    prisma.supplier.findMany({
      where: { orgId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.part.findMany({
      where: { orgId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, sku: true, unitCost: true },
    }),
  ]);

  return (
    <div className="space-y-4">
      <RecordActionBar backHref="/inventory/purchase-orders" title={fast === "1" ? "Record a purchase already received" : "New order"} />

      <NewPurchaseOrderForm
        suppliers={suppliers}
        parts={toClientSafe(parts)}
        defaultSupplierId={supplierId}
        fastMode={fast === "1"}
        currency={org.baseCurrency}
      />
    </div>
  );
}

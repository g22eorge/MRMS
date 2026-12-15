import { redirect } from "next/navigation";
import { prisma, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { pageAdmits } from "@/lib/nav/page-guards";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/Button";
import { NewPurchaseOrderForm } from "./NewPurchaseOrderForm";

export const dynamic = "force-dynamic";

export default async function NewPurchaseOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ supplierId?: string; fast?: string }>;
}) {
  const { user, orgId } = await requireOrgSession();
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
      <PageHeader
        title={fast === "1" ? "Record a purchase already received" : "New order"}
        actions={<Button href="/inventory/purchase-orders" variant="secondary" size="sm">All orders</Button>}
      />

      <NewPurchaseOrderForm
        suppliers={suppliers}
        parts={toClientSafe(parts)}
        defaultSupplierId={supplierId}
        fastMode={fast === "1"}
      />
    </div>
  );
}

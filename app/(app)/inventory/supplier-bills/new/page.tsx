import { redirect } from "next/navigation";
import { RecordActionBar } from "@/components/record/RecordActionBar";

import { prisma, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { NewSupplierBillForm } from "./NewSupplierBillForm";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

export default async function NewSupplierBillPage({
  searchParams,
}: {
  searchParams: Promise<{ supplierId?: string; poId?: string; grnId?: string }>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  if (!can.manageInventory(user)) redirect("/inventory");
  const params = await searchParams;

  const [suppliers, purchaseOrders, goodsReceived] = await Promise.all([
    prisma.supplier.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, paymentTermsDays: true } }),
    prisma.purchaseOrder.findMany({
      // Orders and receipts of the person's own branch only (ADR-012).
      where: { orgId, ...branchWhere(user), status: { in: ["ORDERED", "PARTIAL", "RECEIVED"] } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        supplierId: true,
        reference: true,
        items: {
          orderBy: { createdAt: "asc" },
          select: { description: true, qtyOrdered: true, unitCost: true },
        },
      },
    }).catch(readFailed("(app)/inventory/supplier-bills/new/page.tsx", [])),
    prisma.goodsReceived.findMany({
      where: { orgId, ...branchWhere(user), status: "POSTED" },
      orderBy: { receivedAt: "desc" },
      select: {
        id: true,
        supplierId: true,
        poId: true,
        grnNumber: true,
        items: {
          orderBy: { createdAt: "asc" },
          select: { description: true, quantity: true, unitCost: true },
        },
      },
    }).catch(readFailed("(app)/inventory/supplier-bills/new/page.tsx", [])),
  ]);

  return (
    <div className="space-y-4">
      <RecordActionBar backHref="/inventory/supplier-bills" title="New bill" />
      <NewSupplierBillForm
        suppliers={suppliers}
        purchaseOrders={toClientSafe(purchaseOrders)}
        goodsReceived={toClientSafe(goodsReceived)}
        defaultSupplierId={params.supplierId}
        defaultPoId={params.poId}
        defaultGrnId={params.grnId}
        baseCurrency={org.baseCurrency}
        currencies={org.supportedCurrencies}
      />
    </div>
  );
}

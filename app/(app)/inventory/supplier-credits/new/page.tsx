import { notFound, redirect } from "next/navigation";

import { RecordActionBar } from "@/components/record/RecordActionBar";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { pageAdmits } from "@/lib/nav/page-guards";
import { shortId } from "@/lib/routing/short-ref";
import { realSuppliers } from "@/lib/inventory/purchase-details";
import { returnableByGrnItem } from "@/lib/procurement/supplier-credits";
import { BOOKED_BILL_STATUSES } from "@/lib/procurement/bill-status";
import { NewSupplierCreditForm } from "./NewSupplierCreditForm";

export const dynamic = "force-dynamic";

export default async function NewSupplierCreditPage({ searchParams }: { searchParams: Promise<{ billId?: string; supplierId?: string }> }) {
  const { user, orgId, org } = await requireOrgSession();
  if (!pageAdmits("/inventory/supplier-credits", user)) redirect("/inventory");
  const params = await searchParams;

  if (params.billId) {
    // A bill of another branch is treated as not there (ADR-012).
    const bill = await prisma.supplierBill.findFirst({
      where: { id: params.billId, orgId, ...branchWhere(user), status: { in: BOOKED_BILL_STATUSES } },
      select: {
        id: true, billNumber: true, currency: true, grnId: true,
        supplier: { select: { id: true, name: true } },
        grn: { select: { grnNumber: true, locationId: true, items: { orderBy: { createdAt: "asc" }, select: { id: true, description: true, quantity: true, unitCost: true, partId: true, part: { select: { trackSerials: true, purchaseUomFactor: true } } } } } },
      },
    });
    if (!bill) notFound();
    const returnable = bill.grnId ? await returnableByGrnItem(prisma, orgId, bill.grnId) : new Map<string, number>();
    const received = (bill.grn?.items ?? [])
      .filter((item) => item.partId && (returnable.get(item.id) ?? 0) > 0)
      .map((item) => ({ id: item.id, description: item.description, unitCost: item.unitCost, left: returnable.get(item.id) ?? 0,
        serials: item.part?.trackSerials && item.partId
          ? { partId: item.partId, locationId: bill.grn?.locationId ?? null, unitsEach: item.part.purchaseUomFactor && item.part.purchaseUomFactor > 0 ? item.part.purchaseUomFactor : 1 }
          : null,
      }));
    return (
      <div className="space-y-4">
        <RecordActionBar backHref={`/inventory/supplier-bills/${shortId(bill.id)}`} title={`Credit note on ${bill.billNumber}`} />
        <NewSupplierCreditForm
          bill={{ id: bill.id, currency: bill.currency, supplierName: bill.supplier.name, received }}
          suppliers={[]}
          baseCurrency={org.baseCurrency}
          currencies={org.supportedCurrencies}
        />
      </div>
    );
  }

  const suppliers = await prisma.supplier.findMany({ where: { orgId, isActive: true, ...realSuppliers }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return (
    <div className="space-y-4">
      <RecordActionBar backHref="/inventory/supplier-credits" title="New supplier credit" />
      <NewSupplierCreditForm
        bill={null}
        suppliers={suppliers}
        defaultSupplierId={params.supplierId}
        baseCurrency={org.baseCurrency}
        currencies={org.supportedCurrencies}
      />
    </div>
  );
}

import { notFound, redirect } from "next/navigation";

import { RecordActionBar } from "@/components/record/RecordActionBar";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { canSeeBranch } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { recordId } from "@/lib/routing/record-ref";
import { shortId } from "@/lib/routing/short-ref";
import { eatDateKey } from "@/lib/date-eat";
import { billEditable } from "@/lib/procurement/bill-status";
import { readFailed } from "@/lib/read-failed";
import { EditSupplierBillForm } from "./EditSupplierBillForm";

export const dynamic = "force-dynamic";

export default async function EditSupplierBillPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: ref } = await params;
  const { user, orgId, org } = await requireOrgSession();
  if (!can.manageInventory(user)) redirect("/inventory");
  const id = await recordId("supplierBill", ref, orgId);

  const bill = await prisma.supplierBill.findUnique({
    where: { id },
    select: {
      id: true, orgId: true, branchId: true, billNumber: true, status: true, paidAmount: true,
      supplierRef: true, currency: true, exchangeRateToBase: true, taxAmount: true, issuedAt: true, dueAt: true, notes: true,
      supplier: { select: { name: true } },
      items: { orderBy: { createdAt: "asc" }, select: { description: true, quantity: true, unitCost: true } },
    },
  }).catch(readFailed("(app)/inventory/supplier-bills/[id]/edit/page.tsx", null));
  // A bill of another branch is treated as not there (ADR-012).
  if (!bill || bill.orgId !== orgId || !canSeeBranch(user, bill.branchId)) notFound();
  const billHref = `/inventory/supplier-bills/${shortId(bill.id)}`;
  if (!billEditable(bill)) redirect(billHref);

  return (
    <div className="space-y-4">
      <RecordActionBar backHref={billHref} title={`Change ${bill.billNumber}`} />
      <EditSupplierBillForm
        bill={{
          id: bill.id,
          billHref,
          supplierName: bill.supplier.name,
          supplierRef: bill.supplierRef ?? "",
          currency: bill.currency ?? org.baseCurrency,
          exchangeRate: bill.exchangeRateToBase ? String(bill.exchangeRateToBase) : "",
          taxAmount: bill.taxAmount,
          issuedOn: eatDateKey(bill.issuedAt),
          dueOn: bill.dueAt ? eatDateKey(bill.dueAt) : "",
          notes: bill.notes ?? "",
          items: bill.items,
        }}
        baseCurrency={org.baseCurrency}
        currencies={org.supportedCurrencies}
      />
    </div>
  );
}

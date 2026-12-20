import { redirect } from "next/navigation";

import { prisma, toClientSafe } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { branchWhere } from "@/lib/branches/scope";
import { can } from "@/lib/permissions";
import { systemQuantitiesAt } from "@/lib/inventory/stock-count";
import { RecordActionBar } from "@/components/record/RecordActionBar";
import { NewStockCountForm } from "./NewStockCountForm";
import { readFailed } from "@/lib/read-failed";

export const dynamic = "force-dynamic";

export default async function NewStockCountPage() {
  const { user, orgId } = await requireOrgSession();
  if (!can.manageInventory(user)) redirect("/inventory");

  const [locations, parts] = await Promise.all([
    prisma.stockLocation.findMany({ where: { orgId, ...branchWhere(user), isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }).catch(readFailed("(app)/inventory/stock-counts/new/page.tsx", [])),
    prisma.part.findMany({ where: { orgId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, sku: true, name: true, qtyOnHand: true } }),
  ]);
  // What the system expects at each location, so the form shows the figure
  // the count is measured against.
  const partIds = parts.map((part) => part.id);
  const systemByLocation: Record<string, Record<string, number>> = {};
  for (const location of locations) {
    systemByLocation[location.id] = Object.fromEntries(await systemQuantitiesAt(prisma, orgId, location.id, partIds));
  }

  return (
    <div className="space-y-4">
      <RecordActionBar backHref="/inventory/stock-counts" title="New stock count" />

      <NewStockCountForm locations={locations} systemByLocation={toClientSafe(systemByLocation)} parts={toClientSafe(parts.map((part) => ({ id: part.id, sku: part.sku, name: part.name, qty: part.qtyOnHand })))} />
    </div>
  );
}

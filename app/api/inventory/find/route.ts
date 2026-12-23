import { NextRequest, NextResponse } from "next/server";

import { branchWhere } from "@/lib/branches/scope";
import { findItems } from "@/lib/inventory/find-items";
import { findSellingLocation } from "@/lib/inventory/locations";
import { assertModule } from "@/lib/module-access";
import { canOpenPage } from "@/lib/nav/page-access";
import { requireOrgSession } from "@/lib/org-context";
import { prisma } from "@/lib/prisma";

/** Items to choose from as a name or code is typed at the till. Selling prices only, never cost. */
export async function GET(req: NextRequest) {
  const { user, orgId } = await requireOrgSession();
  await assertModule(orgId, "POS");
  if (!canOpenPage("/pos", user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const query = (req.nextUrl.searchParams.get("q") ?? "").slice(0, 80);
  const saleId = req.nextUrl.searchParams.get("saleId") ?? "";
  const sale = await prisma.sale.findFirst({ where: { id: saleId, orgId, ...branchWhere(user) }, select: { branchId: true, client: { select: { wholesale: true } }, items: { where: { partId: { not: null } }, select: { partId: true, quantity: true, saleUomFactor: true } } } });
  if (!sale) return NextResponse.json({ items: [] });
  const onSale = new Map<string, number>();
  for (const line of sale.items) if (line.partId) onSale.set(line.partId, (onSale.get(line.partId) ?? 0) + line.quantity * (line.saleUomFactor ?? 1));
  const items = await findItems(prisma, {
    orgId, query, locationId: await findSellingLocation(prisma, orgId, sale.branchId), wholesaleClient: sale.client?.wholesale, onSale,
  });
  return NextResponse.json({ items });
}

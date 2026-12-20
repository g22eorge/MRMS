/**
 * The business's price list, read for the quotation forms (trade workspaces).
 * Server only.
 */
import { prisma } from "@/lib/prisma";
import type { PriceListEntry } from "./price-list";

export async function loadPriceList(orgId: string): Promise<PriceListEntry[]> {
  const rows = await prisma.orgPriceItem
    .findMany({ where: { orgId, isActive: true }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] })
    .catch(() => []);
  return rows.map((r): PriceListEntry =>
    r.kind === "KIT"
      ? { id: r.id, kind: "KIT", name: r.name, parts: Array.isArray(r.kitParts) ? (r.kitParts as { partId: string; qty: number }[]) : [] }
      : { id: r.id, kind: "SERVICE", name: r.name, unit: r.unit, price: r.price === null ? null : Number(r.price) },
  );
}

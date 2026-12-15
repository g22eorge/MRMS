import { prisma, type Db, type TxClient } from "@/lib/prisma";

/**
 * Generate a unique org-scoped SKU for items created without one — sequential
 * SKU-#### based on the org's current max, with a short retry to absorb races
 * (the @@unique([sku, orgId]) constraint still backstops it).
 */
export async function generatePartSku(orgId: string, db: Db | TxClient = prisma): Promise<string> {
  const rows = await db.part.findMany({
    where: { orgId, sku: { startsWith: "SKU-" , mode: "insensitive" as const} },
    select: { sku: true },
  });
  let max = 0;
  for (const { sku } of rows) {
    const m = /^SKU-(\d+)$/.exec(sku);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  for (let i = 1; i <= 25; i += 1) {
    const candidate = `SKU-${String(max + i).padStart(4, "0")}`;
    const clash = await db.part.findFirst({ where: { orgId, sku: candidate }, select: { id: true } });
    if (!clash) return candidate;
  }
  return `SKU-${String(max + 1).padStart(4, "0")}-${orgId.slice(-4)}`;
}

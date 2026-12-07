import type { Role } from "@prisma/client";

import type { TxClient } from "@/lib/prisma";
import { targetPeopleWhere } from "@/lib/targets/branch-scope";

/**
 * The salesperson on a quotation or invoice: who the sale is credited to on
 * targets and Reports. It defaults to whoever raises the document and can be
 * changed to anyone active in the business who is not an external technician.
 * Someone limited to a branch picks from their branch's people (ADR-012).
 */

export type SalesPersonOption = { id: string; name: string };

const NOT_SELLERS: Role[] = ["TECHNICIAN_EXTERNAL"];

/** The people who can be picked, for the form. */
export async function loadSalesPeople(
  db: TxClient,
  orgId: string,
  user: { role: string; branchId?: string | null },
): Promise<SalesPersonOption[]> {
  return db.user.findMany({
    where: { orgId, isActive: true, role: { notIn: NOT_SELLERS }, ...targetPeopleWhere(user) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
}

/**
 * The salesperson to store for a submitted form value. Empty means `fallback`
 * (the person raising it, or the value already stored). An id that is not an
 * active seller of this business is refused, so a forged form cannot credit a
 * sale to someone in another business.
 */
export async function resolveSalesPersonId(
  db: TxClient,
  orgId: string,
  raw: FormDataEntryValue | string | null | undefined,
  fallback: string | null,
): Promise<string | null> {
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!id) return fallback;
  if (id === fallback) return id;
  const found = await db.user.findFirst({
    where: { id, orgId, isActive: true, role: { notIn: NOT_SELLERS } },
    select: { id: true },
  });
  if (!found) throw new Error("That salesperson is not an active member of this business.");
  return found.id;
}

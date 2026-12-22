import { docNo } from "@/lib/document-number-display";
import type { Db, TxClient } from "@/lib/prisma";

/**
 * The supplier's own invoice number on a bill, and the one rule about it: a
 * supplier's invoice is billed once (owner, 2026-12-23). The same number from
 * the same supplier on a second bill that is not cancelled is refused, so one
 * invoice cannot be paid twice. Compared ignoring case and spacing.
 */

/** The number as typed, without stray spaces; null when blank. */
export function cleanSupplierRef(raw: unknown): string | null {
  const value = String(raw ?? "").replace(/\s+/g, " ").trim();
  return value ? value : null;
}

/** The bill that already carries this supplier's number, if any. */
export async function billWithSupplierRef(
  db: Db | TxClient,
  input: { orgId: string; supplierId: string; supplierRef: string | null; exceptBillId?: string | null },
): Promise<{ id: string; billNumber: string } | null> {
  if (!input.supplierRef) return null;
  return db.supplierBill.findFirst({
    where: {
      orgId: input.orgId,
      supplierId: input.supplierId,
      supplierRef: { equals: input.supplierRef, mode: "insensitive" },
      status: { not: "CANCELLED" },
      ...(input.exceptBillId ? { id: { not: input.exceptBillId } } : {}),
    },
    select: { id: true, billNumber: true },
  });
}

export function duplicateSupplierRefMessage(supplierRef: string, billNumber: string): string {
  return `Supplier invoice ${supplierRef} is already on bill ${docNo(billNumber)}.`;
}

/** Thrown inside a transaction when the number was taken between the check and the write. */
export class DuplicateSupplierRef extends Error {}

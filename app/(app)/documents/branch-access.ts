import { branchLimit, branchWhere } from "@/lib/branches/scope";
import { prisma } from "@/lib/prisma";

/**
 * Is this record on the signed-in person's branch (ADR-012)? For server
 * actions that pass an id to a shared helper which looks the record up by
 * orgId alone: call this first and treat `false` as "not found".
 *
 * Someone who sees every branch (administrators, staff with no branch) gets
 * `true` without a query, so their actions are unchanged.
 */
export type BranchRecordModel =
  | "invoice"
  | "quotation"
  | "payment"
  | "receipt"
  | "refund"
  | "creditNote"
  | "deliveryNote"
  | "sale"
  | "job";

export async function recordOnUserBranch(
  user: { role: string; branchId?: string | null },
  orgId: string,
  model: BranchRecordModel,
  id: string | null | undefined,
): Promise<boolean> {
  if (!branchLimit(user)) return true;
  if (!id) return false;
  const where = { id, orgId, ...branchWhere(user) };
  const select = { id: true } as const;
  switch (model) {
    case "invoice":
      return Boolean(await prisma.invoice.findFirst({ where, select }));
    case "quotation":
      return Boolean(await prisma.quotation.findFirst({ where, select }));
    case "payment":
      return Boolean(await prisma.payment.findFirst({ where, select }));
    case "receipt":
      return Boolean(await prisma.receipt.findFirst({ where, select }));
    case "refund":
      return Boolean(await prisma.refund.findFirst({ where, select }));
    case "creditNote":
      return Boolean(await prisma.creditNote.findFirst({ where, select }));
    case "deliveryNote":
      return Boolean(await prisma.deliveryNote.findFirst({ where, select }));
    case "sale":
      return Boolean(await prisma.sale.findFirst({ where, select }));
    case "job":
      return Boolean(await prisma.job.findFirst({ where, select }));
  }
}

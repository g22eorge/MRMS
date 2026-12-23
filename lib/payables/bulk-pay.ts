/**
 * What "Pay all N in this age group" on Payables pays (ADR-012).
 *
 * The same union the Everything tab shows (open supplier bills, unpaid
 * expenses, external technician dues), on the branch the page shows, in one
 * age group. The page counts these rows and payBucketAction pays them, so the
 * two must read the same branch: the person's own if they are limited to one,
 * else the branch they picked (checked against the business's branches), else
 * every branch.
 */
import type { Prisma } from "@prisma/client";

import { resolveTechCost } from "@/lib/billing";
import { TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { prisma } from "@/lib/prisma";
import { resolveBranchView } from "@/lib/reports/branch-view";

export const BULK_BUCKETS = ["current", "d30", "d60", "d61"] as const;
export type BulkBucket = (typeof BULK_BUCKETS)[number];
export const BULK_MAX_ROWS = 50;

export type BulkPayRow =
  | { kind: "BILL"; id: string; amount: number; age: number }
  | { kind: "EXPENSE"; id: string; amount: number; age: number }
  | { kind: "TECH"; id: string; amount: number; age: number };

const DAY = 86_400_000;
const TECH_DONE = TECH_COST_DUE_STATUSES;

/**
 * The branch condition a bulk payment runs under: a limited person's own
 * branch whatever was sent; otherwise the picked branch if it is one of this
 * business's, else every branch.
 */
export async function bulkPayBranch(
  orgId: string,
  user: { role: string; branchId?: string | null },
  rawPicked: string | null | undefined,
): Promise<{ branchId?: string }> {
  return (await resolveBranchView(orgId, user, rawPicked)).where;
}

/** The rows in one age group, on one branch condition, capped at BULK_MAX_ROWS. */
export async function bulkPayTargets(
  orgId: string,
  branch: { branchId?: string },
  bucket: BulkBucket,
  now: number = Date.now(),
  /** The expenses this person may see (lib/finance/expense-scope.ts). */
  expenseWhere: Prisma.ExpenseWhereInput = {},
): Promise<BulkPayRow[]> {
  const ageOf = (d: Date | null | undefined) => (d ? Math.max(0, Math.floor((now - new Date(d).getTime()) / DAY)) : 0);
  const overdueOf = (d: Date | null | undefined) => {
    if (!d) return null;
    const diff = Math.floor((now - new Date(d).getTime()) / DAY);
    return diff > 0 ? diff : null;
  };
  const bucketOf = (age: number) => (age <= 0 ? "current" : age <= 30 ? "d30" : age <= 60 ? "d60" : "d61");

  const [bills, expenses, techJobs] = await Promise.all([
    prisma.supplierBill.findMany({
      where: { orgId, ...branch, status: { in: ["POSTED", "PART_PAID"] } },
      orderBy: { dueAt: "asc" },
      take: BULK_MAX_ROWS,
      select: { id: true, totalAmount: true, paidAmount: true, currency: true, dueAt: true },
    }),
    prisma.expense.findMany({
      where: { ...expenseWhere, orgId, ...branch, paidAt: null, voidedAt: null },
      orderBy: { createdAt: "asc" },
      take: BULK_MAX_ROWS,
      select: { id: true, amount: true, paidAmount: true, dueAt: true, createdAt: true },
    }),
    prisma.job.findMany({
      where: { orgId, ...branch, repairPath: "EXTERNAL", externalPaid: false, status: { in: [...TECH_DONE] } },
      orderBy: { updatedAt: "asc" },
      take: BULK_MAX_ROWS,
      select: { id: true, jobNumber: true, externalTechFee: true, externalTechBill: true, completedAt: true, deliveredAt: true, updatedAt: true },
    }),
  ]);
  const techTotals = await getTechnicianPayoutTotalsByJobIds(techJobs.map((j) => j.id), orgId);

  const due: BulkPayRow[] = [];
  for (const b of bills) {
    // Bills without a due date count as current, like the tab.
    due.push({ kind: "BILL", id: b.id, amount: Math.max(0, b.totalAmount - b.paidAmount), age: overdueOf(b.dueAt) ?? 0 });
  }
  for (const e of expenses) {
    due.push({ kind: "EXPENSE", id: e.id, amount: Math.max(0, e.amount - e.paidAmount), age: overdueOf(e.dueAt) ?? ageOf(e.createdAt) });
  }
  for (const j of techJobs) {
    const paid = techTotals.get(j.id)?.paidAmount ?? 0;
    due.push({
      kind: "TECH", id: j.id,
      amount: Math.max(0, resolveTechCost(j.externalTechFee, j.externalTechBill) - paid),
      age: ageOf(j.deliveredAt ?? j.completedAt ?? j.updatedAt),
    });
  }
  return due.filter((r) => r.amount > 0 && bucketOf(r.age) === bucket).slice(0, BULK_MAX_ROWS);
}

import { resolveTechCost } from "@/lib/billing";
import { loadBillBalances, loadOpenExpenseTotals } from "@/lib/finance/reconciliation";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { prisma } from "@/lib/prisma";

/**
 * What the organisation owes, in base currency (issue #29). The payables
 * page, the finance home and the reports page all read this, so the three
 * agree: supplier bills at total less paid, open expenses at amount less
 * paid, external technician costs at cost less payouts, each converted at the
 * rate stored on its own row.
 */

/**
 * Statuses at which an external technician's cost is due. Closed counts as
 * finished (owner, 2026-12-17, AL2a); if the client declined, staff lower the
 * fee.
 */
export const TECH_COST_DUE_STATUSES = ["READY_FOR_PICKUP", "COMPLETED", "DELIVERED", "CLOSED"] as const;

export type Payables = {
  bills: { total: number; count: number; overdue: number; overdueCount: number; dueWeekCount: number };
  expenses: { total: number; count: number };
  technicians: { total: number; count: number };
  total: number;
};

/**
 * `branchId` limits every figure to one branch (ADR-012); leave it out for the
 * whole business. `withoutSalaries` is for a reader who may not see them
 * (ADR-016), so the total agrees with the rows they are shown.
 */
export async function loadPayables(
  orgId: string,
  baseCurrency: string,
  now: Date = new Date(),
  branchId?: string | null,
  withoutSalaries = false,
): Promise<Payables> {
  const weekOut = new Date(now.getTime() + 7 * 86_400_000);
  const [bills, expenses, technicians] = await Promise.all([
    loadBillBalances({ orgId, baseCurrency, now, weekOut, branchId }),
    loadOpenExpenseTotals({ orgId, baseCurrency, branchId, withoutSalaries }),
    loadTechnicianCostsDue(orgId, branchId),
  ]);
  return { bills, expenses, technicians, total: bills.total + expenses.total + technicians.total };
}

/**
 * What is still due to the outside technician on one job: the cost less what
 * has been paid out. A job marked paid (`externalPaid`) owes nothing: the old
 * jobs marked paid before payouts had records were paid in full (owner
 * 2026-12-08), and this holds on every page, the technician's own included.
 */
export function technicianAmountDue(
  job: { externalPaid: boolean; externalTechFee: number | null; externalTechBill: number | null },
  paidOut: number,
): number {
  if (job.externalPaid) return 0;
  return Math.max(0, resolveTechCost(job.externalTechFee, job.externalTechBill) - paidOut);
}

/** External technician costs not yet paid out. Job costs are kept in base currency. */
export async function loadTechnicianCostsDue(orgId: string, branchId?: string | null): Promise<{ total: number; count: number }> {
  const jobs = await prisma.job.findMany({
    where: { orgId, ...(branchId ? { branchId } : {}), repairPath: "EXTERNAL", externalPaid: false, status: { in: [...TECH_COST_DUE_STATUSES] } },
    select: { id: true, externalTechFee: true, externalTechBill: true },
  });
  const paid = await getTechnicianPayoutTotalsByJobIds(jobs.map((job) => job.id), orgId);
  let total = 0;
  let count = 0;
  for (const job of jobs) {
    const due = technicianAmountDue({ ...job, externalPaid: false }, paid.get(job.id)?.paidAmount ?? 0);
    if (due > 0) {
      total += due;
      count += 1;
    }
  }
  return { total, count };
}

/**
 * Outside work recorded on jobs that are not cancelled and not yet paid out,
 * whatever their stage: a trade business's dashboard margin counts it, so
 * a job in progress does not read as pure profit before its worker is paid.
 */
export async function loadOutsideWorkOwed(orgId: string, branchId?: string | null): Promise<number> {
  const jobs = await prisma.job.findMany({
    where: {
      orgId,
      ...(branchId ? { branchId } : {}),
      externalPaid: false,
      status: { not: "CLOSED" },
      OR: [{ externalTechFee: { not: null } }, { externalTechBill: { not: null } }],
    },
    select: { id: true, externalTechFee: true, externalTechBill: true },
  });
  if (!jobs.length) return 0;
  const paid = await getTechnicianPayoutTotalsByJobIds(jobs.map((job) => job.id), orgId);
  return jobs.reduce((sum, job) => sum + technicianAmountDue({ ...job, externalPaid: false }, paid.get(job.id)?.paidAmount ?? 0), 0);
}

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

/** Statuses at which an external technician's cost is due. */
export const TECH_COST_DUE_STATUSES = ["READY_FOR_PICKUP", "COMPLETED", "DELIVERED"] as const;

export type Payables = {
  bills: { total: number; count: number; overdue: number; overdueCount: number; dueWeekCount: number };
  expenses: { total: number; count: number };
  technicians: { total: number; count: number };
  total: number;
};

export async function loadPayables(orgId: string, baseCurrency: string, now: Date = new Date()): Promise<Payables> {
  const weekOut = new Date(now.getTime() + 7 * 86_400_000);
  const [bills, expenses, technicians] = await Promise.all([
    loadBillBalances({ orgId, baseCurrency, now, weekOut }),
    loadOpenExpenseTotals({ orgId, baseCurrency }),
    loadTechnicianCostsDue(orgId),
  ]);
  return { bills, expenses, technicians, total: bills.total + expenses.total + technicians.total };
}

/** External technician costs not yet paid out. Job costs are kept in base currency. */
async function loadTechnicianCostsDue(orgId: string): Promise<{ total: number; count: number }> {
  const jobs = await prisma.job.findMany({
    where: { orgId, repairPath: "EXTERNAL", externalPaid: false, status: { in: [...TECH_COST_DUE_STATUSES] } },
    select: { id: true, externalTechFee: true, externalTechBill: true },
  });
  const paid = await getTechnicianPayoutTotalsByJobIds(jobs.map((job) => job.id), orgId);
  let total = 0;
  let count = 0;
  for (const job of jobs) {
    const due = Math.max(0, resolveTechCost(job.externalTechFee, job.externalTechBill) - (paid.get(job.id)?.paidAmount ?? 0));
    if (due > 0) {
      total += due;
      count += 1;
    }
  }
  return { total, count };
}

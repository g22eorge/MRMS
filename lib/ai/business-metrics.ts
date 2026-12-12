// orgDb is loosely typed; keep this module aligned with AI surfaces until scoper types land.
import { COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { getClientBill } from "@/lib/billing";
import { getAppCurrency, roundMoney } from "@/lib/currency";
import { supplierPaymentGoodsBase } from "@/lib/commercial/supplier-payments";
import { dayRange, daysBetween, monthRangeFromDate, previousDayRange, previousMonthRange } from "@/lib/date-ranges";
import { loadPayables } from "@/lib/finance/payables";
import { isJobOverdue } from "@/lib/jobs/overdue";
import { loadOverdueInvoiceTotals, loadReceivablesTotal, type DateRange } from "@/lib/finance/reconciliation";
import { loadMoneyReceived } from "@/lib/finance/staff-revenue";
import { loadExpensesPaid, loadTechnicianCost } from "@/lib/finance/period-figures";

/**
 * Money received less refunds (owner 2026-12-08: the one revenue rule), in
 * the channel shape the assistant has always read. Invoices that are not for
 * a repair are reported under corporate.
 */
async function receivedByChannel(params: { orgId: string; baseCurrency: string; range: DateRange; branchId?: string | null }) {
  const m = await loadMoneyReceived(params);
  return { repairs: m.repairs, products: m.pos, corporate: m.otherInvoices, merchandise: 0, service: 0, unallocated: 0, total: m.total };
}
import { loadMoneyReceivedByStaff } from "@/lib/finance/staff-revenue";
import { revenueTargetsForPeriod, targetPeriodKeys } from "@/lib/targets/target-math";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { eatDateKey } from "@/lib/date-eat";

const SUPPLIER_CASH_OUT = {
  amount: true, currency: true, exchangeRateToBase: true, feeAmount: true, baseAmountSent: true,
  bill: { select: { exchangeRateToBase: true } },
} as const;
type SupplierCashOutRow = {
  amount: number; currency: string; exchangeRateToBase: number | null; feeAmount: number | null; baseAmountSent: number | null;
  bill: { exchangeRateToBase: number | null } | null;
};

export const OPEN_JOB_STATUSES = [
  "RECEIVED",
  "DIAGNOSING",
  "REFERRED",
  "PENDING_EXTERNAL_ASSIGNMENT",
  "ASSIGNED_ONE_TIME_EXTERNAL",
  "IN_EXTERNAL_REPAIR",
  "WAITING_FOR_PARTS",
  "RETURNED_FROM_EXTERNAL",
  "AWAITING_APPROVAL",
  "IN_REPAIR",
  "READY_FOR_PICKUP",
] as const;

export function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

export function pctChange(current: number, previous: number) {
  if (previous === 0) return current > 0 ? 100 : 0;
  return ((current - previous) / previous) * 100;
}

export function changePhrase(current: number, previous: number) {
  const change = pctChange(current, previous);
  if (change === 0) return "flat versus last month";
  return `${change > 0 ? "up" : "down"} ${Math.abs(change).toFixed(1)}% versus last month`;
}

export type BusinessDataPack = Awaited<ReturnType<typeof buildBusinessDataPack>>;

/**
 * Tenant-scoped KPI pack shared by AI Insights, the business copilot, and cross-surface labels.
 *
 * Revenue semantics (explicit — do not merge):
 * - `finance.cashReceived*` — payments received in period (matches Dashboard + Reports collections)
 * - `finance.completedRepairValue*` — client bill on jobs completed in period (operations metric)
 *
 * `branch` is the branch condition for the person asking (ADR-012): `{ branchId }`
 * for someone limited to a branch, `{}` otherwise. Shared records (stock
 * items) stay the whole business's.
 */
export async function buildBusinessDataPack(orgId: string, asOf: Date = new Date(), branch: { branchId?: string } = {}) {
  const db = orgDb(orgId);
  const branchSql = (alias: string) =>
    branch.branchId ? Prisma.sql`AND ${Prisma.raw(`${alias}"branchId"`)} = ${branch.branchId}` : Prisma.empty;
  const current = monthRangeFromDate(asOf);
  const previous = previousMonthRange(asOf);
  // Last month up to this moment of the month, to compare like with like. A
  // short month ends before the 31st, so it never runs past its own end.
  const previousToDate = {
    start: previous.start,
    end: new Date(Math.min(previous.start.getTime() + (asOf.getTime() - current.start.getTime()), previous.end.getTime())),
  };
  // "How much have I collected today?" is the shortest question an owner asks
  // and the system could not answer it: every figure was a calendar month, so
  // the smallest window was "this month so far".
  const today = dayRange(asOf);
  const yesterday = previousDayRange(asOf);
  const monthKey = `${asOf.getFullYear()}-${String(asOf.getMonth() + 1).padStart(2, "0")}`;
  const currency = getAppCurrency();

  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { baseCurrency: true },
  });
  const baseCurrency = org?.baseCurrency ?? currency;

  const [
    jobsThisMonth,
    jobsPrevMonth,
    completedThisMonth,
    completedPrevMonth,
    openJobs,
    jobsByStatus,
    cashCurrent,
    cashPrevious,
    cashPreviousToDate,
    cashToday,
    cashYesterday,
    [invoiceReceivableRows, overdueInvoices],
    expensesThisMonth,
    expensesPrevMonth,
    expensesToday,
    technicianCostPaid,
    supplierPaidThisMonth,
    supplierPaidToday,
    parts,
    openPurchaseOrders,
    [billPayableRows, overdueSupplierBillsCount],
    leadsByStatus,
    salesTargets,
  ] = await Promise.all([
    db.job.count({ where: { ...branch, receivedAt: { gte: current.start, lte: current.end } } }),
    db.job.count({ where: { ...branch, receivedAt: { gte: previous.start, lte: previous.end } } }),
    db.job.findMany({
      where: { ...branch, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: current.start, lte: current.end } },
      select: { clientBill: true, externalTechBill: true, externalTechFee: true, completedAt: true, receivedAt: true, repairPath: true },
    }),
    db.job.findMany({
      where: { ...branch, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: previous.start, lte: previous.end } },
      select: { clientBill: true, externalTechBill: true, externalTechFee: true },
    }),
    db.job.findMany({
      where: { ...branch, status: { in: [...OPEN_JOB_STATUSES] } },
      select: { jobNumber: true, status: true, receivedAt: true, updatedAt: true, repairPath: true, timelineMinMinutes: true, timelineMaxMinutes: true },
      orderBy: { receivedAt: "asc" },
    }),
    db.job.groupBy({ by: ["status"], where: { ...branch }, _count: { status: true } }),
    receivedByChannel({ orgId, baseCurrency, range: current, branchId: branch.branchId }),
    receivedByChannel({ orgId, baseCurrency, range: previous, branchId: branch.branchId }),
    receivedByChannel({ orgId, baseCurrency, range: previousToDate, branchId: branch.branchId }),
    receivedByChannel({ orgId, baseCurrency, range: today, branchId: branch.branchId }),
    receivedByChannel({ orgId, baseCurrency, range: yesterday, branchId: branch.branchId }),
    // Owed to you and overdue invoices, by the one rule (lib/finance/reconciliation.ts),
    // converted to home currency.
    Promise.all([
      loadReceivablesTotal(orgId, baseCurrency, branch.branchId).then((r) => [{ balance: r.total }]),
      loadOverdueInvoiceTotals({ orgId, baseCurrency, now: asOf, branchId: branch.branchId }),
    ]),
    // Grouped by currency and rate so an expense in another currency is
    // converted, not added at face value.
    // Expenses as they were paid, part payments included: profit's rule (finding 97).
    loadExpensesPaid(orgId, baseCurrency, current, branch.branchId),
    loadExpensesPaid(orgId, baseCurrency, previous, branch.branchId),
    loadExpensesPaid(orgId, baseCurrency, today, branch.branchId),
    // Technician cost when paid, as profit counts it (ADR-009, finding 96).
    loadTechnicianCost(orgId, current, branch.branchId),
    // Cash actually paid to suppliers, each payment in base currency.
    db.supplierPayment.findMany({ where: { ...branch, paidAt: { gte: current.start, lte: current.end } }, select: SUPPLIER_CASH_OUT }),
    db.supplierPayment.findMany({ where: { ...branch, paidAt: { gte: today.start, lte: today.end } }, select: SUPPLIER_CASH_OUT }),
    db.part.findMany({ where: { isActive: true }, select: { sku: true, name: true, qtyOnHand: true, reorderLevel: true, unitCost: true } }),
    db.purchaseOrder.count({ where: { ...branch, status: { in: ["DRAFT", "ORDERED", "PARTIAL"] } } }),
    // What the business owes, converted, by the Payables page's rule
    // (lib/finance/payables.ts): supplier bills, open expenses and technician
    // costs due; and the overdue supplier bills.
    loadPayables(orgId, baseCurrency, asOf, branch.branchId).then((p) => [[{ balance: p.total }], p.bills.overdueCount] as const),
    db.lead.groupBy({ by: ["status"], where: { ...branch }, _count: { status: true }, _sum: { estimatedValue: true } }),
    // This month's revenue targets, stored either way (lib/targets/target-math.ts).
    db.salesTarget.findMany({
      where: { ...branch, OR: [{ period: { in: targetPeriodKeys(monthKey) } }, { periodLabel: { in: targetPeriodKeys(monthKey) } }] },
      select: { userId: true, departmentId: true, branchId: true, metric: true, period: true, periodLabel: true, targetRevenue: true, targetValue: true },
    }),
  ]);
  // Measured the way every target is: money received less refunds.
  const [revenueReceived, wonThisMonth] = await Promise.all([
    loadMoneyReceivedByStaff({ orgId, baseCurrency, range: current, branchId: branch.branchId }),
    db.lead.count({ where: { ...branch, status: "WON", convertedAt: { gte: current.start, lte: current.end } } }),
  ]);

  const completedRepairValue = sum(completedThisMonth.map((job) => getClientBill(job) ?? 0));
  const completedRepairValuePrev = sum(completedPrevMonth.map((job) => getClientBill(job) ?? 0));
  const externalRepairCost = technicianCostPaid;
  const cashReceived = cashCurrent.total;
  const cashReceivedPrev = cashPrevious.total;
  const expenses = expensesThisMonth;
  const expensesPrev = expensesPrevMonth;
  const expensesPaidToday = expensesToday;
  // Cash actually paid to suppliers: each payment converted to base currency
  // at its own rate (else what left the bank, else its bill's), plus the
  // transfer charge, as the cash flow statement counts it. Summing the raw
  // amounts added foreign payments at face value (finding 100).
  const supplierCashOut = (rows: SupplierCashOutRow[]) =>
    roundMoney(rows.reduce((sum, p) => sum + supplierPaymentGoodsBase(p, p.bill ?? { exchangeRateToBase: null }, baseCurrency) + (p.feeAmount ?? 0), 0), baseCurrency);
  const supplierPaid = supplierCashOut(supplierPaidThisMonth);
  const supplierPaidTodayTotal = supplierCashOut(supplierPaidToday);

  // Stock purchases are money out and were missing from this figure entirely.
  // A month with UGX 5M of parts bought did not move "cash after costs" at all,
  // which is the headline the insights page leads with and warns on — so it
  // read healthy in exactly the months when cash was tightest.
  const cashMarginSignal = cashReceived - externalRepairCost - expenses - supplierPaid;
  const lowStockParts = parts.filter((part) => part.reorderLevel > 0 && part.qtyOnHand <= part.reorderLevel);
  const inventoryValue = sum(parts.map((part) => part.qtyOnHand * (part.unitCost ?? 0)));
  // Overdue by the one rule (lib/jobs/overdue.ts).
  const overdueJobs = openJobs.filter((job) => isJobOverdue(job, asOf));
  const staleJobs = openJobs.filter((job) => daysBetween(job.updatedAt, asOf) >= 3);
  const awaitingApproval = openJobs.filter((job) => job.status === "AWAITING_APPROVAL");
  const waitingForParts = openJobs.filter((job) => job.status === "WAITING_FOR_PARTS");
  const receivables = Number(invoiceReceivableRows[0]?.balance ?? 0);
  const payables = Number(billPayableRows[0]?.balance ?? 0);
  const target = revenueTargetsForPeriod(salesTargets, monthKey).team;
  const targetActual = revenueReceived.total;
  // Open means still being worked: not won, lost or gone stale.
  const openLeadRows = leadsByStatus.filter((lead) => !["WON", "LOST", "STALE"].includes(lead.status));

  return {
    generatedAt: asOf.toISOString(),
    period: monthKey,
    // The business's own: every amount here is already converted to it.
    currency: baseCurrency,
    repairs: {
      jobsThisMonth,
      jobsPrevMonth,
      jobVolumeChangePct: pctChange(jobsThisMonth, jobsPrevMonth),
      completedThisMonth: completedThisMonth.length,
      completedPrevMonth: completedPrevMonth.length,
      openJobs: openJobs.length,
      overdueJobs: overdueJobs.length,
      staleJobs: staleJobs.length,
      awaitingApproval: awaitingApproval.length,
      waitingForParts: waitingForParts.length,
      averageTurnaroundDays: completedThisMonth.length
        ? sum(completedThisMonth.map((job) => daysBetween(job.receivedAt, job.completedAt ?? asOf))) / completedThisMonth.length
        : 0,
      statusDistribution: jobsByStatus.map((item) => ({ status: item.status, count: item._count.status })),
    },
    sales: {
      posCashReceived: cashCurrent.products,
      posCashReceivedPrev: cashPrevious.products,
      invoiceCashReceived: cashCurrent.corporate + cashCurrent.merchandise + cashCurrent.service + cashCurrent.unallocated,
      invoiceCashReceivedPrev: cashPrevious.corporate + cashPrevious.merchandise + cashPrevious.service + cashPrevious.unallocated,
      openLeads: openLeadRows.reduce((count, lead) => count + lead._count.status, 0),
      wonLeads: wonThisMonth,
      pipelineValue: sum(openLeadRows.map((lead) => lead._sum.estimatedValue ?? 0)),
      leadDistribution: leadsByStatus.map((lead) => ({ status: lead.status, count: lead._count.status, estimatedValue: lead._sum.estimatedValue ?? 0 })),
      target,
      targetActual,
      targetProgressPct: target > 0 ? (targetActual / target) * 100 : null,
    },
    // Today, so the shortest question has an answer. Same definitions as the
    // monthly figures, a different window — which is the whole point of making
    // period an argument rather than a hard-coded month.
    today: {
      date: eatDateKey(asOf),
      collected: cashToday.total,
      collectedYesterday: cashYesterday.total,
      collectedByChannel: {
        repairs: cashToday.repairs,
        products: cashToday.products,
        merchandise: cashToday.merchandise,
        service: cashToday.service,
        corporate: cashToday.corporate,
        unallocated: cashToday.unallocated,
      },
      spent: expensesPaidToday + supplierPaidTodayTotal,
      expensesPaid: expensesPaidToday,
      supplierPaid: supplierPaidTodayTotal,
      netCash: cashToday.total - expensesPaidToday - supplierPaidTodayTotal,
    },
    finance: {
      cashReceived,
      cashReceivedPrev,
      cashReceivedPrevToDate: cashPreviousToDate.total,
      cashReceivedChangePct: pctChange(cashReceived, cashPreviousToDate.total),
      cashReceivedByChannel: {
        repairs: cashCurrent.repairs,
        products: cashCurrent.products,
        merchandise: cashCurrent.merchandise,
        service: cashCurrent.service,
        corporate: cashCurrent.corporate,
        unallocated: cashCurrent.unallocated,
      },
      completedRepairValue,
      completedRepairValuePrev,
      completedRepairValueChangePct: pctChange(completedRepairValue, completedRepairValuePrev),
      externalRepairCost,
      expenses,
      expensesPrev,
      expenseChangePct: pctChange(expenses, expensesPrev),
      supplierPaid,
      // Every way cash left the business this month, in one figure. Previously
      // there were three separate numbers and none of them answered "how much
      // have I spent".
      totalCashOut: expenses + supplierPaid + externalRepairCost,
      cashMarginSignal,
      receivables,
      overdueInvoices: overdueInvoices.count,
      overdueInvoicesTotal: overdueInvoices.total,
      payables,
      overdueSupplierBills: overdueSupplierBillsCount,
    },
    inventory: {
      activeParts: parts.length,
      lowStockParts: lowStockParts.length,
      inventoryValue,
      openPurchaseOrders,
      topLowStockParts: lowStockParts.slice(0, 10).map((part) => ({
        sku: part.sku,
        name: part.name,
        qtyOnHand: part.qtyOnHand,
        reorderLevel: part.reorderLevel,
      })),
    },
    riskSignals: {
      revenueDown: cashReceived < cashPreviousToDate.total,
      negativeCashMargin: cashMarginSignal < 0,
      hasOverdueJobs: overdueJobs.length > 0,
      hasLowStock: lowStockParts.length > 0,
      hasOverdueReceivables: overdueInvoices.count > 0,
      hasOverduePayables: overdueSupplierBillsCount > 0,
    },
  };
}

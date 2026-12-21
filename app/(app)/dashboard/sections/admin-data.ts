import { loadOrgTrade, loadStatusWords } from "@/lib/trades/org-trade";
import { loadOutsideWorkOwed } from "@/lib/finance/payables";
import { getClientBill } from "@/lib/billing";
import { getAppCurrency, normalizeCurrency, sumGroupsToBase } from "@/lib/currency";
import { loadPayables, technicianAmountDue, TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { loadReceivablesTotal } from "@/lib/finance/reconciliation";
import { loadMoneyReceivedSeries } from "@/lib/finance/staff-revenue";
import { UI_JOB_STATUSES, ACTIVE_JOB_STATUSES, JobStatus, normalizeJobStatus, COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { prisma } from "@/lib/prisma";
import { loadExpensesPaid } from "@/lib/finance/period-figures";
import { getOrgModules } from "@/lib/module-access";

import { loadTotalRevenueTrend, trendMonthsSinceStartOfYear, type BranchScope } from "./data";

import { DEFAULT_ZONE, zonedStartOfDay, zonedStartOfMonth } from "@/lib/zoned-time";
import { shownDeviceName } from "@/lib/jobs/device-name";
import { readFailed } from "@/lib/read-failed";

type ExpenseSumGroup = { currency: string; exchangeRateToBase: number | null; _sum: { amount: number | null } };

/**
 * Expenses as they were paid, part payments included, by profit's rule
 * (finding 97), in the shape the sums below take (already in base currency).
 */
async function expensesPaidAsGroups(orgId: string | null | undefined, currency: string, range: { start: Date; end: Date }, branchId?: string | null): Promise<ExpenseSumGroup[]> {
  if (!orgId) return [];
  const amount = await loadExpensesPaid(orgId, currency, range, branchId);
  return [{ currency, exchangeRateToBase: null, _sum: { amount } }];
}

/** Compact relative time for the mobile recent-activity feed: now / 5m / 3h / 2d. */
function relTimeAgo(ms: number): string {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

/** Status → dot colour, kept within the app's existing semantic palette. */
const RECENT_DOT: Record<string, string> = {
  READY_FOR_PICKUP: "bg-emerald-500",
  COMPLETED: "bg-emerald-400",
  IN_REPAIR: "bg-sky-400",
  AWAITING_APPROVAL: "bg-[var(--accent)]",
};

/** All ADMIN dashboard queries + derivations, extracted from page.tsx unchanged. */
export async function loadAdminDashboardData(
  orgId: string | null,
  zone: string = DEFAULT_ZONE,
  baseCurrency: string | null = null,
  branch: BranchScope = {},
) {
  // The org's own base currency: every conversion below is into it.
  const currency = normalizeCurrency(baseCurrency, getAppCurrency());
  const statusLabel = await loadStatusWords(orgId);
  const today = new Date();
  // The business's own midnight, not the server's. For a business on the
  // default zone these are the same instant as before.
  const todayStart = zonedStartOfDay(today, zone);
  const yesterdayStart = new Date(todayStart.getTime() - 86_400_000);
  const yesterdayEnd = new Date(todayStart.getTime() - 1);
  const mtdStart = zonedStartOfMonth(today, zone);
  // Fail closed: without an org every groupBy/count below would aggregate
  // across all tenants (and list cross-org jobs). An impossible filter yields
  // zeros instead of someone else's figures.
  const orgFilter = orgId ? { orgId } : { orgId: "__no_org__" };
  // Records that belong to a branch (ADR-012). Bank accounts and stock items
  // are the whole business's and keep orgFilter alone.
  const scoped = { ...orgFilter, ...branch };
  // Compute trend months upfront so we can include trend query in the main batch
  const trendMonths = trendMonthsSinceStartOfYear(today);

  const [
    statusGroup,
    // Stream 1: Repairs MTD
    completedMtdJobs,
    // Financial position
    bankAccounts,
    expensesMtd,
    payablesAgg,
    // Operations
    awaitingApprovalCount,
    receivedToday,
    completedToday,
    receivedMtdCount,
    expensesToday,
    completedUnpaidCount,
    // Sales funnel
    leadFunnel,
    // Stock alerts
    lowStockParts,
    // Tech leaderboard
    techCompletedMtd,
    // Tech pending jobs (all active statuses)
    techPendingJobs,
    // Yesterday comparison
    receivedYesterday,
    completedYesterday,
    expensesYesterdayRaw,
    // Per-tech payout due
    techPayoutByTech,
    // Intake queue
    intakePendingCount,
    // Inventory: out-of-stock
    outOfStockCount,
    // Money received: today, yesterday and earlier this month
    collectionsWide,
    receivables,
    // YTD revenue trend — merged from former serial await
    revenueTrend,
    // Org modules — merged from former serial await
    enabledModules,
    // Org name for mobile header — merged from former inline JSX query
    orgName,
  ] = await Promise.all([
    prisma.job.groupBy({ by: ["status"], where: scoped, _count: { status: true } }),

    prisma.job.count({
      where: { ...scoped, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: mtdStart, lte: today } },
    }),

    prisma.bankAccount.findMany({
      where: { ...orgFilter, isActive: true },
      select: { name: true, currentBalance: true },
      orderBy: { currentBalance: "desc" },
      take: 20,
    }).catch(() => [] as { name: string; currentBalance: number }[]),

    // Expense sums are grouped by currency and rate and converted below, so
    // an expense in another currency is not added at face value.
    expensesPaidAsGroups(orgId, currency, { start: mtdStart, end: today }, branch.branchId).catch(() => [] as ExpenseSumGroup[]),

    // Supplier bills and technician costs due, converted, by the one rule
    // the Payables page uses (lib/finance/payables.ts).
    orgId ? loadPayables(orgId, currency, today, branch.branchId).catch(readFailed("(app)/dashboard/sections/admin-data.ts", null)) : Promise.resolve(null),

    prisma.job.count({ where: { ...scoped, status: "AWAITING_APPROVAL" } }).catch(readFailed("(app)/dashboard/sections/admin-data.ts", 0)),

    prisma.job.count({ where: { ...scoped, receivedAt: { gte: todayStart } } }),
    prisma.job.count({ where: { ...scoped, completedAt: { gte: todayStart } } }),
    prisma.job.count({ where: { ...scoped, receivedAt: { gte: mtdStart, lte: today } } }),

    expensesPaidAsGroups(orgId, currency, { start: todayStart, end: today }, branch.branchId).catch(() => [] as ExpenseSumGroup[]),
    prisma.job.count({ where: { ...scoped, status: { in: [...COMPLETED_JOB_STATUSES] }, clientBill: { gt: 0 }, clientPaid: false } }).catch(readFailed("(app)/dashboard/sections/admin-data.ts", 0)),


    prisma.lead.groupBy({ by: ["status"], where: scoped, _count: { status: true } }).catch(() => [] as { status: string; _count: { status: number } }[]),

    prisma.part.findMany({
      where: { ...orgFilter, isActive: true, reorderLevel: { gt: 0 } },
      select: { id: true, name: true, sku: true, qtyOnHand: true, reorderLevel: true },
      take: 30,
    }).catch(() => [] as { id: string; name: string; sku: string; qtyOnHand: number; reorderLevel: number }[]),

    prisma.job.findMany({
      where: { ...scoped, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: { gte: mtdStart }, assignedToId: { not: null } },
      select: { assignedToId: true, assignedTo: { select: { name: true } }, clientBill: true, receivedAt: true, completedAt: true },
      take: 500,
    }).catch(() => [] as { assignedToId: string | null; assignedTo: { name: string } | null; clientBill: number | null; receivedAt: Date; completedAt: Date | null }[]),

    // Tech pending jobs — groupBy to get counts without loading every job row
    prisma.job.groupBy({
      by: ["assignedToId"],
      where: { ...scoped, status: { in: [...ACTIVE_JOB_STATUSES] }, assignedToId: { not: null } },
      _count: { assignedToId: true },
    }).catch(() => [] as { assignedToId: string | null; _count: { assignedToId: number } }[]),

    prisma.job.count({ where: { ...scoped, receivedAt: { gte: yesterdayStart, lte: yesterdayEnd } } }).catch(readFailed("(app)/dashboard/sections/admin-data.ts", 0)),
    prisma.job.count({ where: { ...scoped, completedAt: { gte: yesterdayStart, lte: yesterdayEnd } } }).catch(readFailed("(app)/dashboard/sections/admin-data.ts", 0)),
    expensesPaidAsGroups(orgId, currency, { start: yesterdayStart, end: yesterdayEnd }, branch.branchId).catch(() => [] as ExpenseSumGroup[]),
    prisma.job.findMany({ where: { ...scoped, repairPath: "EXTERNAL", status: { in: [...TECH_COST_DUE_STATUSES] as JobStatus[] }, externalPaid: false, assignedToId: { not: null } }, select: { id: true, assignedToId: true, externalPaid: true, externalTechFee: true, externalTechBill: true } }).catch(() => [] as { id: string; assignedToId: string | null; externalPaid: boolean; externalTechFee: number | null; externalTechBill: number | null }[]),
    // Intake pending
    prisma.repairRequest.count({ where: { ...(orgFilter.orgId ? { orgId: orgFilter.orgId } : {}), ...branch, requestStatus: { in: ["PENDING_INTAKE", "PENDING_FRONT_DESK"] as never[] } } }).catch(readFailed("(app)/dashboard/sections/admin-data.ts", 0)),
    // Out-of-stock active parts
    prisma.part.count({ where: { ...orgFilter, isActive: true, qtyOnHand: { lte: 0 } } }).catch(readFailed("(app)/dashboard/sections/admin-data.ts", 0)),
    // Money received this month (owner 2026-12-08: one rule for revenue), net
    // of refunds, split into today / yesterday / the rest of the month.
    orgId
      ? loadMoneyReceivedSeries({
          orgId,
          baseCurrency: currency,
          range: { start: yesterdayStart < mtdStart ? yesterdayStart : mtdStart },
          branchId: branch.branchId,
          bucketOf: (at) => (at >= todayStart ? "today" : at >= yesterdayStart && at <= yesterdayEnd ? "yesterday" : "earlier"),
        })
      : Promise.resolve(null),
    orgId
      ? loadReceivablesTotal(orgId, currency, branch.branchId)
      : Promise.resolve({ invoiceBalance: 0, saleBalance: 0, total: 0, invoiceCount: 0, saleCount: 0 }),
    // YTD revenue trend — now parallel
    orgId
      ? loadTotalRevenueTrend(trendMonths, orgId, currency, branch).catch(() => trendMonths.map((m) => ({ key: m.key, revenue: 0, margin: 0 })))
      : Promise.resolve(trendMonths.map((m) => ({ key: m.key, revenue: 0, margin: 0 }))),
    // Org modules — now parallel
    orgId
      ? getOrgModules(orgId).catch(() => new Set(["JOBS", "INVOICING", "POS"]) as Set<string>)
      : Promise.resolve(new Set(["JOBS", "INVOICING", "POS"]) as Set<string>),
    // Org name for mobile header — lifted out of inline JSX
    orgId
      ? prisma.organization.findUnique({ where: { id: orgId }, select: { name: true } }).then(o => o?.name ?? null).catch(readFailed("(app)/dashboard/sections/admin-data.ts", null))
      : Promise.resolve(null as string | null),
  ]);

  // Unpack money received: this month is today, yesterday (when in this
  // month) and earlier this month.
  const none = { repairs: 0, pos: 0, otherInvoices: 0, total: 0 };
  const bucket = (key: string) => collectionsWide?.get(key) ?? none;
  const collectionsToday = bucket("today");
  const collectionsYesterday = bucket("yesterday");
  const yesterdayInMonth = yesterdayStart >= mtdStart;
  const collectionsMtd = {
    repairs: collectionsToday.repairs + bucket("earlier").repairs + (yesterdayInMonth ? collectionsYesterday.repairs : 0),
    pos: collectionsToday.pos + bucket("earlier").pos + (yesterdayInMonth ? collectionsYesterday.pos : 0),
    otherInvoices: collectionsToday.otherInvoices + bucket("earlier").otherInvoices + (yesterdayInMonth ? collectionsYesterday.otherInvoices : 0),
    total: collectionsToday.total + bucket("earlier").total + (yesterdayInMonth ? collectionsYesterday.total : 0),
  };

  // Revenue stream totals
  const repairsMtd   = collectionsMtd.repairs;
  const productsMtd  = collectionsMtd.pos;
  const corporateMtd = collectionsMtd.otherInvoices;
  const totalMtd     = collectionsMtd.total;
  const conversionRate = receivedMtdCount > 0 ? Math.round(completedMtdJobs / receivedMtdCount * 100) : 0;

  // Financial position
  const totalBankBalance  = bankAccounts.reduce((s, a) => s + a.currentBalance, 0);
  const outstandingValue  = receivables.total;
  const outstandingCount  = receivables.invoiceCount + receivables.saleCount;
  const expensesValue     = sumGroupsToBase(expensesMtd, currency);
  // Shown as "Repairs" beside "Products", so repairs only.
  const cashTodayValue    = collectionsToday.repairs;
  const salesTodayValue   = collectionsToday.pos;
  const revenueTodayValue = collectionsToday.total;
  const expensesTodayValue = sumGroupsToBase(expensesToday, currency);
  const payablesValue     = payablesAgg?.bills.total ?? 0;
  const technicianPayoutsDue = payablesAgg?.technicians.total ?? 0;

  // Yesterday comparison values
  const cashYesterdayValue = collectionsYesterday.total;
  const expensesYesterdayValue = sumGroupsToBase(expensesYesterdayRaw, currency);

  // Per-tech payout due map
  const techPayoutByTechTotals = await getTechnicianPayoutTotalsByJobIds(techPayoutByTech.map((job) => job.id), orgId ?? undefined);
  const techPayoutDueMap = new Map<string, number>();
  for (const j of techPayoutByTech) {
    if (!j.assignedToId) continue;
    const paid = techPayoutByTechTotals.get(j.id)?.paidAmount ?? 0;
    techPayoutDueMap.set(j.assignedToId, (techPayoutDueMap.get(j.assignedToId) ?? 0) + technicianAmountDue(j, paid));
  }

  // Low stock
  const lowStockItems = lowStockParts.filter((p) => p.qtyOnHand <= p.reorderLevel);

  // Tech leaderboard — techPendingJobs is now a groupBy result (one row per tech)
  const techPendingMap = new Map<string, number>();
  for (const row of techPendingJobs) {
    if (!row.assignedToId) continue;
    techPendingMap.set(row.assignedToId, row._count.assignedToId);
  }
  const techMap = new Map<string, { name: string; count: number; pending: number; revenue: number; totalDays: number; payoutDue: number }>();
  for (const j of techCompletedMtd) {
    if (!j.assignedToId || !j.assignedTo) continue;
    const e = techMap.get(j.assignedToId) ?? { name: j.assignedTo.name, count: 0, pending: techPendingMap.get(j.assignedToId) ?? 0, revenue: 0, totalDays: 0, payoutDue: techPayoutDueMap.get(j.assignedToId) ?? 0 };
    e.count += 1;
    e.revenue += getClientBill(j) ?? 0;
    if (j.completedAt) e.totalDays += Math.round((new Date(j.completedAt).getTime() - new Date(j.receivedAt).getTime()) / 86_400_000);
    techMap.set(j.assignedToId, e);
  }
  const techLeaderboard = [...techMap.values()].sort((a, b) => b.count - a.count).slice(0, 5);

  // Status pipeline
  const statusCount = new Map<string, number>();
  for (const item of statusGroup) {
    const key = normalizeJobStatus(item.status as JobStatus);
    statusCount.set(key, (statusCount.get(key) ?? 0) + item._count.status);
  }
  // Mobile-specific derived counts
  const inRepairCount      = statusCount.get("IN_REPAIR") ?? 0;
  // Every status that counts as still-open work, summed from the same status
  // map the pipeline chart uses. The tile used to add three of the seven, so it
  // reported less work than the shop actually had.
  const activeJobsCount = ACTIVE_JOB_STATUSES.reduce(
    (sum, status) => sum + (statusCount.get(status) ?? 0),
    0,
  );
  const readyForPickupCount = statusCount.get("READY_FOR_PICKUP") ?? 0;
  // A business with a trade shows only the groups its stages use, each named
  // by its one stage where it has one (lib/trades); repair shows every status.
  const tradeStages = orgId ? (await loadOrgTrade(orgId).catch(() => null))?.stages ?? null : null;
  const statusData = UI_JOB_STATUSES
    .filter((status) => !tradeStages || status === "CLOSED" || tradeStages.some((s) => s.phase === status))
    .map((status) => {
      const onPhase = tradeStages?.filter((s) => s.phase === status) ?? [];
      return { key: status, name: onPhase.length === 1 ? onPhase[0].label : statusLabel[status], value: statusCount.get(status) ?? 0 };
    });
  const staged = Boolean(tradeStages);
  // A trade business's margin counts outside work still to be paid out.
  const outsideWorkOwed = staged && orgId ? await loadOutsideWorkOwed(orgId, branch.branchId).catch(() => 0) : 0;

  // Sales funnel counts
  const leadCountMap = new Map<string, number>();
  for (const row of leadFunnel) leadCountMap.set(row.status, row._count.status);

  // Recent activity — last 4 jobs by update, org-scoped. Minimal fields only
  // (no client PII / pricing) so the feed is safe on any dashboard.
  const recentJobsRaw = await prisma.job
    .findMany({
      where: scoped,
      orderBy: { updatedAt: "desc" },
      take: 4,
      select: { id: true, brand: true, model: true, status: true, updatedAt: true },
    })
    .catch(() => [] as { id: string; brand: string; model: string; status: JobStatus; updatedAt: Date }[]);
  const recentJobs = recentJobsRaw.map((j) => {
    const key = normalizeJobStatus(j.status);
    return {
      id: j.id,
      device: shownDeviceName(j.brand, j.model),
      statusLabel: statusLabel[key],
      dot: RECENT_DOT[key] ?? "bg-[var(--ink-muted)]/40",
      ago: relTimeAgo(today.getTime() - new Date(j.updatedAt).getTime()),
    };
  });

  return {
    staged,
    currency,
    today,
    orgName,
    enabledModules,
    recentJobs,
    // Today / yesterday
    receivedToday,
    completedToday,
    receivedYesterday,
    completedYesterday,
    intakePendingCount,
    cashTodayValue,
    cashYesterdayValue,
    salesTodayValue,
    revenueTodayValue,
    expensesTodayValue,
    expensesYesterdayValue,
    // Needs action
    awaitingApprovalCount,
    completedUnpaidCount,
    // Pipeline
    statusCount,
    statusData,
    inRepairCount,
    activeJobsCount,
    readyForPickupCount,
    conversionRate,
    receivedMtdCount,
    completedMtdCount: completedMtdJobs,
    // Revenue channels
    repairsMtd,
    productsMtd,
    corporateMtd,
    totalMtd,
    revenueTrend,
    // Financial position
    bankAccounts,
    totalBankBalance,
    outstandingValue,
    outstandingCount,
    expensesValue,
    payablesValue,
    technicianPayoutsDue,
    outsideWorkOwed,
    // Sales funnel
    leadFunnel,
    leadCountMap,
    // Inventory
    lowStockParts,
    lowStockItems,
    outOfStockCount,
    // Technicians
    techLeaderboard,
  };
}

export type AdminDashboardData = Awaited<ReturnType<typeof loadAdminDashboardData>>;

export const dynamic = "force-dynamic";

import Link from "next/link";
import type { ReactNode } from "react";
import { SEVERITY, ToneNote, rateTone, type Severity } from "@/components/insights/severity";
import { INCOMING_PAYMENT, OUTGOING_PAYMENT } from "@/lib/finance/payment-kinds";
import { redirect } from "next/navigation";

import { MonthSelectForm } from "@/components/shared/MonthSelectForm";
import { DataTable } from "@/components/ui/DataTable";
import { PageHeader } from "@/components/ui/PageHeader";
import { TechnicianBarChart } from "@/components/reports/ReportsCharts";
import { MobileActivityFeed } from "@/components/reports/MobileActivityFeed";
import { getClientBill, getExternalTechBill, resolveTechCost } from "@/lib/billing";
import { formatMoneyCompact, toBaseAmount } from "@/lib/currency";
import { formatEATMonthLabel } from "@/lib/date-eat";
import { monthLabel, monthRange, yearRange } from "@/lib/date-ranges";
import { loadBilledTotals, loadCashCollectionsByChannel, loadReceivablesTotal } from "@/lib/finance/reconciliation";
import { ACTIVE_JOB_STATUSES, UI_JOB_STATUSES, JobStatus, normalizeJobStatus } from "@/lib/job-status";
import { filterSupportedJobStatuses } from "@/lib/job-status-server";
import { isPostgresEngine } from "@/lib/db/search";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { canAccessFinanceHub } from "@/lib/finance/routes";
import { requireModule, OrgModule } from "@/lib/module-access";

type SearchParams = { month?: string; year?: string; period?: string; tab?: string };

function parseMonth(monthParam?: string) {
  if (!monthParam) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }
  const [y, m] = monthParam.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1 };
  }
  return { year: y, month: m };
}

function monthOptions(count: number) {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    const value = monthLabel(date.getFullYear(), date.getMonth() + 1);
    const label = formatEATMonthLabel(date.getFullYear(), date.getMonth() + 1);
    return { value, label };
  });
}

function yearOptions(startYear: number, endYear: number) {
  const safeStart = Math.min(startYear, endYear);
  const safeEnd = Math.max(startYear, endYear);
  const out: Array<{ value: string; label: string }> = [];
  for (let year = safeEnd; year >= safeStart; year--) {
    out.push({ value: String(year), label: `${year} Annual Package` });
  }
  return out;
}

/**
 * Which jobs count as "open" pipeline / aging. Uses the canonical active list
 * so external-repair and waiting-parts jobs are not silently dropped (the old
 * six-status copy disagreed with the dashboard's own "open work" figure).
 *
 * Shared with the scorecard's link so the destination shows the same jobs the
 * figure counted. When the two drift the tile becomes a lie that is very hard
 * to notice, because both halves look right on their own.
 */
const OPEN_JOB_STATUSES = ACTIVE_JOB_STATUSES;

/**
 * One cell of the executive scorecard.
 *
 * These were six copies of the same markup, which is why the label styling had
 * drifted and why not one of them was clickable. The scorecard is the first
 * thing anyone reads and was a dead end — you could learn that eleven jobs were
 * aging and then had to go and find them yourself.
 */
function ScoreTile({
  title, href, tone = "neutral", children,
}: { title: string; href?: string; tone?: Severity; children: ReactNode }) {
  const Wrapper = (href ? Link : "div") as React.ElementType;
  /* Only the tiles that want something get a stripe. Six stripes is wallpaper;
     one or two is a place for the eye to land. */
  const marked = tone === "critical" || tone === "serious";
  return (
    <Wrapper
      {...(href ? { href } : {})}
      className={`relative flex flex-col gap-1 px-4 py-3 ${href ? "group transition-colors hover:bg-[var(--panel-strong)]" : ""}`}
    >
      {marked ? <span aria-hidden className={`absolute inset-x-0 top-0 h-[2px] ${SEVERITY[tone].stripe}`} /> : null}
      <p className="flex items-center gap-1 text-[0.6875rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">
        {title}
        {href ? <span aria-hidden className="opacity-0 transition-opacity group-hover:opacity-100">&rarr;</span> : null}
      </p>
      {children}
    </Wrapper>
  );
}

/**
 * The figure itself, always in ink — the state is said beside it, not in it.
 *
 * nowrap because "UGX 4.8M" was breaking after the currency whenever a
 * sparkline shared the row, which reads as two figures rather than one.
 */
function TileValue({ children }: { children: ReactNode }) {
  return <p className="whitespace-nowrap text-xl font-black tabular-nums text-[var(--ink)]">{children}</p>;
}

/**
 * Cost of goods sold for product sales PAID in [start, end] — POS sale items
 * plus product invoice lines. Matches the report's cash basis (revenue is
 * counted when paid). Cost per base unit is the line's `costAtSale` snapshot,
 * falling back to the product's live `unitCost` for lines created before the
 * snapshot existed. Sale-unit quantities are converted to base units with the
 * line's `saleUomFactor` (falling back to the product's).
 *
 * This lives in the document-computed report layer only; it never posts to the
 * ledger, where inventory cost is already recognised via supplier payments.
 */
async function loadCogsForRange(orgId: string, start: Date, end?: Date): Promise<number> {
  const paidWindow = { gte: start, ...(end ? { lte: end } : {}) };
  const [saleItems, invoiceLines] = await Promise.all([
    prisma.saleItem
      .findMany({
        // Returned sales still count. syncSalePaymentState flips a sale to
        // RETURNED / PARTIALLY_RETURNED once a credit note lands, which used to
        // drop it out of this PAID-only filter — so its cost vanished while the
        // revenue (summed from Payment rows) stayed, and the month's margin ran
        // to 100%. The goods that actually came back are netted off below.
        where: {
          partId: { not: null },
          sale: { orgId, status: { in: ["PAID", "PARTIALLY_RETURNED", "RETURNED"] }, paidAt: paidWindow },
        },
        select: { quantity: true, saleUomFactor: true, costAtSale: true, part: { select: { unitCost: true, saleUomFactor: true } } },
      })
      .catch(() => [] as Array<{ quantity: number; saleUomFactor: number | null; costAtSale: number | null; part: { unitCost: number | null; saleUomFactor: number | null } | null }>),
    prisma.invoiceLine
      .findMany({
        where: { orgId, sourceType: "Part", sourceId: { not: null }, invoice: { status: "PAID", paidAt: paidWindow } },
        select: { quantity: true, saleUomFactor: true, costAtSale: true, sourceId: true },
      })
      .catch(() => [] as Array<{ quantity: number; saleUomFactor: number | null; costAtSale: number | null; sourceId: string | null }>),
  ]);

  let cogs = 0;
  for (const it of saleItems) {
    const factor = it.saleUomFactor ?? it.part?.saleUomFactor ?? 1;
    const cost = it.costAtSale ?? it.part?.unitCost ?? 0;
    cogs += it.quantity * factor * cost;
  }

  // Invoice lines link to a Part by sourceId (no relation), so fetch live cost
  // only for the older lines that lack a costAtSale snapshot.
  const missingCostPartIds = [...new Set(invoiceLines.filter((l) => l.costAtSale == null && l.sourceId).map((l) => l.sourceId as string))];
  const liveCostById = new Map<string, { unitCost: number | null; saleUomFactor: number | null }>();
  if (missingCostPartIds.length) {
    const parts = await prisma.part
      .findMany({ where: { id: { in: missingCostPartIds }, orgId }, select: { id: true, unitCost: true, saleUomFactor: true } })
      .catch(() => [] as Array<{ id: string; unitCost: number | null; saleUomFactor: number | null }>);
    for (const p of parts) liveCostById.set(p.id, { unitCost: p.unitCost, saleUomFactor: p.saleUomFactor });
  }
  for (const l of invoiceLines) {
    const live = l.sourceId ? liveCostById.get(l.sourceId) : undefined;
    const factor = l.saleUomFactor ?? live?.saleUomFactor ?? 1;
    const cost = l.costAtSale ?? live?.unitCost ?? 0;
    cogs += l.quantity * factor * cost;
  }

  // Returned goods went back into stock, so their cost is no longer a cost of
  // goods SOLD. Net them off rather than leaving the full sale's cost standing.
  const returnedItems = await prisma.creditNoteItem
    .findMany({
      where: { partId: { not: null }, creditNote: { orgId, issuedAt: paidWindow } },
      select: { quantity: true, saleUomFactor: true, part: { select: { unitCost: true, saleUomFactor: true } } },
    })
    .catch(() => [] as Array<{ quantity: number; saleUomFactor: number | null; part: { unitCost: number | null; saleUomFactor: number | null } | null }>);
  for (const r of returnedItems) {
    const factor = r.saleUomFactor ?? r.part?.saleUomFactor ?? 1;
    cogs -= r.quantity * factor * (r.part?.unitCost ?? 0);
  }

  return Math.max(0, cogs);
}

const statusLabel: Record<ReturnType<typeof normalizeJobStatus>, string> = {
  RECEIVED: "Received",
  DIAGNOSING: "Diagnosing",
  REFERRED: "Referred",
  AWAITING_APPROVAL: "Awaiting Approval",
  IN_REPAIR: "In Repair",
  READY_FOR_PICKUP: "Ready for Pickup",
  COMPLETED: "Completed",
  CLOSED: "Closed",
};

const deviceLabel: Record<string, string> = {
  PHONE_ANDROID: "Android Phone",
  PHONE_IPHONE: "iPhone",
  TABLET: "Tablet",
  WINDOWS_PC: "Windows PC",
  MAC: "Mac",
  OTHER: "Other",
};

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireModule(OrgModule.REPORTS);
  const filters = await searchParams;
  const { user, orgId, org } = await requireOrgSession();
  if (!can.viewAccountsSummary(user)) redirect("/dashboard");

  const period: "month" | "year" = filters.period === "year" ? "year" : "month";
  const tab = ["business", "operations", "commercial", "team"].includes(filters.tab ?? "")
    ? (filters.tab as "business" | "operations" | "commercial" | "team")
    : "business";
  const selectedMonth = parseMonth(filters.month);
  const selectedYear = Number(filters.year) || new Date().getFullYear();
  const selectedRange =
    period === "year"
      ? yearRange(selectedYear)
      : monthRange(selectedMonth.year, selectedMonth.month);
  const prevRange =
    period === "year"
      ? yearRange(selectedYear - 1)
      : monthRange(
          new Date(selectedMonth.year, selectedMonth.month - 2, 1).getFullYear(),
          new Date(selectedMonth.year, selectedMonth.month - 2, 1).getMonth() + 1,
        );
  const currency = org.baseCurrency;
  const selectedMonthString =
    period === "year" ? String(selectedYear) : monthLabel(selectedMonth.year, selectedMonth.month);
  // "November 2026" for people; selectedMonthString stays "2026-11" for URLs.
  const periodLabel = period === "year"
    ? String(selectedYear)
    : new Date(selectedMonth.year, selectedMonth.month - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const trendNow = new Date();

  // Rolling window for the all-jobs analyses (avg turnaround, common faults) so
  // they don't scan every completed job the org has ever had — the query grew
  // unbounded forever. Recent metrics are also more actionable than all-time.
  const rollingStart = new Date(trendNow.getFullYear() - 1, trendNow.getMonth(), trendNow.getDate());

  const [
    statusGroup,
    avgTurnaroundHours,
    faultSample,
    completedSelected,
    completedPrev,
    openJobs,
    externalCount,
    inHouseCount,
    paidExternalJobs,
    earliestJob,
    latestJob,
    periodJobs,
    approvalDelayJobs,
    salesByPeriod,
    salesTargetsForPeriod,
    leadFunnel,
    lowStockParts,
    supplierBillsAgg,
    expensesMtd,
  ] = await Promise.all([
    prisma.job.groupBy({ by: ["status"], where: { orgId }, _count: { status: true } }),
    // Turnaround average is a DB-side AVG over the rolling window (exact at
    // any volume — the old take:5000 silently dropped jobs past the cap).
    // Fault keywords come from a small recent text sample below.
    (async () => {
      if (isPostgresEngine()) {
        const rows = await prisma.$queryRaw<Array<{ avgH: number | null }>>`
          SELECT AVG(EXTRACT(EPOCH FROM ("completedAt" - "receivedAt")) / 3600) AS "avgH"
          FROM "Job" WHERE "orgId" = ${orgId} AND "status" = 'COMPLETED' AND "completedAt" >= ${rollingStart}`;
        return Number(rows[0]?.avgH ?? 0) || 0;
      }
      const rows = await prisma.$queryRaw<Array<{ avgH: number | null }>>`
        SELECT AVG((julianday("completedAt") - julianday("receivedAt")) * 24) AS "avgH"
        FROM "Job" WHERE "orgId" = ${orgId} AND "status" = 'COMPLETED' AND "completedAt" >= ${rollingStart}`;
      return Number(rows[0]?.avgH ?? 0) || 0;
    })(),
    prisma.job.findMany({
      where: { orgId, status: "COMPLETED", completedAt: { gte: rollingStart } },
      select: { diagnosisNotes: true, externalDiagnosis: true },
      orderBy: { completedAt: "desc" },
      take: 300,
    }),
    prisma.job.findMany({
      where: { orgId, status: "COMPLETED", completedAt: { gte: selectedRange.start, lte: selectedRange.end } },
      // One scan serves revenue, margin AND staff-revenue below (same filter
      // as the old staffJobRevenue query, which this replaces).
      select: { clientBill: true, externalTechBill: true, createdById: true, createdBy: { select: { id: true, name: true } } },
    }),
    prisma.job.findMany({
      where: { orgId, status: "COMPLETED", completedAt: { gte: prevRange.start, lte: prevRange.end } },
      select: { clientBill: true },
    }),
    prisma.job.findMany({
      where: {
        orgId,
        status: { in: filterSupportedJobStatuses([...OPEN_JOB_STATUSES]) as JobStatus[] },
      },
      select: { id: true, jobNumber: true, status: true, receivedAt: true, updatedAt: true },
    }),
    prisma.job.count({
      where: {
        orgId,
        repairPath: "EXTERNAL",
        status: "COMPLETED",
        completedAt: { gte: selectedRange.start, lte: selectedRange.end },
      },
    }),
    prisma.job.count({
      where: {
        orgId,
        repairPath: "IN_HOUSE",
        status: "COMPLETED",
        completedAt: { gte: selectedRange.start, lte: selectedRange.end },
      },
    }),
    prisma.job.findMany({
      where: { orgId, externalPaid: true, externalPaidAt: { gte: selectedRange.start, lte: selectedRange.end } },
      select: { externalTechFee: true, externalTechBill: true },
    }),
    prisma.job.findFirst({ where: { orgId }, orderBy: { receivedAt: "asc" }, select: { receivedAt: true } }),
    prisma.job.findFirst({ where: { orgId }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } }),
    // One scan of the received-in-window set serves tech performance, device
    // insights AND the repeat-client rate below (replaces techPerfJobsRaw,
    // jobsInSelectedPeriod and periodJobClientRows).
    prisma.job.findMany({
      where: {
        orgId,
        receivedAt: { gte: selectedRange.start, lte: selectedRange.end },
      },
      select: {
        deviceType: true,
        status: true,
        clientBill: true,
        completedAt: true,
        receivedAt: true,
        clientId: true,
        assignedTo: { select: { id: true, name: true, role: true } },
      },
    }),
    prisma.job.findMany({
      where: { orgId, status: "AWAITING_APPROVAL" },
      select: {
        id: true,
        jobNumber: true,
        receivedAt: true,
        updatedAt: true,
        brand: true,
        model: true,
        deviceType: true,
      },
      orderBy: { updatedAt: "asc" },
      take: 10,
    }),
    prisma.sale
      .findMany({
        where: { orgId, status: "PAID", paidAt: { gte: selectedRange.start, lte: selectedRange.end } },
        select: { totalAmount: true, createdById: true, createdBy: { select: { id: true, name: true } } },
      })
      .catch(() => [] as Array<{ totalAmount: number; createdById: string | null; createdBy: { id: string; name: string } | null }>),
    prisma.salesTarget.findMany({ where: { orgId, period: selectedMonthString } }).catch(() => [] as Array<{ userId: string | null; targetRevenue: number; period: string }>),
    prisma.lead
      .groupBy({ by: ["status"], where: { orgId }, _count: { status: true } })
      .catch(() => [] as Array<{ status: string; _count: { status: number } }>),
    prisma.part
      .findMany({
        where: { orgId, isActive: true, reorderLevel: { gt: 0 } },
        select: { name: true, sku: true, qtyOnHand: true, reorderLevel: true, unitCost: true },
      })
      .catch(() => [] as Array<{ name: string; sku: string | null; qtyOnHand: number; reorderLevel: number; unitCost: number | null }>),
    prisma.supplierBill
      .aggregate({
        where: { orgId, status: { in: ["POSTED", "PART_PAID"] } },
        _sum: { totalAmount: true, paidAmount: true },
      })
      .catch(() => ({ _sum: { totalAmount: null as number | null, paidAmount: null as number | null } })),
    prisma.expense
      .findMany({
        where: { orgId, paidAt: { gte: selectedRange.start, lte: selectedRange.end } },
        select: { amount: true, currency: true, exchangeRateToBase: true },
      })
      .catch(() => [] as Array<{ amount: number; currency: string | null; exchangeRateToBase: number | null }>),
  ]);

  // Refunds taken from the job Billing tab are REFUND-kind Payment rows, not
  // Refund rows. Both are money out.
  const refundPayments = await prisma.payment
    .findMany({
      where: { orgId, ...OUTGOING_PAYMENT, receivedAt: { gte: selectedRange.start, lte: selectedRange.end } },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    })
    .catch(() => [] as Array<{ amount: number; currency: string | null; exchangeRateToBase: number | null }>);

  const refunds = await prisma.refund
    .findMany({
      where: { orgId, refundedAt: { gte: selectedRange.start, lte: selectedRange.end } },
      select: { amount: true, currency: true, exchangeRateToBase: true },
    })
    .catch(() => [] as Array<{ amount: number; currency: string | null; exchangeRateToBase: number | null }>);

  const [collectionsByChannel, billedByChannel] = await Promise.all([
    loadCashCollectionsByChannel({ orgId, baseCurrency: org.baseCurrency, range: selectedRange }).catch(() => ({ repairs: 0, products: 0, merchandise: 0, service: 0, corporate: 0, unallocated: 0, total: 0 })),
    loadBilledTotals({ orgId, range: selectedRange }).catch(() => ({ repairs: 0, products: 0, corporate: 0, total: 0 })),
  ]);

  const [receivables, newClientsCount, quotationsByStatus] = await Promise.all([
    loadReceivablesTotal(orgId, org.baseCurrency).catch(() => ({ invoiceBalance: 0, saleBalance: 0, total: 0, invoiceCount: 0, saleCount: 0 })),
    prisma.client.count({ where: { orgId, createdAt: { gte: selectedRange.start, lte: selectedRange.end } } }).catch(() => 0),
    prisma.quotation
      .groupBy({ by: ["status"], where: { orgId, createdAt: { gte: selectedRange.start, lte: selectedRange.end } }, _count: { status: true } })
      .catch(() => [] as Array<{ status: string; _count: { status: number } }>),
  ]);

  // YTD range = Jan 1 current year to today
  const ytdStart = new Date(new Date().getFullYear(), 0, 1, 0, 0, 0, 0);
  // Last 6 months for sparkline
  const sparklineStart = new Date(trendNow.getFullYear(), trendNow.getMonth() - 5, 1, 0, 0, 0, 0);

  const [
    ytdCollections,
    ytdExpensesRaw,
    ytdRefundsRaw,
    ytdExternalPaidJobs,
    sparklinePaymentsRaw,
  ] = await Promise.all([
    loadCashCollectionsByChannel({ orgId, baseCurrency: org.baseCurrency, range: { start: ytdStart } })
      .catch(() => ({ repairs: 0, products: 0, merchandise: 0, service: 0, corporate: 0, unallocated: 0, total: 0 })),
    prisma.expense.findMany({ where: { orgId, paidAt: { gte: ytdStart } }, select: { amount: true, currency: true, exchangeRateToBase: true } })
      .catch(() => [] as Array<{ amount: number; currency: string | null; exchangeRateToBase: number | null }>),
    Promise.all([
      prisma.refund.findMany({ where: { orgId, refundedAt: { gte: ytdStart } }, select: { amount: true, currency: true, exchangeRateToBase: true } }),
      prisma.payment.findMany({ where: { orgId, ...OUTGOING_PAYMENT, receivedAt: { gte: ytdStart } }, select: { amount: true, currency: true, exchangeRateToBase: true } }),
    ])
      .then(([rows, refundPaymentRows]) => [...rows, ...refundPaymentRows])
      .catch(() => [] as Array<{ amount: number; currency: string | null; exchangeRateToBase: number | null }>),
    prisma.job.findMany({ where: { orgId, externalPaid: true, externalPaidAt: { gte: ytdStart } }, select: { externalTechFee: true, externalTechBill: true } })
      .catch(() => [] as Array<{ externalTechFee: number | null; externalTechBill: number | null }>),
    prisma.payment.findMany({ where: { orgId, ...INCOMING_PAYMENT, receivedAt: { gte: sparklineStart } }, select: { amount: true, currency: true, exchangeRateToBase: true, receivedAt: true } })
      .catch(() => [] as Array<{ amount: number; currency: string | null; exchangeRateToBase: number | null; receivedAt: Date | null }>),
  ]);

  // Repeat client rate — needs unique client IDs from period first (sequential)
  const uniquePeriodClientIds = [...new Set(periodJobs.map((j) => j.clientId).filter(Boolean))] as string[];
  const returningClientRows = uniquePeriodClientIds.length > 0
    ? await prisma.job.groupBy({
        by: ["clientId"],
        where: { orgId, clientId: { in: uniquePeriodClientIds }, receivedAt: { lt: selectedRange.start } },
        _count: { clientId: true },
      }).catch(() => [] as Array<{ clientId: string | null; _count: { clientId: number } }>)
    : [];

  // ─── COMPUTE ────────────────────────────────────────────────────────────────

  const currentYear = new Date().getFullYear();
  const minYear = earliestJob?.receivedAt?.getFullYear() ?? currentYear;
  const maxYear = Math.max(currentYear, latestJob?.receivedAt?.getFullYear() ?? currentYear);
  const selectableMonths = period === "year" ? yearOptions(minYear, maxYear) : monthOptions(18);

  const revenueFor = (jobs: Array<{ clientBill: number | null }>) =>
    jobs.filter((j) => getClientBill(j) !== null).reduce((s, j) => s + (getClientBill(j) ?? 0), 0);
  const revenueSelected = revenueFor(completedSelected);
  const revenuePrev = revenueFor(completedPrev);
  const revenueDelta = revenueSelected - revenuePrev;

  // Money in is the same figure the channel breakdown shows (incoming kinds
  // only, plus legacy job payments), so the two never disagree.
  const cashIn = collectionsByChannel.total;
  const cashOutRefunds = [...refunds, ...refundPayments].reduce(
    (s, r) =>
      s +
      toBaseAmount({
        amount: r.amount,
        currency: r.currency,
        baseCurrency: org.baseCurrency,
        exchangeRateToBase: r.exchangeRateToBase,
      }),
    0,
  );
  const cashOutExternal = paidExternalJobs.reduce(
    (s, j) => s + resolveTechCost(j.externalTechFee, j.externalTechBill),
    0,
  );
  const cashNet = cashIn - cashOutExternal - cashOutRefunds;

  const statusCount = new Map(
    statusGroup.map((s) => [normalizeJobStatus(s.status as JobStatus), s._count.status]),
  );
  const statusData = UI_JOB_STATUSES.map((status) => ({
    key: status,
    name: statusLabel[status],
    value: statusCount.get(status) ?? 0,
  }));

  const avgTurnaround = avgTurnaroundHours;

  const nowTs = new Date();
  const agingJobs = openJobs
    .map((j) => ({ ...j, ageDays: Math.floor((nowTs.getTime() - j.receivedAt.getTime()) / 86400000) }))
    .filter((j) => j.ageDays >= 3)
    .sort((a, b) => b.ageDays - a.ageDays);
  /**
   * The full count, kept apart from the rows.
   *
   * The scorecard reported `delayedJobs.length` while delayedJobs was already
   * sliced for the table below it, so the headline read "8 aging 3+ days"
   * whether eight jobs were stuck or eighty — and the worse the backlog got the
   * more reassuring the number looked, because it stopped moving.
   */
  const agingCount = agingJobs.length;
  const delayedJobs = agingJobs.slice(0, 8);

  const approvalDelays = approvalDelayJobs.map((j) => ({
    ...j,
    daysPending: Math.floor((nowTs.getTime() - j.updatedAt.getTime()) / 86400000),
  }));

  // Tech perf
  const techPerfMap = new Map<
    string,
    {
      name: string;
      role: string;
      total: number;
      completed: number;
      turnaroundSum: number;
      turnaroundCount: number;
      revenue: number;
    }
  >();
  for (const job of periodJobs) {
    if (!job.assignedTo) continue;
    const e = techPerfMap.get(job.assignedTo.id) ?? {
      name: job.assignedTo.name,
      role: job.assignedTo.role,
      total: 0,
      completed: 0,
      turnaroundSum: 0,
      turnaroundCount: 0,
      revenue: 0,
    };
    e.total += 1;
    if (job.status === "COMPLETED") {
      e.completed += 1;
      if (job.completedAt) {
        e.turnaroundSum += (job.completedAt.getTime() - job.receivedAt.getTime()) / 36e5;
        e.turnaroundCount += 1;
      }
      const bill = getClientBill(job);
      if (typeof bill === "number") e.revenue += bill;
    }
    techPerfMap.set(job.assignedTo.id, e);
  }
  const techPerf = [...techPerfMap.values()]
    .map((t) => ({
      ...t,
      completionRate: t.total > 0 ? (t.completed / t.total) * 100 : 0,
      avgTurnaround: t.turnaroundCount > 0 ? t.turnaroundSum / t.turnaroundCount : 0,
    }))
    .sort((a, b) => b.total - a.total);

  // Revenue channels
  const posSalesTotal = collectionsByChannel.products;
  const invoicesPaidTotal = collectionsByChannel.corporate + collectionsByChannel.merchandise + collectionsByChannel.service + collectionsByChannel.unallocated;
  const totalAllChannels = collectionsByChannel.total;
  const totalBilledAllChannels = billedByChannel.total;
  const expensesTotal = expensesMtd.reduce((s, e) => s + toBaseAmount({ amount: e.amount, currency: e.currency, baseCurrency: org.baseCurrency, exchangeRateToBase: e.exchangeRateToBase }), 0);

  // Inventory cost of goods sold for product sales paid in each window (report
  // layer only — the ledger recognises inventory cost via supplier payments).
  const [cogsTotal, ytdCogsTotal] = await Promise.all([
    loadCogsForRange(orgId, selectedRange.start, selectedRange.end),
    loadCogsForRange(orgId, ytdStart),
  ]);

  // P&L derived
  const grossProfit = totalAllChannels - cashOutExternal - cogsTotal;
  const grossMarginPct = totalAllChannels > 0 ? Math.round((grossProfit / totalAllChannels) * 100) : 0;
  const netProfit = grossProfit - expensesTotal - cashOutRefunds;

  // YTD P&L
  const ytdRevenue = ytdCollections.total;
  const ytdExpensesTotal = ytdExpensesRaw.reduce((s, e) => s + toBaseAmount({ amount: e.amount, currency: e.currency, baseCurrency: org.baseCurrency, exchangeRateToBase: e.exchangeRateToBase }), 0);
  const ytdCashOutExternal = ytdExternalPaidJobs.reduce((s, j) => s + resolveTechCost(j.externalTechFee, j.externalTechBill), 0);
  const ytdCashOutRefunds = ytdRefundsRaw.reduce((s, r) => s + toBaseAmount({ amount: r.amount, currency: r.currency, baseCurrency: org.baseCurrency, exchangeRateToBase: r.exchangeRateToBase }), 0);
  const ytdGrossProfit = ytdRevenue - ytdCashOutExternal - ytdCogsTotal;
  const ytdGrossMarginPct = ytdRevenue > 0 ? Math.round((ytdGrossProfit / ytdRevenue) * 100) : 0;
  const ytdNetProfit = ytdGrossProfit - ytdExpensesTotal - ytdCashOutRefunds;

  // 6-month revenue sparkline (monthly buckets)
  const sparklineMonths = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(trendNow.getFullYear(), trendNow.getMonth() - 5 + i, 1);
    return {
      label: d.toLocaleString("default", { month: "short" }),
      start: new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0),
      end: new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999),
      revenue: 0,
    };
  });
  for (const p of sparklinePaymentsRaw) {
    if (!p.receivedAt) continue;
    const m = sparklineMonths.find((s) => p.receivedAt! >= s.start && p.receivedAt! <= s.end);
    if (m) m.revenue += toBaseAmount({ amount: p.amount, currency: p.currency, baseCurrency: org.baseCurrency, exchangeRateToBase: p.exchangeRateToBase });
  }

  // Avg job value + repeat client rate
  const avgJobValue = completedSelected.length > 0 ? Math.round(revenueSelected / completedSelected.length) : 0;
  const repeatClientRate = uniquePeriodClientIds.length > 0 ? Math.round((returningClientRows.length / uniquePeriodClientIds.length) * 100) : 0;
  const uniqueClientsCount = uniquePeriodClientIds.length;

  // Quotation pipeline
  const quotationCountMap = new Map<string, number>();
  for (const row of quotationsByStatus) quotationCountMap.set(row.status, row._count.status);
  const quotationsSent = (quotationCountMap.get("SENT") ?? 0) + (quotationCountMap.get("DRAFT") ?? 0);
  const quotationsApproved = quotationCountMap.get("APPROVED") ?? 0;
  const quotationsExpired = quotationCountMap.get("EXPIRED") ?? 0;
  const quotationTotal = quotationsSent + quotationsApproved;
  const quotationConversionPct = quotationTotal > 0 ? Math.round((quotationsApproved / quotationTotal) * 100) : 0;

  // Staff revenue
  const staffRevenueMap = new Map<
    string,
    { name: string; repairRev: number; posRev: number; invoiceRev: number; total: number; target: number }
  >();
  for (const j of completedSelected) {
    if (!j.createdById || !j.createdBy) continue;
    const e = staffRevenueMap.get(j.createdById) ?? {
      name: j.createdBy.name,
      repairRev: 0,
      posRev: 0,
      invoiceRev: 0,
      total: 0,
      target: 0,
    };
    e.repairRev += getClientBill(j) ?? 0;
    e.total = e.repairRev + e.posRev + e.invoiceRev;
    staffRevenueMap.set(j.createdById, e);
  }
  for (const s of salesByPeriod) {
    if (!s.createdById || !s.createdBy) continue;
    const e = staffRevenueMap.get(s.createdById) ?? {
      name: s.createdBy.name,
      repairRev: 0,
      posRev: 0,
      invoiceRev: 0,
      total: 0,
      target: 0,
    };
    e.posRev += s.totalAmount;
    e.total = e.repairRev + e.posRev + e.invoiceRev;
    staffRevenueMap.set(s.createdById, e);
  }
  for (const t of salesTargetsForPeriod) {
    if (!t.userId) continue;
    const e = staffRevenueMap.get(t.userId);
    if (e) {
      e.target = t.targetRevenue;
      staffRevenueMap.set(t.userId, e);
    }
  }
  const staffRevRows = [...staffRevenueMap.values()].sort((a, b) => b.total - a.total);
  const teamTarget = salesTargetsForPeriod.find((t) => !t.userId);
  const teamTargetRevenue = teamTarget?.targetRevenue ?? 0;
  const teamTargetPct =
    teamTargetRevenue > 0 ? Math.round((totalAllChannels / teamTargetRevenue) * 100) : null;

  // Device insights
  const deviceMap = new Map<string, { total: number; completed: number; revenue: number }>();
  for (const job of periodJobs) {
    const d = deviceLabel[job.deviceType] ?? job.deviceType;
    const e = deviceMap.get(d) ?? { total: 0, completed: 0, revenue: 0 };
    e.total += 1;
    if (job.status === "COMPLETED") {
      e.completed += 1;
      const b = getClientBill(job);
      if (typeof b === "number") e.revenue += b;
    }
    deviceMap.set(d, e);
  }
  const deviceRows = [...deviceMap.entries()]
    .map(([device, v]) => ({
      device,
      ...v,
      completionRate: v.total > 0 ? (v.completed / v.total) * 100 : 0,
    }))
    .sort((a, b) => b.total - a.total);

  // Fault keywords
  const STOP_WORDS = new Set([
    "about", "after", "also", "before", "being", "between", "could", "during",
    "every", "found", "having", "large", "later", "least", "might", "never",
    "often", "other", "place", "quite", "rather", "since", "small", "still",
    "their", "there", "these", "thing", "think", "those", "three", "through",
    "under", "until", "using", "which", "while", "whose", "would", "where",
    "when", "then", "them", "than", "should", "machine", "device", "phone",
    "client", "customer", "repair", "technician", "laptop", "computer", "tablet",
    "unit", "issue", "problem", "service", "parts", "spare", "component",
    "check", "checked", "testing", "working", "replace", "replaced", "repaired",
    "confirmed", "reported", "returned", "failed", "failure", "faulty", "damaged",
    "broken", "bicoz", "becoz", "enters", "enter", "makes", "takes", "turns",
    "comes", "gives", "shows", "brings", "wants", "tries", "start", "stops",
    "works", "opens", "close", "power", "press", "click", "touch", "boots",
  ]);
  const commonFaults = (() => {
    const source = faultSample
      .map((j) => `${j.diagnosisNotes ?? ""} ${j.externalDiagnosis ?? ""}`)
      .join(" ")
      .toLowerCase();
    const tokens = source
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 5 && !STOP_WORDS.has(w));
    const freq = new Map<string, number>();
    for (const t of tokens) freq.set(t, (freq.get(t) ?? 0) + 1);
    return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  })();

  // Inventory
  const lowStockItems = lowStockParts.filter((p) => p.qtyOnHand <= p.reorderLevel);
  // Value ALL active stock — the low-stock list is filtered to reorderLevel > 0,
  // so reducing over it silently omitted every part without a reorder level.
  const stockValueRows = await prisma.part
    .findMany({ where: { orgId, isActive: true }, select: { qtyOnHand: true, unitCost: true } })
    .catch(() => [] as Array<{ qtyOnHand: number; unitCost: number | null }>);
  const totalStockValue = stockValueRows.reduce((s, p) => s + p.qtyOnHand * (p.unitCost ?? 0), 0);
  const payablesOutstanding =
    (supplierBillsAgg._sum.totalAmount ?? 0) - (supplierBillsAgg._sum.paidAmount ?? 0);

  // Leads
  const leadCountMap = new Map<string, number>();
  for (const row of leadFunnel) leadCountMap.set(row.status, row._count.status);
  const totalLeads = [...leadCountMap.values()].reduce((s, v) => s + v, 0);
  const wonLeads = leadCountMap.get("WON") ?? 0;
  const leadConversion = totalLeads > 0 ? Math.round((wonLeads / totalLeads) * 100) : 0;

  // Export items per tab — permission-gated
  const businessExports = [
    ...(can.runFinancialReports(user) ? [{ title: "Expenses", caption: "All expenses paid this period", href: `/api/reports/export?type=expenses&month=${selectedMonthString}` }] : []),
    ...(can.approveInvoices(user) ? [{ title: "Invoices", caption: "All invoices issued this period", href: `/api/reports/export?type=invoices&month=${selectedMonthString}` }] : []),
  ];
  const operationsExports = [
    { title: "Pipeline Aging", caption: "Open jobs by status and age band", href: "/api/reports/export?type=pipeline-aging" },
    { title: "Device Performance", caption: "Completion, margin and turnaround by device", href: `/api/reports/export?type=device-performance&month=${selectedMonthString}` },
    ...(can.runFinancialReports(user) ? [{ title: "Repair Margin", caption: "Job-level client bill vs tech cost", href: `/api/reports/export?type=revenue-variance&month=${selectedMonthString}` }] : []),
    ...(can.reviewExternalBills(user) ? [{ title: "External Payouts", caption: "Outstanding and paid external tech fees", href: "/api/reports/export?type=external-payouts" }] : []),
    ...(can.manageInventory(user) ? [{ title: "Stock Levels", caption: "All active inventory items with quantity and stock status", href: "/api/reports/export?type=inventory-stock" }] : []),
  ];
  const commercialExports = [
    ...(can.viewAllSales(user) ? [{ title: "POS Sales", caption: "Paid point-of-sale transactions", href: `/api/reports/export?type=pos-sales&month=${selectedMonthString}` }] : []),
    ...(can.viewAllSales(user) ? [{ title: "Staff Sales", caption: "Revenue by staff member with targets", href: `/api/reports/export?type=staff-sales&month=${selectedMonthString}` }] : []),
    ...(can.viewAllSales(user) || can.createLeads(user) ? [{ title: "Leads", caption: "All leads with status and estimated value", href: "/api/reports/export?type=leads" }] : []),
  ];
  const teamExports = [
    { title: "Technician Performance", caption: "Throughput and completion per technician", href: "/api/reports/export?type=technician-performance" },
  ];

  // Tab nav helper
  const tabHref = (t: string) =>
    `/reports?period=${period}&${period === "year" ? `year=${selectedYear}` : `month=${selectedMonthString}`}&tab=${t}`;

  const TABS = [
    { key: "business",    label: "Business Health" },
    { key: "operations",  label: "Operations" },
    { key: "commercial",  label: "Commercial" },
    { key: "team",        label: "Team" },
  ] as const;

  const turnaroundLabel = (hrs: number) => {
    if (hrs < 24) return `${Math.round(hrs)}h`;
    return `${Math.floor(hrs / 24)}d ${Math.floor(hrs % 24)}h`;
  };

  const SparkLine = ({ values, positive }: { values: number[]; positive: boolean }) => {
    const max = Math.max(...values);
    const min = Math.min(...values);
    const range = max - min || 1;
    const W = 72, H = 20;
    const pts = values
      .map((v, i) => `${Math.round((i / (values.length - 1)) * W)},${Math.round(H - ((v - min) / range) * (H - 2) - 1)}`)
      .join(" ");
    const trend = values[values.length - 1] - values[0];
    const color = trend >= 0 ? (positive ? "#10b981" : "#ef4444") : (positive ? "#ef4444" : "#10b981");
    return (
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="overflow-visible opacity-70">
        <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  };

  const ExportGrid = ({ items }: { items: { title: string; caption: string; href: string }[] }) => (
    <section className="dc-card px-3 py-2.5">
      <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Downloads</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {items.map((item) => (
          <a key={item.href} href={item.href}
            className="flex flex-col rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-3 transition hover:border-[var(--accent)]/40 hover:bg-[var(--panel)]">
            <p className="text-sm font-semibold text-[var(--ink)]">{item.title}</p>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{item.caption}</p>
            <p className="mt-2 text-[0.75rem] font-semibold text-[var(--accent)]">↓ Download CSV</p>
          </a>
        ))}
      </div>
    </section>
  );

  return (
    <div className="space-y-4">
      {/* ── MOBILE (lg:hidden) ─────────────────────────────────────────────
          The desktop tabs are too wide for a phone, so this is a summary for
          the chosen month, with links on to the reports that do work on a
          phone. It used to open with the audit log and end in a "Full
          reports" link back to this same page. */}
      <div className="space-y-4 lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[0.75rem] font-semibold uppercase tracking-[0.08em] text-[var(--ink-muted)]">
            {period === "year" ? `${selectedYear}` : "This period"}
          </p>
          <MonthSelectForm
            options={selectableMonths}
            name={period === "year" ? "year" : "month"}
            value={period === "year" ? String(selectedYear) : selectedMonthString}
            hiddenFields={{ period, tab }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          {([
            { label: "Cash received", value: formatMoneyCompact(totalAllChannels, currency), accent: true },
            { label: "Jobs completed", value: String(completedSelected.length) },
            { label: "Repair value", value: formatMoneyCompact(revenueSelected, currency) },
            { label: "Expenses", value: formatMoneyCompact(expensesTotal, currency) },
          ] as { label: string; value: string; accent?: boolean }[]).map(({ label, value, accent }) => (
            <div key={label} className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3">
              <p className="text-[0.75rem] text-[var(--ink-muted)]">{label}</p>
              <p className={`mt-1 text-[1.25rem] font-bold tabular-nums tracking-[-0.02em] ${accent ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>{value}</p>
            </div>
          ))}
        </div>

        {deviceRows.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)]">
            <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.875rem] font-semibold text-[var(--ink)]">Top device types</p>
            <div className="divide-y divide-[var(--line)]/60">
              {deviceRows.slice(0, 4).map((d) => (
                <div key={d.device} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-[0.875rem] font-medium text-[var(--ink)]">{deviceLabel[d.device] ?? d.device}</span>
                    <span className="block text-[0.75rem] text-[var(--ink-muted)]">{d.total} {d.total === 1 ? "job" : "jobs"}</span>
                  </span>
                  <span className="shrink-0 text-[0.875rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(d.revenue, currency)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {can.viewFinancials(user) && canAccessFinanceHub(user.role) ? (
          <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)]">
            <p className="border-b border-[var(--line)] px-4 py-2.5 text-[0.875rem] font-semibold text-[var(--ink)]">Financial reports</p>
            <div className="divide-y divide-[var(--line)]/60">
              {[
                { href: "/finance/reports/pl", label: "Profit and loss" },
                { href: "/finance/reports/balance-sheet", label: "Balance sheet" },
                { href: "/finance/reports/cash-flow", label: "Cash flow" },
                { href: "/finance/reports/vat", label: "VAT summary" },
              ].map((r) => (
                <Link key={r.href} href={r.href} className="flex items-center justify-between px-4 py-3 text-[0.875rem] font-medium text-[var(--ink)] active:bg-[var(--panel-strong)]">
                  {r.label}
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-[var(--ink-muted)]/50" aria-hidden><path d="M9 18l6-6-6-6" /></svg>
                </Link>
              ))}
            </div>
          </div>
        ) : null}

        <MobileActivityFeed orgId={orgId} limit={6} />
      </div>

      {/* ── HEADER (desktop) ─────────────────────────────────────────────────── */}
      <div className="hidden lg:block">
        <PageHeader
          description={period === "year" ? `${selectedYear}, full year` : periodLabel}
          actions={
            <>
              {/* Period toggle */}
              <div className="flex rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-0.5">
                <Link
                  href={`/reports?period=month&month=${selectedMonthString}&tab=${tab}`}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${period === "month" ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
                >
                  Monthly
                </Link>
                <Link
                  href={`/reports?period=year&year=${selectedYear}&tab=${tab}`}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${period === "year" ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
                >
                  Annual
                </Link>
              </div>
              {/* Month / year selector */}
              <MonthSelectForm
                options={selectableMonths}
                name={period === "year" ? "year" : "month"}
                value={period === "year" ? String(selectedYear) : selectedMonthString}
                hiddenFields={{ period, tab }}
              />
              <Link
                href="/jobs"
                className="rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
              >
                View Jobs
              </Link>
            </>
          }
        />
      </div>{/* end hidden lg:block header */}

      {/* ── TAB NAV (desktop only) ──────────────────────────────────────────── */}
      <div className="hidden lg:block">
      <div className="flex gap-1 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)] p-1">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={tabHref(t.key)}
            className={`flex-1 rounded-lg px-3 py-2 text-center text-[0.8125rem] font-semibold transition ${tab === t.key ? "bg-[var(--panel)] text-[var(--ink)] shadow-sm" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      </div>{/* end hidden lg:block tab nav */}

      {/* ── EXECUTIVE SCORECARD ─────────────────────────────────────────────── */}
      <div className="hidden lg:block">
      <section className="dc-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5">
          <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">
            Executive Overview &middot; {periodLabel}
          </p>
          {teamTargetPct !== null && (
            <ToneNote tone={rateTone(teamTargetPct, 100, 80)}>
              {teamTargetPct}% of revenue target &middot; {teamTargetPct >= 100 ? "met" : teamTargetPct >= 80 ? "close" : "behind"}
            </ToneNote>
          )}
        </div>
        <div className="grid grid-cols-3 divide-x divide-[var(--line)] lg:grid-cols-6">
          {/* Revenue + sparkline */}
          <ScoreTile title="Cash received" href="/finance">
            <div className="flex items-end justify-between gap-2">
              <TileValue>{formatMoneyCompact(totalAllChannels, currency)}</TileValue>
              {sparklineMonths.some((m) => m.revenue > 0) && (
                <SparkLine values={sparklineMonths.map((m) => m.revenue)} positive={true} />
              )}
            </div>
            {revenuePrev > 0 ? (
              <p className={`text-[0.75rem] font-semibold ${revenueDelta >= 0 ? "text-emerald-500" : "text-red-500"}`}>
                {revenueDelta >= 0 ? "▲" : "▼"} {Math.abs(Math.round((revenueDelta / revenuePrev) * 100))}% vs prior
              </p>
            ) : (
              <p className="text-[0.75rem] text-[var(--ink-muted)]">6-month trend</p>
            )}
          </ScoreTile>
          {/* Net Profit */}
          <ScoreTile title="Net Profit" href="/finance/reports/pl" tone={rateTone(grossMarginPct, 60, 40)}>
            <TileValue>{formatMoneyCompact(netProfit, currency)}</TileValue>
            {/* Margin graded in words. Three hues on the identical sentence
                "{n}% gross margin" told a reader who does not separate red from
                green precisely nothing. */}
            <ToneNote tone={rateTone(grossMarginPct, 60, 40)}>
              {grossMarginPct}% margin &middot; {grossMarginPct >= 60 ? "healthy" : grossMarginPct >= 40 ? "thin" : "low"}
            </ToneNote>
          </ScoreTile>
          {/* Jobs Completed */}
          <ScoreTile title="Jobs Completed" href="/jobs?status=COMPLETED">
            <TileValue>{completedSelected.length}</TileValue>
            {completedPrev.length > 0 ? (
              /* Left in colour deliberately: the triangle and the number carry
                 the direction on their own, so the hue is emphasis rather than
                 the whole message. */
              <p className={`text-[0.75rem] font-semibold ${completedSelected.length >= completedPrev.length ? "text-emerald-500" : "text-red-500"}`}>
                {completedSelected.length >= completedPrev.length ? "▲" : "▼"} {Math.abs(completedSelected.length - completedPrev.length)} vs prior
              </p>
            ) : (
              <p className="text-[0.75rem] text-[var(--ink-muted)]">this period</p>
            )}
          </ScoreTile>
          {/* Avg Job Value — no filtered destination exists for "the average",
              so it stays plain text rather than linking somewhere approximate. */}
          <ScoreTile title="Avg Job Value">
            <TileValue>{avgJobValue > 0 ? formatMoneyCompact(avgJobValue, currency) : "—"}</TileValue>
            <p className="text-[0.75rem] text-[var(--ink-muted)]">revenue per repair</p>
          </ScoreTile>
          {/* Open Pipeline */}
          <ScoreTile title="Open Pipeline" href={`/jobs?status=${OPEN_JOB_STATUSES.join(",")}`} tone={agingCount === 0 ? "neutral" : agingCount >= 5 ? "critical" : "serious"}>
            <TileValue>{openJobs.length}</TileValue>
            {agingCount > 0 ? (
              <ToneNote tone={agingCount >= 5 ? "critical" : "serious"}>{agingCount} aging 3+ days</ToneNote>
            ) : (
              <p className="text-[0.75rem] text-[var(--ink-muted)]">no aging jobs</p>
            )}
          </ScoreTile>
          {/* Repeat Client Rate */}
          <ScoreTile title="Repeat Clients" href="/clients" tone={uniqueClientsCount > 0 ? rateTone(repeatClientRate, 50, 25) : "neutral"}>
            <TileValue>{uniqueClientsCount > 0 ? `${repeatClientRate}%` : "—"}</TileValue>
            {uniqueClientsCount > 0 ? (
              <ToneNote tone={rateTone(repeatClientRate, 50, 25)}>
                {returningClientRows.length} of {uniqueClientsCount} returning
              </ToneNote>
            ) : (
              <p className="text-[0.75rem] text-[var(--ink-muted)]">no clients yet</p>
            )}
          </ScoreTile>
        </div>
      </section>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          TAB CONTENT: desktop only (mobile has summary above)
      ══════════════════════════════════════════════════════════════════════ */}
      <div className="hidden lg:block space-y-4">

      {/* ── TAB: BUSINESS HEALTH
      ══════════════════════════════════════════════════════════════════════ */}
      {tab === "business" && (
        <>
          {/* P&L Summary — Period vs YTD */}
          <section className="dc-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
              <div>
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">P&amp;L Summary</p>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">Cash-basis profit &amp; loss — period vs year-to-date</p>
              </div>
              <Link href="/finance/reports/pl" className="text-xs font-semibold text-[var(--accent)] hover:underline">Full P&amp;L →</Link>
            </div>
            {(() => {
              type PlRow = {
                key: string;
                label: string;
                hint?: string;
                period: number;
                ytd: number;
                kind: "negative" | "subtotal" | "total";
              };
              const plRows: PlRow[] = [
                { key: "revenue", label: "Total Revenue", hint: "Repairs · POS · Invoices", period: totalAllChannels, ytd: ytdRevenue, kind: "subtotal" },
                ...(cashOutExternal > 0 || ytdCashOutExternal > 0
                  ? [{ key: "externalCost", label: "Cost of External Repairs", period: cashOutExternal, ytd: ytdCashOutExternal, kind: "negative" } as PlRow]
                  : []),
                ...(cogsTotal > 0 || ytdCogsTotal > 0
                  ? [{ key: "cogs", label: "Cost of Goods Sold", hint: "Inventory cost of items sold", period: cogsTotal, ytd: ytdCogsTotal, kind: "negative" } as PlRow]
                  : []),
                { key: "grossProfit", label: "Gross Profit", hint: `Margin: ${grossMarginPct}% period · ${ytdGrossMarginPct}% YTD`, period: grossProfit, ytd: ytdGrossProfit, kind: "subtotal" },
                ...(expensesTotal > 0 || ytdExpensesTotal > 0
                  ? [{ key: "expenses", label: "Operating Expenses", period: expensesTotal, ytd: ytdExpensesTotal, kind: "negative" } as PlRow]
                  : []),
                ...(cashOutRefunds > 0 || ytdCashOutRefunds > 0
                  ? [{ key: "refunds", label: "Refunds Issued", period: cashOutRefunds, ytd: ytdCashOutRefunds, kind: "negative" } as PlRow]
                  : []),
                { key: "netProfit", label: "Net Profit", hint: "Revenue − costs − expenses − refunds", period: netProfit, ytd: ytdNetProfit, kind: "total" },
              ];

              /**
               * Costs are marked by the minus sign, not by being red.
               *
               * Every positive figure here used to be emerald, so a healthy P&L
               * was a wall of green in which nothing stood out — and green on
               * "Cost of Goods Sold" is not good news, it is just a number that
               * happens to be above zero. Loss keeps its red, because a
               * negative gross profit or net profit is the one thing on this
               * table that genuinely needs to be seen from across the room.
               */
              function amountCell(row: PlRow, value: number) {
                if (row.kind === "negative") {
                  return (
                    <span className="tabular-nums text-[var(--ink-muted)]">
                      &minus; {formatMoneyCompact(value, currency)}
                    </span>
                  );
                }
                const weight = row.kind === "total" ? "font-black" : "font-bold";
                const ink = value < 0 ? "text-red-500" : "text-[var(--ink)]";
                return <span className={`${weight} tabular-nums ${ink}`}>{formatMoneyCompact(value, currency)}</span>;
              }

              return (
                <DataTable
                  frameless
                  rows={plRows}
                  getRowKey={(row) => row.key}
                  rowClassName={(row) =>
                    row.kind === "subtotal" && row.key !== "revenue"
                      ? "bg-[var(--panel-strong)]/50"
                      : row.kind === "total"
                        ? "border-t-2 border-[var(--line)]"
                        : undefined
                  }
                  columns={[
                    {
                      key: "label",
                      header: "",
                      cell: (row) => (
                        <>
                          <p className={`${row.kind ==="negative" ? "text-[var(--ink-muted)]" : "font-bold text-[var(--ink)]"}`}>{row.label}</p>
                          {row.hint ? <p className="text-[0.75rem] text-[var(--ink-muted)]">{row.hint}</p> : null}
                        </>
                      ),
                    },
                    /**
                     * Each line as a share of revenue, drawn.
                     *
                     * The table gave eight exact figures and no shape, so
                     * working out whether wages or parts were eating the month
                     * meant doing arithmetic on every row. The bar answers that
                     * before anything is read; the exact numbers are still
                     * right there for when the shape raises a question.
                     *
                     * Everything is scaled against revenue, so bars are
                     * comparable down the column — scaling each to its own row
                     * would make the smallest cost look identical to the
                     * largest.
                     */
                    {
                      key: "share",
                      header: "Share of revenue",
                      className: "hidden w-40 md:table-cell",
                      cell: (row) => {
                        if (totalAllChannels <= 0 || row.key === "revenue") return null;
                        const pct = Math.min(100, (Math.abs(row.period) / totalAllChannels) * 100);
                        if (pct <= 0) return <span className="text-[0.75rem] text-[var(--ink-muted)]">—</span>;
                        const cost = row.kind === "negative";
                        return (
                          <span className="flex items-center gap-2">
                            <span className="block h-1.5 w-full overflow-hidden rounded-full bg-[var(--panel-strong)] ring-1 ring-inset ring-[var(--line)]">
                              <span
                                className={`block h-full rounded-full ${cost ? "bg-[var(--ink-muted)]/60" : row.period < 0 ? "bg-red-500" : "bg-[var(--accent)]"}`}
                                style={{ width: `${Math.max(3, pct)}%` }}
                              />
                            </span>
                            <span className="w-9 shrink-0 text-right text-[0.6875rem] tabular-nums text-[var(--ink-muted)]">
                              {Math.round(pct)}%
                            </span>
                          </span>
                        );
                      },
                    },
                    {
                      key: "period",
                      header: periodLabel,
                      align: "right",
                      className: "w-32 whitespace-nowrap tabular-nums",
                      cell: (row) => amountCell(row, row.period),
                    },
                    {
                      key: "ytd",
                      header: `${new Date().getFullYear()} YTD`,
                      align: "right",
                      className: "w-32 whitespace-nowrap tabular-nums",
                      cell: (row) => amountCell(row, row.ytd),
                    },
                  ]}
                />
              );
            })()}
          </section>

          {/* Business KPI strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Avg Job Value</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{avgJobValue > 0 ? formatMoneyCompact(avgJobValue, currency) : "—"}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">revenue per completed repair</p>
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Repeat Clients</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{uniqueClientsCount > 0 ? `${repeatClientRate}%` : "—"}</p>
              {uniqueClientsCount > 0 ? (
                <span className="mt-1 block"><ToneNote tone={rateTone(repeatClientRate, 50, 25)}>{returningClientRows.length} of {uniqueClientsCount} returning</ToneNote></span>
              ) : (
                <p className="mt-1 text-xs text-[var(--ink-muted)]">no clients yet</p>
              )}
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">YTD Revenue</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{formatMoneyCompact(ytdRevenue, currency)}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">Jan 1 – today</p>
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">YTD Net Profit</p>
              <p className={`mt-1 text-lg font-bold ${ytdNetProfit >= 0 ? "text-emerald-500" : "text-red-500"}`}>{formatMoneyCompact(ytdNetProfit, currency)}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">{ytdGrossMarginPct}% gross margin YTD</p>
            </div>
          </div>

          {/* Cash Flow + Revenue vs Target */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="dc-card px-4 py-3">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Cash In</p>
              <p className="mt-1 text-lg font-bold text-emerald-500">{formatMoneyCompact(cashIn, currency)}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">payments received</p>
            </div>
            <div className="dc-card px-4 py-3">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Cash Out</p>
              <p className="mt-1 text-lg font-bold text-red-500">{formatMoneyCompact(cashOutExternal + cashOutRefunds, currency)}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">payouts + refunds</p>
            </div>
            <div className="dc-card px-4 py-3">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Net Cash</p>
              <p className={`mt-1 text-lg font-bold ${cashNet >= 0 ? "text-[var(--ink)]" : "text-red-500"}`}>{formatMoneyCompact(cashNet, currency)}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">in − out</p>
            </div>
          </div>

          {/* Revenue vs Target */}
          {teamTargetRevenue > 0 && (
            <section className="dc-card px-4 py-4">
              <div className="flex items-center justify-between">
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Revenue vs Target</p>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${teamTargetPct !== null && teamTargetPct >= 100 ? "bg-emerald-500/15 text-emerald-600" : teamTargetPct !== null && teamTargetPct >= 80 ? "bg-amber-500/15 text-amber-600" : "bg-red-500/15 text-red-600"}`}>
                  {teamTargetPct ?? 0}%
                </span>
              </div>
              <div className="mt-3 space-y-1.5">
                <div className="flex justify-between text-xs text-[var(--ink-muted)]">
                  <span>{formatMoneyCompact(totalAllChannels, currency)} collected</span>
                  <span>Target: {formatMoneyCompact(teamTargetRevenue, currency)}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--panel-strong)]">
                  <div
                    className={`h-full rounded-full ${(teamTargetPct ?? 0) >= 100 ? "bg-emerald-500" : (teamTargetPct ?? 0) >= 80 ? "bg-amber-500" : "bg-red-500"}`}
                    style={{ width: `${Math.min(teamTargetPct ?? 0, 100)}%` }}
                  />
                </div>
                {(teamTargetPct ?? 0) < 100 && (
                  <p className="text-xs text-[var(--ink-muted)]">
                    {formatMoneyCompact(Math.max(0, teamTargetRevenue - totalAllChannels), currency)} remaining to hit target
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Balance Position: Receivables vs Payables */}
          <section className="dc-card overflow-hidden">
            <div className="border-b border-[var(--line)] px-4 py-3">
              <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Balance Position</p>
              <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">Client receivables vs supplier and expense payables</p>
            </div>
            <div className="grid grid-cols-2 divide-x divide-[var(--line)]">
              <div className="px-4 py-4">
                <p className="text-[0.75rem] font-bold uppercase tracking-wide text-emerald-600">Accounts Receivable</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-[var(--ink)]">{formatMoneyCompact(receivables.total, currency)}</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">{receivables.invoiceCount + receivables.saleCount} open invoices &amp; sales</p>
                {receivables.total > 0 && (
                  <Link href="/documents/invoices" className="mt-3 inline-block text-xs font-semibold text-emerald-600 hover:underline">
                    View outstanding invoices →
                  </Link>
                )}
              </div>
              <div className="px-4 py-4">
                <p className="text-[0.75rem] font-bold uppercase tracking-wide text-amber-600">Accounts Payable</p>
                <p className={`mt-1 text-2xl font-black tabular-nums ${payablesOutstanding > 0 ? "text-amber-500" : "text-[var(--ink)]"}`}>{formatMoneyCompact(payablesOutstanding, currency)}</p>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">outstanding supplier bills</p>
                {payablesOutstanding > 0 && (
                  <Link href="/inventory/supplier-bills" className="mt-3 inline-block text-xs font-semibold text-amber-600 hover:underline">
                    Review supplier bills →
                  </Link>
                )}
              </div>
            </div>
          </section>

          {/* Finance quick links */}
          <div className="grid gap-3 sm:grid-cols-3">
            <Link href="/finance/reports/pl" className="dc-card flex items-center justify-between px-4 py-3.5 transition hover:bg-[var(--panel-strong)]">
              <div>
                <p className="text-sm font-semibold text-[var(--ink)]">P&amp;L Report</p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">Full profit &amp; loss statement</p>
              </div>
              <span className="text-lg text-[var(--ink-muted)]">→</span>
            </Link>
            <Link href="/finance/reports/balance-sheet" className="dc-card flex items-center justify-between px-4 py-3.5 transition hover:bg-[var(--panel-strong)]">
              <div>
                <p className="text-sm font-semibold text-[var(--ink)]">Balance Sheet</p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">Assets, liabilities &amp; equity</p>
              </div>
              <span className="text-lg text-[var(--ink-muted)]">→</span>
            </Link>
            <Link href="/finance/bank" className="dc-card flex items-center justify-between px-4 py-3.5 transition hover:bg-[var(--panel-strong)]">
              <div>
                <p className="text-sm font-semibold text-[var(--ink)]">Bank Accounts</p>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">Balances &amp; reconciliation</p>
              </div>
              <span className="text-lg text-[var(--ink-muted)]">→</span>
            </Link>
          </div>

          {businessExports.length > 0 && <ExportGrid items={businessExports} />}
        </>
      )}

      {/* ── TAB: OPERATIONS
      ══════════════════════════════════════════════════════════════════════ */}
      {tab === "operations" && (
        <>
          {/* KPI strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Completed</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{completedSelected.length}</p>
              {completedPrev.length > 0 && (
                <p className={`mt-1 text-xs font-semibold ${completedSelected.length >= completedPrev.length ? "text-emerald-500" : "text-red-500"}`}>
                  {completedSelected.length >= completedPrev.length ? "▲" : "▼"} {Math.abs(completedSelected.length - completedPrev.length)} vs prior
                </p>
              )}
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Repair Revenue</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{formatMoneyCompact(revenueSelected, currency)}</p>
              {revenuePrev > 0 && (
                <p className={`mt-1 text-xs font-semibold ${revenueDelta >= 0 ? "text-emerald-500" : "text-red-500"}`}>
                  {revenueDelta >= 0 ? "▲" : "▼"} {Math.abs(Math.round((revenueDelta / revenuePrev) * 100))}% vs prior
                </p>
              )}
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Avg Turnaround</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{avgTurnaround > 0 ? turnaroundLabel(avgTurnaround) : "—"}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">all-time avg</p>
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Open Pipeline</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{openJobs.length}</p>
              <p className={`mt-1 text-xs font-semibold ${delayedJobs.length > 0 ? "text-red-500" : "text-[var(--ink-muted)]"}`}>
                {delayedJobs.length > 0 ? `${delayedJobs.length} aging 3+ days` : "no aging jobs"}
              </p>
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Repair Path</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{externalCount}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">ext &nbsp;·&nbsp; {inHouseCount} in-house</p>
            </div>
          </div>

          {/* Job Pipeline */}
          <section className="dc-card overflow-hidden">
            <div className="border-b border-[var(--line)] px-4 py-3">
              <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Job Pipeline — Current State</p>
            </div>
            <div className="flex overflow-x-auto">
              {statusData.map((s) => (
                <Link key={s.key} href={`/jobs?status=${s.key}`}
                  className="flex min-w-[88px] shrink-0 flex-col items-center border-r border-[var(--line)] px-3 py-3.5 text-center transition hover:bg-[var(--panel-strong)] last:border-r-0">
                  <span className="text-xl font-bold text-[var(--ink)]">{s.value}</span>
                  <span className="mt-1 text-[0.75rem] leading-tight text-[var(--ink-muted)]">{s.name}</span>
                </Link>
              ))}
            </div>
          </section>

          {/* Device Breakdown + Fault Keywords */}
          <div className="grid gap-3 lg:grid-cols-2">
            <section className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Device Breakdown</p>
              <div className="mt-3">
                <DataTable
                  frameless
                  dense
                  rows={deviceRows}
                  getRowKey={(row) => row.device}
                  empty="No jobs in this period"
                  columns={[
                    { key: "device", header: "Device", className: "font-medium text-[var(--ink)]", cell: (row) => row.device },
                    { key: "total", header: "Total", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (row) => row.total },
                    { key: "done", header: "Done", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (row) => row.completed },
                    { key: "rate", header: "Rate", align: "right", className: "text-[var(--ink-muted)]", cell: (row) => `${Math.round(row.completionRate)}%` },
                    { key: "revenue", header: "Revenue", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (row) => (row.revenue > 0 ? formatMoneyCompact(row.revenue, currency) : "—") },
                  ]}
                />
              </div>
            </section>
            <section className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Common Fault Keywords</p>
              <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">Extracted from all completed diagnosis notes</p>
              {commonFaults.length === 0 ? (
                <p className="mt-4 text-center text-xs text-[var(--ink-muted)]">Not enough data yet</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {commonFaults.map(([word, count]) => (
                    <span key={word} className="inline-flex max-w-full min-w-0 items-center rounded-full border border-[var(--line)] bg-[var(--panel-strong)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]">
                      <span className="min-w-0 break-all">{word} ({count})</span>
                    </span>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Aging alerts */}
          {delayedJobs.length > 0 && (
            <section className="dc-card px-3 py-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Aging Jobs (3+ days open)</p>
                <Link href="/jobs" className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]">View all</Link>
              </div>
              <div className="mt-3">
                <DataTable
                  frameless
                  dense
                  rows={delayedJobs}
                  getRowKey={(job) => job.id}
                  columns={[
                    {
                      key: "job",
                      header: "Job",
                      cell: (job) => (
                        <Link href={`/jobs/${job.id}`} className="font-medium text-[var(--ink)] hover:underline">{job.jobNumber}</Link>
                      ),
                    },
                    {
                      key: "status",
                      header: "Status",
                      className: "text-[var(--ink-muted)]",
                      cell: (job) => statusLabel[normalizeJobStatus(job.status as JobStatus)],
                    },
                    {
                      key: "age",
                      header: "Age",
                      align: "right",
                      cell: (job) => (
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[0.75rem] font-bold ${job.ageDays >= 8 ? "bg-red-500/15 text-red-600" : "bg-amber-500/15 text-amber-600"}`}>
                          {job.ageDays}d
                        </span>
                      ),
                    },
                  ]}
                />
              </div>
            </section>
          )}

          {/* Supply Chain */}
          <div className="grid gap-3 lg:grid-cols-2">
            <section className="dc-card px-3 py-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Supply Risk</p>
                  <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                    {lowStockItems.filter((p) => p.qtyOnHand === 0).length} out of stock &middot; {lowStockItems.filter((p) => p.qtyOnHand > 0).length} low
                  </p>
                </div>
                <Link href="/inventory" className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]">Manage →</Link>
              </div>
              <div className="mt-3">
                <DataTable
                  frameless
                  dense
                  rows={lowStockItems.slice(0, 6)}
                  getRowKey={(part) => part.sku ?? part.name}
                  empty="All inventory items stocked above reorder level"
                  columns={[
                    { key: "item", header: "Item", className: "font-medium text-[var(--ink)]", cell: (part) => part.name },
                    { key: "onHand", header: "On Hand", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (part) => part.qtyOnHand },
                    {
                      key: "status",
                      header: "Status",
                      align: "right",
                      cell: (part) => (
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[0.75rem] font-bold ${part.qtyOnHand === 0 ? "bg-red-500/15 text-red-600" : "bg-amber-500/15 text-amber-600"}`}>
                          {part.qtyOnHand === 0 ? "Out of stock" : "Low"}
                        </span>
                      ),
                    },
                  ]}
                />
              </div>
            </section>
            <div className="dc-card px-4 py-3.5">
              <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Stock &amp; Payables</p>
              <div className="mt-3 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-[var(--ink-muted)]">Stock Value (all active items)</p>
                  <p className="text-sm font-bold text-[var(--ink)]">{formatMoneyCompact(totalStockValue, currency)}</p>
                </div>
                <div className="flex items-center justify-between">
                  <p className="text-sm text-[var(--ink-muted)]">Outstanding Supplier Bills</p>
                  <p className={`text-sm font-bold ${payablesOutstanding > 0 ? "text-amber-500" : "text-[var(--ink)]"}`}>{formatMoneyCompact(payablesOutstanding, currency)}</p>
                </div>
                <div className="flex items-center justify-between">
                  <p className="text-sm text-[var(--ink-muted)]">Items at or Below Reorder</p>
                  {/* No emerald on zero: "0 of 140" already says everything
                      good, and a green figure that appears whenever nothing is
                      wrong trains the eye to skip the row it lives in. */}
                  {lowStockItems.length > 0 ? (
                    <ToneNote tone="critical">{lowStockItems.length} of {lowStockParts.length} &middot; reorder</ToneNote>
                  ) : (
                    <p className="text-sm font-bold tabular-nums text-[var(--ink)]">0 of {lowStockParts.length}</p>
                  )}
                </div>
              </div>
              <div className="mt-4 flex gap-3">
                <Link href="/stock/purchase-orders" className="text-xs font-semibold text-[var(--accent)] hover:underline">Purchase orders →</Link>
                <span className="text-xs text-[var(--ink-muted)]">·</span>
                <Link href="/inventory/supplier-bills" className="text-xs font-semibold text-[var(--accent)] hover:underline">Supplier bills →</Link>
              </div>
            </div>
          </div>

          {operationsExports.length > 0 && <ExportGrid items={operationsExports} />}
        </>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          TAB: COMMERCIAL
      ══════════════════════════════════════════════════════════════════════ */}
      {tab === "commercial" && (
        <>
          {/* KPI strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">POS Revenue</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{formatMoneyCompact(posSalesTotal, currency)}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">{salesByPeriod.length} sales this period</p>
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Lead Conversion</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{totalLeads > 0 ? `${leadConversion}%` : "—"}</p>
              {totalLeads > 0 ? (
                <span className="mt-1 block"><ToneNote tone={rateTone(leadConversion, 50, 25)}>{wonLeads} won of {totalLeads} leads</ToneNote></span>
              ) : (
                <p className="mt-1 text-xs text-[var(--ink-muted)]">no leads this period</p>
              )}
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">New Clients</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{newClientsCount}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">joined this period</p>
            </div>
            <div className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Quotes Approved</p>
              <p className="mt-1 text-lg font-bold text-[var(--ink)]">{quotationsApproved}</p>
              <p className="mt-1 text-xs text-[var(--ink-muted)]">{quotationTotal > 0 ? `${quotationConversionPct}% conversion rate` : "no quotes this period"}</p>
            </div>
          </div>

          {/* Lead funnel */}
          <section className="dc-card px-3 py-2.5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Lead Funnel</p>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">All-time leads by stage</p>
              </div>
              <div className="text-right">
                <p className="text-[0.6875rem] text-[var(--ink-muted)]">Conversion rate</p>
                {/* Graded through rateTone with the same thresholds as the KPI
                    strip above. The two renderings of this one number had
                    drifted — 20% showed as plain ink there and red here. */}
                <p className="text-lg font-black tabular-nums text-[var(--ink)]">{totalLeads > 0 ? `${leadConversion}%` : "—"}</p>
                {totalLeads > 0 ? (
                  <span className="mt-0.5 flex justify-end"><ToneNote tone={rateTone(leadConversion, 50, 25)}>{leadConversion >= 50 ? "strong" : leadConversion >= 25 ? "fair" : "low"}</ToneNote></span>
                ) : null}
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-3 text-center">
                <p className="text-xl font-bold text-[var(--ink)]">{totalLeads}</p>
                <p className="mt-0.5 text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Total</p>
              </div>
              <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-3 text-center">
                <p className="text-xl font-bold text-emerald-500">{wonLeads}</p>
                <p className="mt-0.5 text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Won</p>
              </div>
              <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-3 text-center">
                <p className="text-xl font-bold text-red-500">{leadCountMap.get("LOST") ?? 0}</p>
                <p className="mt-0.5 text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Lost</p>
              </div>
            </div>
            {totalLeads > 0 ? (
              <div className="mt-3 overflow-hidden rounded-xl border border-[var(--line)]">
                <div className="flex overflow-x-auto">
                  {(["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL", "WON", "LOST"] as const).map((key) => {
                    const labels: Record<string, string> = { NEW: "New", CONTACTED: "Contacted", QUALIFIED: "Qualified", PROPOSAL: "Proposal", WON: "Won", LOST: "Lost" };
                    const count = leadCountMap.get(key) ?? 0;
                    return (
                      <Link key={key} href={`/sales/leads?status=${key}`}
                        className="flex min-w-[88px] shrink-0 flex-col items-center border-r border-[var(--line)] px-3 py-3.5 text-center transition hover:bg-[var(--panel-strong)] last:border-r-0">
                        <span className="text-xl font-bold text-[var(--ink)]">{count}</span>
                        <span className="mt-1 text-[0.75rem] leading-tight text-[var(--ink-muted)]">{labels[key]}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="mt-4 text-center text-xs text-[var(--ink-muted)]">No leads recorded yet</p>
            )}
          </section>

          {/* Quotation pipeline */}
          {quotationTotal > 0 && (
            <section className="dc-card px-3 py-2.5">
              <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Quotation Pipeline</p>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-3 text-center">
                  <p className="text-xl font-bold text-[var(--ink)]">{quotationsSent}</p>
                  <p className="mt-0.5 text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Sent</p>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-500/10 p-3 text-center">
                  <p className="text-xl font-bold text-emerald-600">{quotationsApproved}</p>
                  <p className="mt-0.5 text-[0.75rem] font-bold uppercase tracking-wide text-emerald-700">Approved</p>
                </div>
                <div className="rounded-lg border border-red-200 bg-red-500/10 p-3 text-center">
                  <p className="text-xl font-bold text-red-500">{quotationsExpired}</p>
                  <p className="mt-0.5 text-[0.75rem] font-bold uppercase tracking-wide text-red-600">Expired</p>
                </div>
                <div className="rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] p-3 text-center">
                  <p className="text-xl font-bold tabular-nums text-[var(--ink)]">{quotationConversionPct}%</p>
                  <p className="mt-0.5 text-[0.75rem] font-bold uppercase tracking-wide text-[var(--ink-muted)]">Conversion</p>
                  <span className="mt-1 flex justify-center">
                    <ToneNote tone={rateTone(quotationConversionPct, 60, 40)}>
                      {quotationConversionPct >= 60 ? "strong" : quotationConversionPct >= 40 ? "fair" : "low"}
                    </ToneNote>
                  </span>
                </div>
              </div>
            </section>
          )}

          {/* Staff Revenue vs Target */}
          {staffRevRows.length > 0 && (
            <section className="dc-card px-3 py-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Staff Revenue vs Target</p>
                {teamTargetRevenue > 0 && (
                  <span className="text-xs text-[var(--ink-muted)]">Team target: {formatMoneyCompact(teamTargetRevenue, currency)}</span>
                )}
              </div>
              <div className="mt-3">
                <DataTable
                  frameless
                  dense
                  rows={staffRevRows}
                  getRowKey={(row) => row.name}
                  columns={[
                    { key: "name", header: "Name", className: "font-medium text-[var(--ink)]", cell: (row) => row.name },
                    { key: "repairs", header: "Repairs", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (row) => formatMoneyCompact(row.repairRev, currency) },
                    { key: "pos", header: "POS", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (row) => formatMoneyCompact(row.posRev, currency) },
                    { key: "total", header: "Total", align: "right", className: "whitespace-nowrap tabular-nums font-semibold text-[var(--ink)]", cell: (row) => formatMoneyCompact(row.total, currency) },
                    { key: "target", header: "Target", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]", cell: (row) => (row.target > 0 ? formatMoneyCompact(row.target, currency) : "—") },
                    {
                      key: "pct",
                      header: "%",
                      align: "right",
                      cell: (row) => {
                        const pct = row.target > 0 ? Math.round((row.total / row.target) * 100) : null;
                        return pct !== null ? (
                          /* A chip in a table row has no space for a word, so
                             the state goes in the glyph: met or short. */
                          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.75rem] font-bold tabular-nums ${pct >= 100 ? "bg-emerald-500/15 text-emerald-600" : "bg-amber-500/15 text-amber-600"}`}>
                            <span aria-hidden>{pct >= 100 ? "✓" : "↓"}</span>
                            <span className="sr-only">{pct >= 100 ? "Target met — " : "Below target — "}</span>
                            {pct}%
                          </span>
                        ) : (
                          <span className="text-[0.75rem] text-[var(--ink-muted)]">—</span>
                        );
                      },
                    },
                  ]}
                />
              </div>
            </section>
          )}

          {commercialExports.length > 0 && <ExportGrid items={commercialExports} />}
        </>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          TAB: TEAM
      ══════════════════════════════════════════════════════════════════════ */}
      {tab === "team" && (
        <>
          {/* Technician Performance */}
          <section className="dc-card px-3 py-2.5">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Technician Performance</p>
                <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">Jobs assigned in selected period</p>
              </div>
              {techPerf.length > 0 && (
                <div className="text-right">
                  <p className="text-[0.6875rem] text-[var(--ink-muted)]">Top: <span className="font-semibold text-[var(--ink)]">{techPerf[0].name}</span></p>
                  <p className="text-[0.6875rem] text-[var(--ink-muted)]">{techPerf.filter((t) => t.completionRate >= 80).length} of {techPerf.length} at 80%+ completion</p>
                </div>
              )}
            </div>
            {techPerf.length === 0 ? (
              <p className="mt-4 text-center text-xs text-[var(--ink-muted)]">No assigned jobs in this period</p>
            ) : (
              <>
                <div className="mt-4 h-40">
                  <TechnicianBarChart data={techPerf.map((t) => ({ name: t.name, completed: t.completed, total: t.total }))} />
                </div>
                <div className="mt-4">
                  <DataTable
                    frameless
                    dense
                    rows={techPerf}
                    getRowKey={(t) => t.name}
                    columns={[
                      { key: "name", header: "Name", className: "font-medium text-[var(--ink)]", cell: (t) => t.name },
                      { key: "role", header: "Role", className: "text-[0.75rem] text-[var(--ink-muted)]", cell: (t) => (t.role === "TECHNICIAN_EXTERNAL" ? "External" : "Internal") },
                      { key: "total", header: "Total", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (t) => t.total },
                      { key: "done", header: "Done", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (t) => t.completed },
                      {
                        key: "rate",
                        header: "Rate",
                        align: "right",
                        cell: (t) => (
                          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.75rem] font-bold tabular-nums ${t.completionRate >= 80 ? "bg-emerald-500/15 text-emerald-600" : t.completionRate >= 50 ? "bg-amber-500/15 text-amber-600" : "bg-red-500/15 text-red-600"}`}>
                            <span aria-hidden>{t.completionRate >= 80 ? "✓" : t.completionRate >= 50 ? "~" : "↓"}</span>
                            <span className="sr-only">{t.completionRate >= 80 ? "On track — " : t.completionRate >= 50 ? "Mixed — " : "Behind — "}</span>
                            {Math.round(t.completionRate)}%
                          </span>
                        ),
                      },
                      { key: "avgTime", header: "Avg Time", align: "right", className: "text-[var(--ink-muted)]", cell: (t) => (t.avgTurnaround > 0 ? turnaroundLabel(t.avgTurnaround) : "—") },
                      { key: "revenue", header: "Revenue", align: "right", className: "whitespace-nowrap tabular-nums text-[var(--ink)]", cell: (t) => (t.revenue > 0 ? formatMoneyCompact(t.revenue, currency) : "—") },
                    ]}
                  />
                </div>
              </>
            )}
          </section>

          {/* Approval Queue */}
          {approvalDelays.length > 0 && (
            <section className="dc-card px-3 py-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[0.75rem] font-semibold uppercase tracking-[0.16em] text-[var(--ink-muted)]">Awaiting Client Approval</p>
                <Link href="/jobs?status=AWAITING_APPROVAL" className="text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]">View all</Link>
              </div>
              <div className="mt-3">
                <DataTable
                  frameless
                  dense
                  rows={approvalDelays}
                  getRowKey={(job) => job.id}
                  columns={[
                    {
                      key: "job",
                      header: "Job",
                      cell: (job) => (
                        <Link href={`/jobs/${job.id}`} className="font-medium text-[var(--ink)] hover:underline">{job.jobNumber}</Link>
                      ),
                    },
                    {
                      key: "device",
                      header: "Device",
                      className: "text-[var(--ink-muted)]",
                      cell: (job) => `${deviceLabel[job.deviceType] ?? job.deviceType} · ${job.brand} ${job.model}`,
                    },
                    {
                      key: "pending",
                      header: "Pending",
                      align: "right",
                      cell: (job) => (
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[0.75rem] font-bold ${job.daysPending >= 3 ? "bg-red-500/15 text-red-600" : "bg-amber-500/15 text-amber-600"}`}>
                          {job.daysPending}d
                        </span>
                      ),
                    },
                  ]}
                />
              </div>
            </section>
          )}

          {teamExports.length > 0 && <ExportGrid items={teamExports} />}
        </>
      )}

      </div>{/* end hidden lg:block tab content */}
    </div>
  );
}

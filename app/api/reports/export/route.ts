import { zoneOrDefault } from "@/lib/zoned-time";
import { expenseExportStatus, expenseExportWhere } from "@/lib/finance/expense-export";
import { periodFromParam } from "@/lib/date-ranges";
import { Role } from "@prisma/client";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";
import { NextRequest, NextResponse } from "next/server";

import { getCurrentUserRoleOptional } from "@/lib/session";
import { getClientBill, getExternalTechBill, resolveTechCost } from "@/lib/billing";
import { technicianAmountDue } from "@/lib/finance/payables";
import { getAppCurrency, normalizeCurrency } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { getJobPayoutsByIds, getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { prisma } from "@/lib/prisma";
import { loadMoneyReceivedByStaff } from "@/lib/finance/staff-revenue";
import { clientDisplayName } from "@/lib/client-name";
import { JOB_STATUSES, isOpenJobStatus, COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { csvDate, csvDateTime, csvMoney, csvResponse, csvWords, toCsv } from "@/lib/csv";
import { INCOMING_PAYMENT } from "@/lib/finance/payment-kinds";
import { leadScore, leadTemperature } from "@/lib/leads/score";
import { apiModuleDenied } from "@/lib/module-access";
import { branchAbout, resolveBranchView } from "@/lib/reports/branch-view";
import { percentOfTarget, revenueTargetsForPeriod, targetPeriodKeys } from "@/lib/targets/target-math";
import { expenseScope } from "@/lib/finance/expense-scope";

type ExportType =
  | "pipeline-aging"
  | "revenue-variance"
  | "technician-performance"
  | "external-payouts"
  | "device-performance"
  | "pos-sales"
  | "invoices"
  | "expenses"
  | "inventory-stock"
  | "leads"
  | "staff-sales";

/** The period a download covers: see periodFromParam. The name is kept because every caller reads it as "the month". */
function parseMonth(value: string | null, zone: string) {
  return periodFromParam(value, zone);
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** A percentage as a plain number with at most one decimal: 85 or 33.3. */
const percent = (part: number, whole: number) => Math.round((part / whole) * 1000) / 10;

/** An average time taken, in whole hours and in whole days. Empty when nothing was completed. */
function turnaround(hours: number | null): { turnaroundHours: number | ""; turnaroundDays: number | "" } {
  return hours === null ? { turnaroundHours: "", turnaroundDays: "" } : { turnaroundHours: Math.round(hours), turnaroundDays: Math.round(hours / 24) };
}

/** How a document was paid: each method once, in words. */
function methodsOf(payments: Array<{ method: string }>): string {
  return [...new Set(payments.map((payment) => csvWords(payment.method)))].join(", ");
}

/** The one currency every row is in, or null when they differ: a total across currencies means nothing. */
function oneCurrency(rows: Array<{ currency: string }>): string | null {
  const currencies = new Set(rows.map((row) => row.currency));
  return currencies.size === 1 ? [...currencies][0] : null;
}

function mixedNote(single: string | null, count: number): Array<[string, string]> {
  return single || count === 0 ? [] : [["Totals", "Not added up: the rows are in more than one currency"]];
}

function allowedForType(user: { role: Role; permissions: string[] }, type: ExportType) {
  if (!can.exportData(user)) return false;
  // Every file here but the leads carries totals or costs.
  if (type !== "leads" && !can.viewTotals(user)) return false;
  if (type === "revenue-variance")   return can.runFinancialReports(user);
  if (type === "external-payouts")   return can.reviewExternalBills(user) || can.approveInvoices(user);
  if (type === "invoices")           return can.approveInvoices(user);
  if (type === "expenses")           return can.runFinancialReports(user);
  if (type === "pos-sales")          return can.viewAllSales(user);
  if (type === "staff-sales")        return can.viewAllSales(user);
  if (type === "inventory-stock")    return can.manageBuying(user);
  if (type === "leads")              return can.viewAllSales(user) || can.createLeads(user);
  return can.viewAccountsSummary(user);
}

export async function GET(req: NextRequest) {
  // The same read of the signed-in user as every other route: active, own
  // password chosen, right deployment, and permissions including groups.
  const { user } = await getCurrentUserRoleOptional();
  if (!user?.orgId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const permissionUser = { role: user.role, permissions: user.permissions };
  const orgId = user.orgId;
  const moduleDenied = await apiModuleDenied(orgId, "REPORTS");
  if (moduleDenied) return moduleDenied;

  const type = (req.nextUrl.searchParams.get("type") ?? "") as ExportType;
  if (!["pipeline-aging", "revenue-variance", "technician-performance", "external-payouts", "device-performance", "pos-sales", "invoices", "expenses", "inventory-stock", "leads", "staff-sales"].includes(type)) {
    return NextResponse.json({ error: "Invalid export type" }, { status: 400 });
  }

  if (!allowedForType(permissionUser, type)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const now = new Date();
  // The org's base currency, for rows that carry no currency of their own.
  const orgRow = await prisma.organization.findUnique({ where: { id: orgId }, select: { name: true, baseCurrency: true, timezone: true } });
  const zone = zoneOrDefault(orgRow?.timezone);
  const currency = normalizeCurrency(orgRow?.baseCurrency, getAppCurrency());
  const today = csvDate(now, zone);
  // ADR-012: a person limited to a branch gets that branch's rows; anyone else
  // every branch, or the one picked with ?branch=<id> (checked against this
  // business's branches). Spread beside orgId on every model with a branchId.
  const branchView = await resolveBranchView(orgId, user, req.nextUrl.searchParams.get("branch"));
  const branch = branchView.where;
  // What is true of the whole file, said once at its top. A file built from
  // shared records (stock) or from a helper that takes no branch is the whole
  // business's and says no branch.
  const about = (report: string, facts: { period?: string; currency?: string; wholeBusiness?: boolean } = {}): Array<[string, string]> => [
    ["Business", orgRow?.name ?? ""],
    ...(facts.wholeBusiness ? [] : branchAbout(branchView)),
    ["Report", report],
    ...(facts.period ? [["Period", facts.period] as [string, string]] : []),
    ...(facts.currency ? [["Currency", facts.currency] as [string, string]] : []),
    ["Exported at", csvDateTime(now, zone)],
  ];

  if (type === "pipeline-aging") {
    const jobs = await prisma.job.findMany({
      where: {
        orgId,
        ...branch,
        status: {
          in: JOB_STATUSES.filter(isOpenJobStatus),
        },
      },
      select: {
        jobNumber: true, status: true, repairPath: true, repairTimeline: true, receivedAt: true,
        // The three expected-time columns were always empty: the fields were never read.
        timelineConfidence: true, timelineMinMinutes: true, timelineMaxMinutes: true,
        assignedTo: { select: { name: true } },
      },
      orderBy: { receivedAt: "asc" },
    });

    const hours = (minutes: number | null) => (minutes ? Math.round((minutes / 60) * 10) / 10 : "");
    const rows = jobs.map((job) => {
      const ageDays = Math.floor((now.getTime() - job.receivedAt.getTime()) / (1000 * 60 * 60 * 24));
      return {
        jobNumber: job.jobNumber,
        status: csvWords(job.status),
        repairPath: csvWords(job.repairPath),
        expectedTime: job.repairTimeline ?? "",
        confidence: csvWords(job.timelineConfidence),
        minHours: hours(job.timelineMinMinutes),
        maxHours: hours(job.timelineMaxMinutes),
        assignedTo: job.assignedTo?.name ?? "Unassigned",
        receivedAt: csvDateTime(job.receivedAt, zone),
        ageDays,
        ageBucket: ageDays <= 2 ? "0 to 2 days" : ageDays <= 7 ? "3 to 7 days" : "8 days or more",
      };
    });

    return csvResponse(
      toCsv(rows, [
        { key: "jobNumber", label: "Job number" },
        { key: "status", label: "Status" },
        { key: "repairPath", label: "Repaired by" },
        { key: "expectedTime", label: "Expected time" },
        { key: "confidence", label: "How sure" },
        { key: "minHours", label: "Shortest expected (hours)" },
        { key: "maxHours", label: "Longest expected (hours)" },
        { key: "assignedTo", label: "Technician" },
        { key: "receivedAt", label: "Received" },
        { key: "ageDays", label: "Days open" },
        { key: "ageBucket", label: "Age group" },
      ], { about: about("Open jobs by age") }),
      `pipeline-aging-${today}.csv`,
    );
  }

  if (type === "revenue-variance") {
    const month = parseMonth(req.nextUrl.searchParams.get("month"), zone);
    const jobs = await prisma.job.findMany({
      where: {
        orgId,
        ...branch,
        status: { in: [...COMPLETED_JOB_STATUSES] },
        completedAt: { gte: month.start, lte: month.end },
      },
      select: { jobNumber: true, completedAt: true, clientBill: true, externalTechBill: true, client: { select: { fullName: true, organization: true } } },
      orderBy: { completedAt: "asc" },
    });

    let costSum = 0;
    let billSum = 0;
    const rows = jobs.map((job) => {
      const externalTechBill = getExternalTechBill(job) ?? 0;
      const clientBill = getClientBill(job) ?? 0;
      const repairMargin = clientBill - externalTechBill;
      costSum += externalTechBill;
      billSum += clientBill;

      return {
        jobNumber: job.jobNumber,
        client: clientDisplayName(job.client),
        completedAt: csvDate(job.completedAt, zone),
        clientBill: csvMoney(clientBill),
        technicianCost: csvMoney(externalTechBill),
        moneyLeft: csvMoney(repairMargin),
        marginPct: clientBill > 0 ? percent(repairMargin, clientBill) : 0,
      };
    });

    return csvResponse(
      toCsv(rows, [
        { key: "jobNumber", label: "Job number" },
        { key: "client", label: "Client" },
        { key: "completedAt", label: "Completed" },
        { key: "clientBill", label: "Billed to client" },
        { key: "technicianCost", label: "Technician cost" },
        { key: "moneyLeft", label: "Money left" },
        { key: "marginPct", label: "Money left (%)" },
      ], {
        about: about("Money left on repairs", { period: month.label, currency }),
        totals: {
          clientBill: csvMoney(billSum),
          technicianCost: csvMoney(costSum),
          moneyLeft: csvMoney(billSum - costSum),
          marginPct: billSum > 0 ? percent(billSum - costSum, billSum) : 0,
        },
      }),
      `revenue-variance-${month.label}.csv`,
    );
  }

  if (type === "external-payouts") {
    const jobs = await prisma.job.findMany({
      where: {
        orgId,
        ...branch,
        repairPath: "EXTERNAL",
        assignedTo: { is: { role: "TECHNICIAN_EXTERNAL" } },
      },
      select: { id: true, jobNumber: true, status: true, completedAt: true, externalTechBill: true, assignedTo: { select: { name: true, phone: true } } },
      orderBy: { receivedAt: "asc" },
    });
    const jobIds = jobs.map((job) => job.id);
    const showTechPhone = can.reviewExternalBills(permissionUser);
    const [payouts, paidTotals] = await Promise.all([
      getJobPayoutsByIds(jobIds, orgId),
      getTechnicianPayoutTotalsByJobIds(jobIds, orgId),
    ]);

    let feeSum = 0;
    let paidSum = 0;
    let remainingSum = 0;
    let leftOut = 0;
    const rows = jobs.flatMap((job) => {
      const payout = payouts.get(job.id);
      // The technician's cost: the fee set on the job, else their bill.
      const fee = resolveTechCost(payout?.externalTechFee, job.externalTechBill);
      const recorded = paidTotals.get(job.id)?.paidAmount ?? 0;
      // A job marked paid before part payments were recorded has no payment
      // rows: the whole fee was paid (owner 2026-12-08).
      const paid = payout?.externalPaid && recorded === 0 ? fee : recorded;
      const remaining = technicianAmountDue({ externalPaid: Boolean(payout?.externalPaid), externalTechFee: fee, externalTechBill: null }, recorded);
      // Still on the bench, no fee agreed, nothing paid: there is nothing to
      // pay or to have paid, so the row says nothing.
      if (fee === 0 && paid === 0 && isOpenJobStatus(job.status)) {
        leftOut += 1;
        return [];
      }
      feeSum += fee;
      paidSum += paid;
      remainingSum += remaining;

      return [{
        jobNumber: job.jobNumber,
        technician: job.assignedTo?.name ?? "Unassigned",
        technicianPhone: showTechPhone ? job.assignedTo?.phone ?? "" : "",
        status: csvWords(job.status),
        completedAt: csvDate(job.completedAt, zone),
        fee: csvMoney(fee),
        paid: csvMoney(paid),
        remaining: csvMoney(remaining),
        payStatus: payout?.externalPaid ? "Paid" : paid > 0 ? "Part paid" : "Unpaid",
        paidAt: csvDate(payout?.externalPaidAt, zone),
        paymentRef: payout?.externalPaymentRef ?? "",
      }];
    });

    return csvResponse(
      toCsv(rows, [
        { key: "jobNumber", label: "Job number" },
        { key: "technician", label: "Technician" },
        // A staff phone number is for those who settle technician bills; the
        // other role this file is open to (invoice approval) does not get it.
        ...(showTechPhone ? [{ key: "technicianPhone" as const, label: "Technician phone" }] : []),
        { key: "status", label: "Job status" },
        { key: "completedAt", label: "Completed" },
        { key: "fee", label: "Technician fee" },
        { key: "paid", label: "Amount paid" },
        { key: "remaining", label: "Amount remaining" },
        { key: "payStatus", label: "Pay status" },
        { key: "paidAt", label: "Paid on" },
        { key: "paymentRef", label: "Payment reference" },
      ], {
        about: [
          ...about("Outside technician pay", { currency }),
          ...(leftOut > 0 ? [["Left out", `${leftOut} open ${leftOut === 1 ? "job" : "jobs"} with no fee set and nothing paid`] as [string, string]] : []),
        ],
        totals: { fee: csvMoney(feeSum), paid: csvMoney(paidSum), remaining: csvMoney(remainingSum) },
      }),
      `external-payouts-${today}.csv`,
    );
  }

  if (type === "device-performance") {
    const month = parseMonth(req.nextUrl.searchParams.get("month"), zone);
    const jobs = await prisma.job.findMany({
      where: {
        orgId,
        ...branch,
        receivedAt: { gte: month.start, lte: month.end },
      },
      select: {
        deviceType: true,
        status: true,
        receivedAt: true,
        completedAt: true,
        repairPath: true,
        assignedTo: { select: { name: true } },
      },
    });

    const completedFinancial = await prisma.job.findMany({
      where: {
        orgId,
        ...branch,
        status: { in: [...COMPLETED_JOB_STATUSES] },
        completedAt: { gte: month.start, lte: month.end },
      },
      select: {
        deviceType: true,
        externalTechBill: true,
        clientBill: true,
      },
    });

    const stats = new Map<
      string,
      {
        total: number;
        open: number;
        completed: number;
        delivered: number;
        closed: number;
        external: number;
        inHouse: number;
        turnaroundHoursSum: number;
        turnaroundCount: number;
        revenue: number;
        margin: number;
        techFreq: Map<string, number>;
      }
    >();

    const get = (deviceType: string) => {
      const current = stats.get(deviceType);
      if (current) return current;
      const created = {
        total: 0,
        open: 0,
        completed: 0,
        delivered: 0,
        closed: 0,
        external: 0,
        inHouse: 0,
        turnaroundHoursSum: 0,
        turnaroundCount: 0,
        revenue: 0,
        margin: 0,
        techFreq: new Map<string, number>(),
      };
      stats.set(deviceType, created);
      return created;
    };

    for (const job of jobs) {
      const bucket = get(job.deviceType);
      bucket.total += 1;
      if (isOpenJobStatus(job.status)) {
        bucket.open += 1;
      }
      if (job.status === "COMPLETED") {
        bucket.completed += 1;
        if (job.completedAt) {
          bucket.turnaroundHoursSum +=
            (job.completedAt.getTime() - job.receivedAt.getTime()) / 36e5;
          bucket.turnaroundCount += 1;
        }
      }
      // There is no cancelled status: this column was named "cancelled or
      // closed" and counted CLOSED alone. It is named for what it counts, and
      // DELIVERED, which no column counted, has its own.
      if (job.status === "DELIVERED") bucket.delivered += 1;
      if (job.status === "CLOSED") bucket.closed += 1;
      if (job.repairPath === "EXTERNAL") bucket.external += 1;
      if (job.repairPath === "IN_HOUSE") bucket.inHouse += 1;
      if (job.assignedTo?.name) {
        bucket.techFreq.set(job.assignedTo.name, (bucket.techFreq.get(job.assignedTo.name) ?? 0) + 1);
      }
    }

    for (const job of completedFinancial) {
      const bucket = get(job.deviceType);
      const clientBill = getClientBill(job) ?? 0;
      const extBill = getExternalTechBill(job) ?? 0;
      bucket.revenue += clientBill;
      bucket.margin += clientBill - extBill;
    }

    const rows = [...stats.entries()]
      .sort((a, b) => b[1].total - a[1].total)
      .map(([deviceType, s]) => {
        const topTech = [...s.techFreq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
        return {
          deviceType: csvWords(deviceType),
          totalJobs: s.total,
          openJobs: s.open,
          completedJobs: s.completed,
          deliveredJobs: s.delivered,
          closedJobs: s.closed,
          externalJobs: s.external,
          inHouseJobs: s.inHouse,
          completionRatePct: s.total > 0 ? percent(s.completed, s.total) : 0,
          ...turnaround(s.turnaroundCount > 0 ? s.turnaroundHoursSum / s.turnaroundCount : null),
          revenue: csvMoney(s.revenue),
          margin: csvMoney(s.margin),
          avgMarginPerJob: csvMoney(s.completed > 0 ? s.margin / s.completed : 0),
          topTechnician: topTech,
        };
      });
    const all = [...stats.values()];

    return csvResponse(
      toCsv(rows, [
        { key: "deviceType", label: "Device type" },
        { key: "totalJobs", label: "Jobs received" },
        { key: "openJobs", label: "Still open" },
        { key: "completedJobs", label: "Completed" },
        { key: "deliveredJobs", label: "Delivered" },
        { key: "closedJobs", label: "Closed" },
        { key: "externalJobs", label: "Sent to an outside technician" },
        { key: "inHouseJobs", label: "Repaired in house" },
        { key: "completionRatePct", label: "Completed (%)" },
        { key: "turnaroundHours", label: "Average time to complete (hours)" },
        { key: "turnaroundDays", label: "Average time to complete (days)" },
        { key: "revenue", label: "Billed to clients" },
        { key: "margin", label: "Money left" },
        { key: "avgMarginPerJob", label: "Money left per completed job" },
        { key: "topTechnician", label: "Technician with most jobs" },
      ], {
        about: about("Device types", { period: month.label, currency }),
        totals: {
          totalJobs: sum(all.map((s) => s.total)),
          openJobs: sum(all.map((s) => s.open)),
          completedJobs: sum(all.map((s) => s.completed)),
          deliveredJobs: sum(all.map((s) => s.delivered)),
          closedJobs: sum(all.map((s) => s.closed)),
          externalJobs: sum(all.map((s) => s.external)),
          inHouseJobs: sum(all.map((s) => s.inHouse)),
          revenue: csvMoney(sum(all.map((s) => s.revenue))),
          margin: csvMoney(sum(all.map((s) => s.margin))),
        },
      }),
      `device-performance-${month.label}.csv`,
    );
  }

  // ── POS Sales ──────────────────────────────────────────────────────────────
  if (type === "pos-sales") {
    const month = parseMonth(req.nextUrl.searchParams.get("month"), zone);
    const sales = await prisma.sale.findMany({
      where: { orgId, ...branch, status: "PAID", paidAt: { gte: month.start, lte: month.end } },
      select: {
        saleNumber: true, name: true, paidAt: true, subtotal: true, vatAmount: true, totalAmount: true, discountAmount: true, currency: true,
        client: { select: { fullName: true, organization: true } },
        branch: { select: { name: true } },
        items: { select: { quantity: true } },
        payments: { where: INCOMING_PAYMENT, select: { method: true } },
        createdBy: { select: { name: true } },
      },
      orderBy: { paidAt: "asc" },
    });
    const rows = sales.map((s) => ({
      saleNumber: s.saleNumber,
      paidAt: csvDateTime(s.paidAt, zone),
      client: clientDisplayName(s.client, s.name?.trim() || "Walk-in"),
      items: sum(s.items.map((item) => item.quantity)),
      currency: normalizeCurrency(s.currency, currency),
      subtotal: csvMoney(s.subtotal),
      discountAmount: csvMoney(s.discountAmount),
      vatAmount: csvMoney(s.vatAmount),
      totalAmount: csvMoney(s.totalAmount),
      methods: methodsOf(s.payments),
      createdBy: s.createdBy?.name ?? "",
      branch: s.branch?.name ?? "",
    }));
    const single = oneCurrency(rows);
    return csvResponse(
      toCsv(rows, [
        { key: "saleNumber", label: "Sale number" },
        { key: "paidAt", label: "Paid" },
        { key: "client", label: "Client" },
        { key: "items", label: "Number of items" },
        { key: "currency", label: "Currency" },
        { key: "subtotal", label: "Subtotal" },
        { key: "discountAmount", label: "Discount" },
        { key: "vatAmount", label: "VAT" },
        { key: "totalAmount", label: "Total" },
        { key: "methods", label: "Payment method" },
        { key: "createdBy", label: "Sold by" },
        { key: "branch", label: "Branch" },
      ], {
        about: [...about("Shop sales", { period: month.label }), ...mixedNote(single, rows.length)],
        ...(single ? {
          totals: {
            items: sum(rows.map((r) => r.items)),
            subtotal: csvMoney(sum(sales.map((s) => s.subtotal))),
            discountAmount: csvMoney(sum(sales.map((s) => s.discountAmount))),
            vatAmount: csvMoney(sum(sales.map((s) => s.vatAmount))),
            totalAmount: csvMoney(sum(sales.map((s) => s.totalAmount))),
          },
        } : {}),
      }),
      `pos-sales-${month.label}.csv`,
    );
  }

  // ── Invoices ───────────────────────────────────────────────────────────────
  if (type === "invoices") {
    const month = parseMonth(req.nextUrl.searchParams.get("month"), zone);
    const invoices = await prisma.invoice.findMany({
      where: { orgId, ...branch, issuedAt: { gte: month.start, lte: month.end } },
      include: {
        client: true,
        creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT },
        job: { select: { jobNumber: true } },
        lines: { select: { taxAmount: true } },
        payments: { where: INCOMING_PAYMENT, select: { method: true } },
        createdBy: { select: { name: true } },
        salesPerson: { select: { name: true } },
        branch: { select: { name: true } },
      },
      orderBy: { issuedAt: "asc" },
    });
    const figures = invoices.map((inv) => {
      // Every amount on the row is in the invoice's own currency. paidAmount is
      // stored in base, so use the converted net paid from documentOwed.
      const owed = documentOwed(inv, currency);
      // VAT is what the lines carry; the subtotal is the rest of the total, so
      // the three always add up.
      const vat = sum(inv.lines.map((line) => line.taxAmount));
      // A void or draft invoice owes nothing and adds nothing to the totals
      // (finding 92); its row still shows what it was.
      const counts = inv.status !== "VOID" && inv.status !== "DRAFT";
      return { counts, subtotal: inv.totalAmount - vat, vat, total: inv.totalAmount, paid: owed.netPaid, credited: owed.credited, balance: counts ? owed.doc.owed : 0 };
    });
    const counted = figures.filter((f) => f.counts);
    const rows = invoices.map((inv, i) => {
      const f = figures[i];
      return {
        invoiceNumber: inv.invoiceNumber,
        invoiceType: csvWords(inv.invoiceType),
        client: clientDisplayName(inv.client, inv.customerName?.trim() || ""),
        clientPhone: inv.client?.phone ?? "",
        jobNumber: inv.job?.jobNumber ?? "",
        subject: inv.subject ?? "",
        status: csvWords(inv.status),
        issuedAt: csvDate(inv.issuedAt, zone),
        dueAt: csvDate(inv.dueDate, zone),
        paidAt: csvDate(inv.paidAt, zone),
        currency: normalizeCurrency(inv.currency, currency),
        subtotal: csvMoney(f.subtotal),
        vat: csvMoney(f.vat),
        totalAmount: csvMoney(f.total),
        paidAmount: csvMoney(f.paid),
        credited: csvMoney(f.credited),
        balance: csvMoney(f.balance),
        methods: methodsOf(inv.payments),
        createdBy: inv.createdBy?.name ?? "",
        salesPerson: inv.salesPerson?.name ?? inv.createdBy?.name ?? "",
        branch: inv.branch?.name ?? "",
      };
    });
    const single = oneCurrency(rows);
    return csvResponse(
      toCsv(rows, [
        { key: "invoiceNumber", label: "Invoice number" },
        { key: "invoiceType", label: "Invoice type" },
        { key: "client", label: "Client" },
        { key: "clientPhone", label: "Client phone" },
        { key: "jobNumber", label: "Job number" },
        { key: "subject", label: "Subject" },
        { key: "status", label: "Status" },
        { key: "issuedAt", label: "Issued" },
        { key: "dueAt", label: "Due" },
        { key: "paidAt", label: "Paid on" },
        { key: "currency", label: "Currency" },
        { key: "subtotal", label: "Subtotal" },
        { key: "vat", label: "VAT" },
        { key: "totalAmount", label: "Total" },
        { key: "paidAmount", label: "Paid" },
        { key: "credited", label: "Credited" },
        { key: "balance", label: "Balance" },
        { key: "methods", label: "Payment method" },
        { key: "createdBy", label: "Created by" },
        { key: "salesPerson", label: "Salesperson" },
        { key: "branch", label: "Branch" },
      ], {
        about: [...about("Invoices", { period: month.label }), ...mixedNote(single, rows.length)],
        ...(single ? {
          totals: {
            subtotal: csvMoney(sum(counted.map((f) => f.subtotal))),
            vat: csvMoney(sum(counted.map((f) => f.vat))),
            totalAmount: csvMoney(sum(counted.map((f) => f.total))),
            paidAmount: csvMoney(sum(counted.map((f) => f.paid))),
            credited: csvMoney(sum(counted.map((f) => f.credited))),
            balance: csvMoney(sum(counted.map((f) => f.balance))),
          },
        } : {}),
      }),
      `invoices-${month.label}.csv`,
    );
  }

  // ── Expenses ───────────────────────────────────────────────────────────────
  if (type === "expenses") {
    const month = parseMonth(req.nextUrl.searchParams.get("month"), zone);
    const expenses = await prisma.expense.findMany({
      where: { AND: [expenseExportWhere(orgId, month), expenseScope(user)], ...branch },
      include: { createdBy: true, supplier: true, branch: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    });
    // A paid expense is paid in full, whatever part payments were recorded on
    // the way; an unpaid one has paid what its part payments add up to.
    const paidOf = (e: (typeof expenses)[number]) => (e.paidAt ? e.amount : Math.min(e.amount, Math.max(0, e.paidAmount)));
    const rows = expenses.map((e) => ({
      expenseNumber: e.expenseNumber,
      category: csvWords(e.category),
      description: e.description,
      supplier: e.supplier?.name ?? "",
      payee: e.payee ?? e.supplier?.name ?? "",
      tin: e.payeeTin ?? e.supplier?.tin ?? "",
      status: expenseExportStatus(e) === "Unpaid" && e.paidAmount > 0 ? "Part paid" : expenseExportStatus(e),
      recordedAt: csvDate(e.createdAt, zone),
      dueAt: csvDate(e.dueAt, zone),
      paidAt: csvDate(e.paidAt, zone),
      currency: normalizeCurrency(e.currency, currency),
      amount: csvMoney(e.amount),
      vat: csvMoney(e.taxAmount),
      withheld: csvMoney(e.withholdingAmount),
      paidSoFar: csvMoney(paidOf(e)),
      stillOwed: csvMoney(e.amount - paidOf(e)),
      method: csvWords(e.method),
      reference: e.reference ?? "",
      createdBy: e.createdBy?.name ?? "",
      branch: e.branch?.name ?? "",
    }));
    const single = oneCurrency(rows);
    return csvResponse(
      toCsv(rows, [
        { key: "expenseNumber", label: "Expense number" },
        { key: "category", label: "Category" },
        { key: "description", label: "Description" },
        { key: "supplier", label: "Supplier" },
        { key: "payee", label: "Paid to" },
        { key: "tin", label: "TIN" },
        { key: "status", label: "Status" },
        { key: "recordedAt", label: "Recorded" },
        { key: "dueAt", label: "Due" },
        { key: "paidAt", label: "Paid on" },
        { key: "currency", label: "Currency" },
        { key: "amount", label: "Amount" },
        { key: "vat", label: "VAT" },
        { key: "withheld", label: "Tax withheld" },
        { key: "paidSoFar", label: "Paid so far" },
        { key: "stillOwed", label: "Still owed" },
        { key: "method", label: "Payment method" },
        { key: "reference", label: "Reference" },
        { key: "createdBy", label: "Recorded by" },
        { key: "branch", label: "Branch" },
      ], {
        about: [
          ...about("Expenses", { period: month.label }),
          ["Covers", "Expenses paid in the period, and expenses recorded in it that are not yet paid"],
          ...mixedNote(single, rows.length),
        ],
        ...(single ? {
          totals: {
            amount: csvMoney(sum(expenses.map((e) => e.amount))),
            vat: csvMoney(sum(expenses.map((e) => e.taxAmount))),
            withheld: csvMoney(sum(expenses.map((e) => e.withholdingAmount))),
            paidSoFar: csvMoney(sum(expenses.map(paidOf))),
            stillOwed: csvMoney(sum(expenses.map((e) => e.amount - paidOf(e)))),
          },
        } : {}),
      }),
      `expenses-${month.label}.csv`,
    );
  }

  // ── Inventory Stock ────────────────────────────────────────────────────────
  if (type === "inventory-stock") {
    const parts = await prisma.part.findMany({
      where: { orgId, isActive: true },
      orderBy: { name: "asc" },
    });
    const rows = parts.map((p) => ({
      sku: p.sku,
      name: p.name,
      manufacturer: p.manufacturer ?? "",
      category: p.category ?? "",
      baseUom: p.baseUom ?? "",
      qtyOnHand: p.qtyOnHand,
      reorderLevel: p.reorderLevel,
      stockStatus: p.qtyOnHand <= 0 ? "Out of stock" : p.qtyOnHand <= p.reorderLevel ? "Low stock" : "In stock",
      unitCost: csvMoney(p.unitCost),
      sellingPrice: csvMoney(p.sellingPrice),
      totalValue: p.unitCost != null ? csvMoney(p.qtyOnHand * p.unitCost) : "",
      saleUom: p.saleUom ?? "",
      saleUomFactor: p.saleUomFactor ?? "",
      purchaseUom: p.purchaseUom ?? "",
      purchaseUomFactor: p.purchaseUomFactor ?? "",
    }));
    return csvResponse(
      toCsv(rows, [
        { key: "sku", label: "Item code" },
        { key: "name", label: "Item" },
        { key: "manufacturer", label: "Manufacturer" },
        { key: "category", label: "Category" },
        { key: "baseUom", label: "Unit" },
        { key: "qtyOnHand", label: "Quantity on hand" },
        { key: "reorderLevel", label: "Reorder level" },
        { key: "stockStatus", label: "Stock status" },
        { key: "unitCost", label: "Unit cost" },
        { key: "sellingPrice", label: "Selling price" },
        { key: "totalValue", label: "Value on hand" },
        { key: "saleUom", label: "Selling unit" },
        { key: "saleUomFactor", label: "Units in a selling unit" },
        { key: "purchaseUom", label: "Buying unit" },
        { key: "purchaseUomFactor", label: "Units in a buying unit" },
      ], {
        about: about("Stock levels", { currency, wholeBusiness: true }),
        totals: { totalValue: csvMoney(sum(parts.map((p) => (p.unitCost != null ? p.qtyOnHand * p.unitCost : 0)))) },
      }),
      `inventory-stock-${today}.csv`,
    );
  }

  // ── Leads ──────────────────────────────────────────────────────────────────
  if (type === "leads") {
    const leads = await prisma.lead.findMany({
      // Someone who sees only their own leads on the page gets only those here.
      where: { orgId, ...branch, ...(!can.viewAllSales(user) ? { OR: [{ assignedToId: user.id }, { createdById: user.id }] } : {}) },
      include: {
        assignedTo: true,
        // The last thing anyone recorded: what Interest is worked out from.
        activities: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    const rows = leads.map((l) => {
      const lastTouchAt = l.activities[0]?.createdAt ?? l.createdAt;
      return {
        leadName: l.fullName,
        organization: l.organization ?? "",
        email: l.email ?? "",
        phone: l.phone,
        status: csvWords(l.status),
        interest: leadTemperature(leadScore({ status: l.status, estimatedValue: l.estimatedValue, lastTouchAt, followUpAt: l.followUpAt }, now)),
        source: csvWords(l.source),
        estimatedValue: csvMoney(l.estimatedValue),
        assignedTo: l.assignedTo?.name ?? "",
        followUpAt: csvDate(l.followUpAt, zone),
        lastActivity: csvDate(lastTouchAt, zone),
        optedOut: l.campaignOptOutAt ? "Yes" : "No",
        createdAt: csvDate(l.createdAt, zone),
        updatedAt: csvDate(l.updatedAt, zone),
      };
    });
    return csvResponse(
      toCsv(rows, [
        { key: "leadName", label: "Name" },
        { key: "organization", label: "Organisation" },
        { key: "email", label: "Email" },
        { key: "phone", label: "Phone" },
        { key: "status", label: "Stage" },
        { key: "interest", label: "Interest" },
        { key: "source", label: "Source" },
        { key: "estimatedValue", label: "Expected value" },
        { key: "assignedTo", label: "Owner" },
        { key: "followUpAt", label: "Next follow-up" },
        { key: "lastActivity", label: "Last activity" },
        { key: "optedOut", label: "Opted out of campaigns" },
        { key: "createdAt", label: "Created" },
        { key: "updatedAt", label: "Last changed" },
      ], { about: about("Leads", { currency }) }),
      `leads-${today}.csv`,
    );
  }

  // ── Staff Sales Performance ────────────────────────────────────────────────
  if (type === "staff-sales") {
    const month = parseMonth(req.nextUrl.searchParams.get("month"), zone);
    // Revenue is money received in the month (lib/finance/staff-revenue.ts).
    const [received, targets] = await Promise.all([
      loadMoneyReceivedByStaff({ orgId, baseCurrency: currency, range: { start: month.start, end: month.end }, branchId: branch.branchId }),
      // A year is matched with its own target or its twelve monthly ones, as
      // on the Reports page (lib/targets/target-math.ts).
      prisma.salesTarget.findMany({
        where: {
          orgId,
          userId: { not: null },
          OR: [{ period: { in: targetPeriodKeys(month.label) } }, { periodLabel: { in: targetPeriodKeys(month.label) } }],
        },
        select: { userId: true, departmentId: true, branchId: true, metric: true, period: true, periodLabel: true, targetRevenue: true, targetValue: true },
      }),
    ]);
    const targetOf = revenueTargetsForPeriod(targets, month.label).byUser;
    const grand = sum(received.staff.map((s) => s.total));
    let targetSum = 0;
    const rows = received.staff.map((s) => {
      const target = targetOf.get(s.userId) ?? 0;
      if (target > 0) targetSum += target;
      return {
        name: s.name,
        repairRevenue: csvMoney(s.repairs),
        posRevenue: csvMoney(s.pos),
        invoiceRevenue: csvMoney(s.otherInvoices),
        totalRevenue: csvMoney(s.total),
        sharePct: grand > 0 ? percent(s.total, grand) : 0,
        target: target > 0 ? csvMoney(target) : "",
        // A plain number, like every other percentage: "85", not "85%".
        targetPct: target > 0 ? percentOfTarget(s.total, target) ?? "" : "",
      };
    });
    return csvResponse(
      toCsv(rows, [
        { key: "name", label: "Name" },
        { key: "repairRevenue", label: "From repairs" },
        { key: "posRevenue", label: "From shop sales" },
        { key: "invoiceRevenue", label: "From other invoices" },
        { key: "totalRevenue", label: "Total received" },
        { key: "sharePct", label: "Share of all received (%)" },
        { key: "target", label: "Target" },
        { key: "targetPct", label: "Of target (%)" },
      ], {
        // Money received comes from lib/finance/staff-revenue, which takes no
        // branch yet, so this file stays the whole business's (targets too,
        // to match it).
        about: about("Sales by person", { period: month.label, currency }),
        totals: {
          repairRevenue: csvMoney(sum(received.staff.map((s) => s.repairs))),
          posRevenue: csvMoney(sum(received.staff.map((s) => s.pos))),
          invoiceRevenue: csvMoney(sum(received.staff.map((s) => s.otherInvoices))),
          totalRevenue: csvMoney(grand),
          target: targetSum > 0 ? csvMoney(targetSum) : "",
        },
      }),
      `staff-sales-${month.label}.csv`,
    );
  }

  // ── Technician Performance (fallback) ──────────────────────────────────────
  // With `month`, the jobs received in that month or year, which is what the
  // Reports page's Team tab counts. Without it, every job, as before.
  const periodParam = req.nextUrl.searchParams.get("month");
  const techPeriod = periodParam ? parseMonth(periodParam, zone) : null;
  const jobs = await prisma.job.findMany({
    where: {
      orgId,
      ...branch,
      assignedToId: { not: null },
      ...(techPeriod ? { receivedAt: { gte: techPeriod.start, lte: techPeriod.end } } : {}),
    },
    select: { status: true, completedAt: true, receivedAt: true, assignedTo: { select: { id: true, name: true, role: true } } },
    orderBy: { receivedAt: "asc" },
  });

  const byTech = new Map<string, {
    name: string;
    role: string;
    assigned: number;
    completed: number;
    totalTurnaroundHours: number;
    completedWithTime: number;
  }>();

  for (const job of jobs) {
    if (!job.assignedTo) continue;
    const key = job.assignedTo.id;
    const bucket = byTech.get(key) ?? {
      name: job.assignedTo.name,
      role: job.assignedTo.role,
      assigned: 0,
      completed: 0,
      totalTurnaroundHours: 0,
      completedWithTime: 0,
    };

    bucket.assigned += 1;
    if (job.status === "COMPLETED") {
      bucket.completed += 1;
      if (job.completedAt) {
        bucket.totalTurnaroundHours +=
          (job.completedAt.getTime() - job.receivedAt.getTime()) / 36e5;
        bucket.completedWithTime += 1;
      }
    }

    byTech.set(key, bucket);
  }

  const techs = [...byTech.values()];
  const rows = techs.map((tech) => ({
    technician: tech.name,
    role: csvWords(tech.role),
    assignedJobs: tech.assigned,
    completedJobs: tech.completed,
    completionRatePct: tech.assigned > 0 ? percent(tech.completed, tech.assigned) : 0,
    ...turnaround(tech.completedWithTime > 0 ? tech.totalTurnaroundHours / tech.completedWithTime : null),
  }));

  return csvResponse(
    toCsv(rows, [
      { key: "technician", label: "Technician" },
      { key: "role", label: "Role" },
      { key: "assignedJobs", label: "Jobs given" },
      { key: "completedJobs", label: "Completed" },
      { key: "completionRatePct", label: "Completed (%)" },
      { key: "turnaroundHours", label: "Average time to complete (hours)" },
      { key: "turnaroundDays", label: "Average time to complete (days)" },
    ], {
      about: about("Work by each technician", { period: techPeriod?.label ?? "All time" }),
      totals: { assignedJobs: sum(techs.map((t) => t.assigned)), completedJobs: sum(techs.map((t) => t.completed)) },
    }),
    `technician-performance-${techPeriod?.label ?? today}.csv`,
  );
}

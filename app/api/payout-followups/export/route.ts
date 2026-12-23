import { NextRequest, NextResponse } from "next/server";
import { TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { CREDIT_NOTE_AMOUNT_SELECT, documentOwed } from "@/lib/commercial/amount-owed";

import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { can } from "@/lib/permissions";
import { resolveTechCost } from "@/lib/billing";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { clientDisplayName } from "@/lib/client-name";
import { icontains } from "@/lib/db/search";
import type { JobStatus, InvoiceStatus, SupplierBillStatus } from "@prisma/client";
import { csvDate, csvDateTime, csvMoney, csvResponse, csvWords, toCsv } from "@/lib/csv";
import { normalizeCurrency } from "@/lib/currency";
import { zoneOrDefault } from "@/lib/zoned-time";
import { apiModuleDenied } from "@/lib/module-access";
import { branchAbout, resolveBranchView } from "@/lib/reports/branch-view";
import { expenseScope } from "@/lib/finance/expense-scope";

export const dynamic = "force-dynamic";

const TERMINAL = ["READY_FOR_PICKUP", "COMPLETED", "DELIVERED"] as JobStatus[];
const UNPAID_BILL_STATUSES = ["POSTED", "PART_PAID"] as SupplierBillStatus[];
const MAX_ROWS = 2000;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** The one currency every row is in, or null when they differ: a total across currencies means nothing. */
function oneCurrency(rows: Array<{ currency: string }>): string | null {
  const currencies = new Set(rows.map((row) => row.currency));
  return currencies.size === 1 ? [...currencies][0] : null;
}

/**
 * At most MAX_ROWS rows of a list read one past the limit, and whether there
 * were more: a file cut short has to say so.
 */
function capped<T>(rows: T[]): { rows: T[]; cut: boolean } {
  return rows.length > MAX_ROWS ? { rows: rows.slice(0, MAX_ROWS), cut: true } : { rows, cut: false };
}

const bucketOf = (age: number) => (age <= 0 ? "current" : age <= 30 ? "d30" : age <= 60 ? "d60" : "d61");

export async function GET(request: NextRequest) {
  const { user, orgId, org } = await requireOrgSession();
  const moduleDenied = await apiModuleDenied(orgId, "JOBS");
  if (moduleDenied) return moduleDenied;
  const canSeeRepairs = can.approveInvoices(user) || can.reviewExternalBills(user);
  const canSeeInvoices = can.approveInvoices(user);
  const canSeeBills = can.approveInvoices(user) || can.runFinancialReports(user);
  const canSeeExpenses = can.viewBusinessMoney(user);
  if (!can.exportMoney(user) || (!canSeeRepairs && !canSeeInvoices && !canSeeBills && !canSeeExpenses)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const params = request.nextUrl.searchParams;
  const section = params.get("section") ?? "invoices";
  const q = (params.get("q") ?? "").trim() || undefined;
  const tech = (params.get("tech") ?? "").trim() || undefined;
  const bucket = (params.get("bucket") ?? "").trim() || undefined;
  const sort = (params.get("sort") ?? "").trim();
  const now = new Date();
  const zone = zoneOrDefault(org.timezone);
  const today = csvDate(now, zone);
  const date = (value: Date | null | undefined) => csvDate(value, zone);
  // ADR-012: the person's branch if they are limited to one, else the branch
  // picked with ?branch=<id> (checked against this business's branches).
  const branchView = await resolveBranchView(orgId, user, params.get("branch"));
  const branch = branchView.where;
  // What is true of the whole file, said once at its top.
  const about = (report: string, facts: { currency?: string | null; cut?: boolean; mixed?: boolean } = {}): Array<[string, string]> => [
    ["Business", org.name ?? ""],
    ...branchAbout(branchView),
    ["Report", report],
    ...(q ? [["Search", q] as [string, string]] : []),
    ...(facts.currency ? [["Currency", facts.currency] as [string, string]] : []),
    ...(facts.mixed ? [["Totals", "Not added up: the rows are in more than one currency"] as [string, string]] : []),
    ...(facts.cut ? [["Not everything", `Only the first ${MAX_ROWS} rows are in this file. Narrow the search to get the rest.`] as [string, string]] : []),
    ["Exported at", csvDateTime(now, zone)],
  ];

  if (section === "invoices" && canSeeInvoices) {
    const found = capped(await prisma.invoice.findMany({
      where: {
        orgId,
        ...branch,
        status: { in: ["ISSUED"] as InvoiceStatus[] },
        ...(q ? { OR: [{ invoiceNumber: icontains(q) }, { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } }, { subject: icontains(q) }] } : {}),
      },
      // The order the page is showing: newest, highest, or soonest due.
      orderBy:
        sort === "newest"
          ? [{ issuedAt: "desc" }]
          : sort === "highest"
            ? [{ totalAmount: "desc" }, { issuedAt: "desc" }]
            : [{ dueDate: "asc" }, { issuedAt: "desc" }],
      take: MAX_ROWS + 1,
      select: { invoiceNumber: true, invoiceType: true, subject: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, creditNotes: { select: CREDIT_NOTE_AMOUNT_SELECT }, dueDate: true, issuedAt: true, client: { select: { fullName: true, organization: true, phone: true } } },
    }));
    // Every amount on the row is in the invoice's own currency. paidAmount is
    // stored in the home currency, so the paid figure is the converted one.
    const figures = found.rows.map((r) => {
      const owed = documentOwed(r, org.baseCurrency);
      return { total: r.totalAmount, paid: owed.netPaid, balance: owed.doc.owed };
    });
    const rows = found.rows.map((r, i) => ({
      invoiceNumber: r.invoiceNumber,
      type: csvWords(r.invoiceType),
      client: clientDisplayName(r.client, ""),
      phone: r.client?.phone ?? "",
      subject: r.subject ?? "",
      currency: normalizeCurrency(r.currency, org.baseCurrency),
      total: csvMoney(figures[i].total),
      paid: csvMoney(figures[i].paid),
      balance: csvMoney(figures[i].balance),
      dueDate: date(r.dueDate),
      issuedAt: date(r.issuedAt),
    }));
    const single = oneCurrency(rows);
    return csvResponse(
      toCsv(rows, [
        { key: "invoiceNumber", label: "Invoice number" },
        { key: "type", label: "Invoice type" },
        { key: "client", label: "Client" },
        { key: "phone", label: "Client phone" },
        { key: "subject", label: "Subject" },
        { key: "currency", label: "Currency" },
        { key: "total", label: "Total" },
        { key: "paid", label: "Paid" },
        { key: "balance", label: "Balance" },
        { key: "dueDate", label: "Due" },
        { key: "issuedAt", label: "Issued" },
      ], {
        about: about("Invoices to collect", { cut: found.cut, mixed: !single && rows.length > 0 }),
        ...(single ? { totals: { total: csvMoney(sum(figures.map((f) => f.total))), paid: csvMoney(sum(figures.map((f) => f.paid))), balance: csvMoney(sum(figures.map((f) => f.balance))) } } : {}),
      }),
      `invoice-collections-${today}.csv`,
    );
  }

  if (section === "repairs" && canSeeRepairs) {
    const found = capped(await prisma.job.findMany({
      where: {
        orgId, ...branch, clientBill: { gt: 0 }, clientPaid: false, status: { in: TERMINAL }, invoice: { is: null },
        ...(q ? { OR: [{ jobNumber: icontains(q) }, { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } }] } : {}),
        ...(tech ? { assignedToId: tech } : {}),
      },
      orderBy:
        sort === "newest"
          ? [{ receivedAt: "desc" as const }, { updatedAt: "desc" as const }]
          : sort === "highest"
            ? [{ clientBill: "desc" as const }, { updatedAt: "desc" as const }]
            : [{ deliveredAt: "desc" as const }, { completedAt: "desc" as const }, { updatedAt: "desc" as const }],
      take: MAX_ROWS + 1,
      select: { jobNumber: true, status: true, clientBill: true, completedAt: true, deliveredAt: true, client: { select: { fullName: true, organization: true, phone: true } }, assignedTo: { select: { name: true } } },
    }));
    const rows = found.rows.map((r) => ({
      jobNumber: r.jobNumber,
      status: csvWords(r.status),
      client: clientDisplayName(r.client, ""),
      phone: r.client?.phone ?? "",
      technician: r.assignedTo?.name ?? "",
      clientBill: csvMoney(r.clientBill ?? 0),
      doneAt: date(r.deliveredAt ?? r.completedAt),
    }));
    return csvResponse(
      toCsv(rows, [
        { key: "jobNumber", label: "Job number" },
        { key: "status", label: "Status" },
        { key: "client", label: "Client" },
        { key: "phone", label: "Client phone" },
        { key: "technician", label: "Technician" },
        { key: "clientBill", label: "Billed to client" },
        { key: "doneAt", label: "Finished" },
      ], {
        about: about("Repairs to collect", { currency: org.baseCurrency, cut: found.cut }),
        totals: { clientBill: csvMoney(sum(found.rows.map((r) => r.clientBill ?? 0))) },
      }),
      `repair-collections-${today}.csv`,
    );
  }

  if (section === "bills" && canSeeBills) {
    const found = capped(await prisma.supplierBill.findMany({
      where: {
        orgId, ...branch, status: { in: UNPAID_BILL_STATUSES },
        ...(q ? { OR: [{ billNumber: icontains(q) }, { supplier: { name: icontains(q) } }] } : {}),
      },
      orderBy: [{ dueAt: "asc" }, { issuedAt: "desc" }],
      take: MAX_ROWS + 1,
      select: { billNumber: true, status: true, subtotal: true, taxAmount: true, totalAmount: true, paidAmount: true, currency: true, dueAt: true, issuedAt: true, supplier: { select: { name: true } } },
    }));
    const rows = found.rows.map((r) => ({
      billNumber: r.billNumber,
      supplier: r.supplier.name,
      status: csvWords(r.status),
      currency: normalizeCurrency(r.currency, org.baseCurrency),
      subtotal: csvMoney(r.subtotal),
      vat: csvMoney(r.taxAmount),
      total: csvMoney(r.totalAmount),
      paid: csvMoney(r.paidAmount),
      balance: csvMoney(r.totalAmount - r.paidAmount),
      dueDate: date(r.dueAt),
      issuedAt: date(r.issuedAt),
    }));
    const single = oneCurrency(rows);
    return csvResponse(
      toCsv(rows, [
        { key: "billNumber", label: "Bill number" },
        { key: "supplier", label: "Supplier" },
        { key: "status", label: "Status" },
        { key: "currency", label: "Currency" },
        { key: "subtotal", label: "Subtotal" },
        { key: "vat", label: "VAT" },
        { key: "total", label: "Total" },
        { key: "paid", label: "Paid" },
        { key: "balance", label: "Balance" },
        { key: "dueDate", label: "Due" },
        { key: "issuedAt", label: "Issued" },
      ], {
        about: about("Supplier bills to pay", { cut: found.cut, mixed: !single && rows.length > 0 }),
        ...(single ? {
          totals: {
            subtotal: csvMoney(sum(found.rows.map((r) => r.subtotal))),
            vat: csvMoney(sum(found.rows.map((r) => r.taxAmount))),
            total: csvMoney(sum(found.rows.map((r) => r.totalAmount))),
            paid: csvMoney(sum(found.rows.map((r) => r.paidAmount))),
            balance: csvMoney(sum(found.rows.map((r) => r.totalAmount - r.paidAmount))),
          },
        } : {}),
      }),
      `supplier-bills-payable-${today}.csv`,
    );
  }

  if (section === "tech" && canSeeRepairs) {
    const found = capped(await prisma.job.findMany({
      where: {
        orgId, ...branch, repairPath: "EXTERNAL", externalPaid: false, status: { in: [...TECH_COST_DUE_STATUSES] },
        ...(q ? { OR: [{ jobNumber: icontains(q) }, { assignedTo: { is: { name: icontains(q) } } }] } : {}),
        ...(tech ? { assignedToId: tech } : {}),
      },
      orderBy: [{ deliveredAt: "desc" }, { completedAt: "desc" }, { updatedAt: "desc" }],
      take: MAX_ROWS + 1,
      select: { id: true, jobNumber: true, status: true, externalTechFee: true, externalTechBill: true, completedAt: true, deliveredAt: true, assignedTo: { select: { name: true } } },
    }));
    const totals = await getTechnicianPayoutTotalsByJobIds(found.rows.map((j) => j.id), orgId);
    const figures = found.rows.map((r) => {
      const due = resolveTechCost(r.externalTechFee, r.externalTechBill);
      const paid = totals.get(r.id)?.paidAmount ?? 0;
      return { due, paid, remaining: Math.max(0, due - paid) };
    });
    const rows = found.rows.map((r, i) => ({
      jobNumber: r.jobNumber,
      technician: r.assignedTo?.name ?? "",
      status: csvWords(r.status),
      payoutDue: csvMoney(figures[i].due),
      paid: csvMoney(figures[i].paid),
      remaining: csvMoney(figures[i].remaining),
      doneAt: date(r.deliveredAt ?? r.completedAt),
    }));
    return csvResponse(
      toCsv(rows, [
        { key: "jobNumber", label: "Job number" },
        { key: "technician", label: "Technician" },
        { key: "status", label: "Job status" },
        { key: "payoutDue", label: "Technician fee" },
        { key: "paid", label: "Amount paid" },
        { key: "remaining", label: "Amount remaining" },
        { key: "doneAt", label: "Finished" },
      ], {
        about: about("Outside technician pay still owed", { currency: org.baseCurrency, cut: found.cut }),
        totals: {
          payoutDue: csvMoney(sum(figures.map((f) => f.due))),
          paid: csvMoney(sum(figures.map((f) => f.paid))),
          remaining: csvMoney(sum(figures.map((f) => f.remaining))),
        },
      }),
      `tech-payouts-pending-${today}.csv`,
    );
  }

  if (section === "payables" && (canSeeBills || canSeeRepairs || canSeeExpenses)) {
    const [allBills, allExpenses, allJobs] = await Promise.all([
      canSeeBills ? prisma.supplierBill.findMany({
        where: {
          orgId, ...branch, status: { in: UNPAID_BILL_STATUSES },
          ...(q ? { OR: [{ billNumber: icontains(q) }, { supplier: { name: icontains(q) } }] } : {}),
        },
        orderBy: [{ dueAt: "asc" }],
        take: MAX_ROWS + 1,
        select: { billNumber: true, status: true, totalAmount: true, paidAmount: true, currency: true, dueAt: true, supplier: { select: { name: true } } },
      }) : Promise.resolve([]),
      canSeeExpenses ? prisma.expense.findMany({
        where: {
          orgId, ...branch, ...expenseScope(user), paidAt: null, voidedAt: null,
          ...(q ? { OR: [{ description: icontains(q) }, { expenseNumber: icontains(q) }, { supplier: { name: icontains(q) } }] } : {}),
        },
        orderBy: { createdAt: "asc" },
        take: MAX_ROWS + 1,
        select: { expenseNumber: true, description: true, amount: true, paidAmount: true, currency: true, createdAt: true, dueAt: true, supplier: { select: { name: true } } },
      }) : Promise.resolve([]),
      canSeeRepairs ? prisma.job.findMany({
        where: {
          orgId, ...branch, repairPath: "EXTERNAL", externalPaid: false, status: { in: [...TECH_COST_DUE_STATUSES] },
          ...(q ? { OR: [{ jobNumber: icontains(q) }, { assignedTo: { is: { name: icontains(q) } } }] } : {}),
        },
        orderBy: [{ deliveredAt: "asc" }],
        take: MAX_ROWS + 1,
        select: { id: true, jobNumber: true, externalTechFee: true, externalTechBill: true, completedAt: true, deliveredAt: true, updatedAt: true, assignedTo: { select: { name: true } } },
      }) : Promise.resolve([]),
    ]);
    const { rows: bills, cut: billsCut } = capped(allBills);
    const { rows: expenses, cut: expensesCut } = capped(allExpenses);
    const { rows: jobs, cut: jobsCut } = capped(allJobs);
    const techTotals = await getTechnicianPayoutTotalsByJobIds(jobs.map((j) => j.id), orgId);
    const DAY = 86_400_000;
    const ageOf = (d: Date | null | undefined) => (d ? Math.max(0, Math.floor((now.getTime() - new Date(d).getTime()) / DAY)) : 0);
    const overdueOf = (d: Date | null | undefined) => {
      if (!d) return null;
      const diff = Math.floor((now.getTime() - new Date(d).getTime()) / DAY);
      return diff > 0 ? diff : null;
    };
    const owedFor = (days: number) => `Owed for ${days} ${days === 1 ? "day" : "days"}`;
    const overdueBy = (days: number) => `${days} ${days === 1 ? "day" : "days"} overdue`;
    // `age` and `due` order and group the rows as the page does; they are not columns.
    const all = [
      ...bills.map((b) => {
        const overdue = overdueOf(b.dueAt);
        return {
          age: overdue ?? 0, due: b.dueAt, owed: b.totalAmount - b.paidAmount,
          type: "Supplier bill", creditor: b.supplier.name, ref: b.billNumber, detail: csvWords(b.status),
          currency: normalizeCurrency(b.currency, org.baseCurrency), maturity: overdue != null ? overdueBy(overdue) : "Not yet due", dueDate: date(b.dueAt),
        };
      }),
      ...expenses.map((e) => {
        const overdue = overdueOf(e.dueAt);
        const age = overdue ?? ageOf(e.createdAt);
        return {
          age, due: e.dueAt, owed: Math.max(0, e.amount - e.paidAmount),
          type: "Expense", creditor: e.supplier?.name ?? "No supplier named", ref: e.expenseNumber, detail: e.paidAmount > 0 ? `${e.description} (part paid)` : e.description,
          currency: normalizeCurrency(e.currency, org.baseCurrency), maturity: overdue != null ? overdueBy(overdue) : owedFor(age), dueDate: date(e.dueAt),
        };
      }),
      ...jobs.map((j) => {
        const due = resolveTechCost(j.externalTechFee, j.externalTechBill);
        const paid = techTotals.get(j.id)?.paidAmount ?? 0;
        const age = ageOf(j.deliveredAt ?? j.completedAt ?? j.updatedAt);
        return {
          age, due: null as Date | null, owed: Math.max(0, due - paid),
          type: "Outside technician pay", creditor: j.assignedTo?.name ?? "Unassigned", ref: j.jobNumber, detail: "",
          // Technician fees are kept in the home currency.
          currency: org.baseCurrency, maturity: owedFor(age), dueDate: date(j.deliveredAt ?? j.completedAt),
        };
      }),
    ];
    const wanted = bucket && bucket !== "all" ? bucket : null;
    // Group by the same maturity rule as the page, then the order it is
    // showing: soonest due, highest, or (unless told) oldest first.
    const kept = (wanted ? all.filter((row) => bucketOf(row.age) === wanted) : all).sort((a, b) =>
      sort === "highest"
        ? b.owed - a.owed
        : sort === "due"
          ? (a.due?.getTime() ?? Number.MAX_SAFE_INTEGER) - (b.due?.getTime() ?? Number.MAX_SAFE_INTEGER) || b.age - a.age
          : b.age - a.age,
    );
    const rows = kept.map((row) => ({
      type: row.type, creditor: row.creditor, ref: row.ref, detail: row.detail,
      currency: row.currency, balance: csvMoney(row.owed), maturity: row.maturity, dueDate: row.dueDate,
    }));
    const single = oneCurrency(rows);
    return csvResponse(
      toCsv(rows, [
        { key: "type", label: "What is owed" },
        { key: "creditor", label: "Owed to" },
        { key: "ref", label: "Number" },
        { key: "detail", label: "Detail" },
        { key: "currency", label: "Currency" },
        { key: "balance", label: "Balance" },
        { key: "maturity", label: "How long owed" },
        { key: "dueDate", label: "Due" },
      ], {
        about: about("Everything owed to others", { cut: billsCut || expensesCut || jobsCut, mixed: !single && rows.length > 0 }),
        ...(single ? { totals: { balance: csvMoney(sum(kept.map((row) => row.owed))) } } : {}),
      }),
      `payables-${today}.csv`,
    );
  }

  return NextResponse.json({ error: "Unknown section" }, { status: 400 });
}

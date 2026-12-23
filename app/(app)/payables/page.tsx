// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import type { ReactNode } from "react";
import { loadScreenWords } from "@/lib/trades/screen-words";
import { TECH_COST_DUE_STATUSES } from "@/lib/finance/payables";
import { canFollow, pageAdmits } from "@/lib/nav/page-guards";
import { linkRef } from "@/lib/routing/short-ref";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Prisma, JobStatus, SupplierBillStatus } from "@prisma/client";

import { resolveTechCost } from "@/lib/billing";
import { formatMoneyCompact, rowToBase } from "@/lib/currency";
import { can } from "@/lib/permissions";
import { canOpenPage } from "@/lib/nav/page-access";
import { loadPayables } from "@/lib/finance/payables";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { PAYMENT_METHODS, formatPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DataTable } from "@/components/ui/DataTable";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { MenuActionLink, MenuSection, RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { enumLabel } from "@/lib/labels";
import { clientDisplayName } from "@/lib/client-name";
import { DocListToolbar } from "../documents/invoices/DocListToolbar";
import { FilterDisclosure, RelatedLinks, filterCtrl } from "../payout-followups/toolbar-parts";

import { icontains } from "@/lib/db/search";
import { peopleForFilter } from "@/lib/users/person-choices";
import {
  markExternalTechPaid,
  paySupplierBillAction,
  payExpenseAction,
  payBucketAction,
} from "../payout-followups/actions";
import { eatDateKey, formatEATDocDate } from "@/lib/date-eat";
import { docNo } from "@/lib/document-number-display";
import { expenseScope } from "@/lib/finance/expense-scope";
type SearchParams = {
  q?: string;
  tech?: string;
  page?: string;
  section?: string;
  bucket?: string;
  sort?: string;
  error?: string;
  saved?: string;
  branch?: string;
};

const PAGE_SIZE = 20;
// The one rule for when a technician's fee is owed (lib/finance/payables.ts).
const TERMINAL = [...TECH_COST_DUE_STATUSES] as JobStatus[];
const UNPAID_BILL_STATUSES = ["POSTED", "PART_PAID"] as SupplierBillStatus[];

function buildJobSearch(q?: string): Prisma.JobWhereInput {
  if (!q) return {};
  return {
    OR: [
      { jobNumber: icontains(q) },
      { client: { OR: [{ fullName: icontains(q) }, { organization: icontains(q) }] } },
      { assignedTo: { is: { name: icontains(q) } } },
    ],
  };
}

function buildBillSearch(q?: string): Prisma.SupplierBillWhereInput {
  if (!q) return {};
  return {
    OR: [
      { billNumber: icontains(q) },
      { supplier: { name: icontains(q) } },
    ],
  };
}

function daysOverdue(date: Date | null): number | null {
  if (!date) return null;
  const diff = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  return diff > 0 ? diff : null;
}

type CreditorRow =
  | { kind: "BILL"; id: string; creditor: string; ref: string; detail: string; balance: number; currency: string; ageDays: number; ageLabel: string; dueAt: Date | null; status: string }
  | { kind: "EXPENSE"; id: string; creditor: string; ref: string; detail: string; balance: number; currency: string; ageDays: number; ageLabel: string; createdAt: Date; category: string; method: string | null }
  | { kind: "TECH"; id: string; creditor: string; ref: string; detail: string; balance: number; currency: string; ageDays: number; ageLabel: string; jobNumber: string };

// Inline pay forms for a payables row: clear (or part-pay, for bills) without leaving the page.
function PayablesRowPay({ r, branch }: { r: CreditorRow; branch: string | null }) {
  const branchField = branch ? <input type="hidden" name="branch" value={branch} /> : null;
  if (r.kind === "BILL") {
    return (
      <form action={paySupplierBillAction} className="flex items-center gap-1.5">
        <input type="hidden" name="billId" value={r.id} />
        <input type="hidden" name="section" value="payables" />
        {branchField}
        <input name="amount" required type="number" min="0.01" step="0.01" max={r.balance} defaultValue={String(r.balance)} aria-label="Amount" className="h-8 w-20 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none focus:border-emerald-500/50" />
        <select aria-label="Payment method" name="method" defaultValue="CASH" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
          {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>)}
        </select>
        <SubmitButton bare pendingLabel="…" className="h-8 rounded-lg bg-emerald-600 px-2.5 text-[0.75rem] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60">Pay</SubmitButton>
      </form>
    );
  }
  if (r.kind === "EXPENSE") {
    return (
      <form action={payExpenseAction} className="flex items-center gap-1.5">
        <input type="hidden" name="expenseId" value={r.id} />
        {branchField}
        <input name="amount" required type="number" min="0.01" step="0.01" max={r.balance} defaultValue={String(r.balance)} aria-label="Amount" className="h-8 w-20 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none focus:border-emerald-500/50" />
        <input aria-label="Date paid" name="paidAt" type="date" defaultValue={eatDateKey()} required className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none" />
        <select aria-label="Payment method" name="method" defaultValue="CASH" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
          {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>)}
        </select>
        <SubmitButton bare pendingLabel="…" className="h-8 rounded-lg bg-emerald-600 px-2.5 text-[0.75rem] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60">Pay</SubmitButton>
      </form>
    );
  }
  return (
    <form action={markExternalTechPaid}>
      <input type="hidden" name="jobId" value={r.id} />
      <ConfirmSubmitButton
        message="Record this technician payout? This can't be undone."
        confirmLabel="Mark paid"
        className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--line)] px-2.5 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-emerald-500/50 hover:text-emerald-600 dark:hover:text-emerald-400">
        Mark paid
      </ConfirmSubmitButton>
    </form>
  );
}

export default async function PayablesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { user, orgId, org } = await requireOrgSession();
  const sw = await loadScreenWords(orgId);

  const canSeeRepairs = can.approveInvoices(user) || can.reviewExternalBills(user);
  const canSeeBills = can.approveInvoices(user) || can.runFinancialReports(user);
  const canSeeExpenses = can.viewAllExpenses(user) || can.viewBusinessMoney(user);
  // Paid here only by those the Expenses page lets in (owner, 2026-12-23).
  const canPayExpenses = pageAdmits("/finance/expenses", user);
  const canSeePayables = canSeeBills || canSeeRepairs || canSeeExpenses;
  const canBillPdf = can.manageInventory(user);
  const canJobCard = can.generateJobCards(user);

  if (!canOpenPage("/payables", user)) {
    redirect("/dashboard");
  }

  const filters = await searchParams;
  const page = Math.max(Number(filters.page ?? "1") || 1, 1);
  const currency = org.baseCurrency;
  const jobSearch = buildJobSearch(filters.q);
  const billSearch = buildBillSearch(filters.q);
  const techFilter = filters.tech ? { assignedToId: filters.tech } : {};
  // A staff member with a branch sees that branch's debts only (ADR-012):
  // each list by its own record's branch (job, supplier bill, expense).
  // Someone who sees every branch may narrow the page to one with ?branch=.
  const branchView = await resolveBranchView(orgId, user, filters.branch);
  const branch = branchView.where;

  // ── External tech payouts ─────────────────────────────────────────────────
  const techWhere: Prisma.JobWhereInput = {
    orgId,
    ...branch,
    repairPath: "EXTERNAL",
    externalPaid: false,
    status: { in: TERMINAL },
    ...jobSearch,
    ...techFilter,
  };

  // ── Supplier bills payable ────────────────────────────────────────────────
  const billWhere: Prisma.SupplierBillWhereInput = {
    orgId,
    ...branch,
    status: { in: UNPAID_BILL_STATUSES },
    ...billSearch,
  };

  const [
    techRows, techTotal,
    billRows, billTotal,
    technicians,
    // What is owed in base currency (unfiltered, for the header cards)
    owed,
  ] = await Promise.all([
    // External tech rows
    canSeeRepairs ? prisma.job.findMany({
      where: techWhere,
      orderBy: [{ deliveredAt: "desc" }, { completedAt: "desc" }, { updatedAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, jobNumber: true, status: true,
        clientBill: true, externalTechFee: true, externalTechBill: true,
        completedAt: true, deliveredAt: true,
        client: { select: { fullName: true, phone: true, organization: true } },
        assignedTo: { select: { id: true, name: true } },
      },
    }) : Promise.resolve([]),
    canSeeRepairs ? prisma.job.count({ where: techWhere }) : Promise.resolve(0),

    // Supplier bill rows
    canSeeBills ? prisma.supplierBill.findMany({
      where: billWhere,
      orderBy: [{ dueAt: "asc" }, { issuedAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, billNumber: true, status: true,
        totalAmount: true, paidAmount: true,
        dueAt: true, issuedAt: true,
        supplier: { select: { name: true } },
      },
    }) : Promise.resolve([]),
    canSeeBills ? prisma.supplierBill.count({ where: billWhere }) : Promise.resolve(0),

    // Technician filter options. A removed technician is left out unless
    // the list is already filtered by them (lib/users/person-choices.ts).
    prisma.user.findMany({
      where: { orgId, role: { in: ["TECHNICIAN_EXTERNAL", "TECHNICIAN_INTERNAL"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true, deletedAt: true },
    }).then((people) => peopleForFilter(people, filters.tech)),

    loadPayables(orgId, org.baseCurrency, undefined, branch.branchId ?? null, !can.viewSalaries(user)),
  ]);

  // Header figures, each shown only to those allowed to see that kind of debt.
  const billPayable = canSeeBills ? owed.bills.total : 0;
  const techPayoutDue = canSeeRepairs ? owed.technicians.total : 0;
  const expensePayable = canSeeExpenses ? owed.expenses.total : 0;
  const techPayoutTotals = await getTechnicianPayoutTotalsByJobIds(techRows.map((job) => job.id), orgId);

  function paidToTechnician(jobId: string) {
    return techPayoutTotals.get(jobId)?.paidAmount ?? 0;
  }

  function remainingTechnicianPayout(job: typeof techRows[number]) {
    return Math.max(0, resolveTechCost(job.externalTechFee, job.externalTechBill) - paidToTechnician(job.id));
  }

  // ── Payables union: every open debt in one list ──────────────────────────
  // Bills + unpaid expenses + tech dues, oldest 200 rows for the table;
  // header totals and creditor rollups use full-set aggregates.
  const baseCurrency = org.baseCurrency;
  const toBase = (amount: number, curr: string | null | undefined, rate: number | null | undefined) =>
    rowToBase({ amount, currency: curr ?? baseCurrency, exchangeRateToBase: rate ?? null }, baseCurrency);

  const expenseWhereBase = { orgId, ...branch, ...expenseScope(user), paidAt: null, voidedAt: null };
  const expenseSearch = filters.q
    ? { OR: [{ description: icontains(filters.q) }, { supplier: { name: icontains(filters.q) } }] }
    : {};
  const [
    payBillRows,
    payExpenseRows,
    payTechRows,
    billCreditorGroups,
    expenseCreditorGroups,
    expenseUnlinkedGroups,
    billSuppliers,
    expenseSuppliers,
  ] = await Promise.all([
    canSeeBills ? prisma.supplierBill.findMany({
      where: { orgId, ...branch, status: { in: UNPAID_BILL_STATUSES }, ...billSearch },
      orderBy: [{ dueAt: "asc" }, { issuedAt: "asc" }],
      take: 200,
      select: { id: true, billNumber: true, status: true, totalAmount: true, paidAmount: true, currency: true, exchangeRateToBase: true, dueAt: true, issuedAt: true, supplier: { select: { name: true } } },
    }) : Promise.resolve([]),
    canSeeExpenses ? prisma.expense.findMany({
      where: { ...expenseWhereBase, ...expenseSearch },
      orderBy: { createdAt: "asc" },
      take: 200,
      select: { id: true, expenseNumber: true, description: true, amount: true, paidAmount: true, currency: true, exchangeRateToBase: true, category: true, createdAt: true, dueAt: true, method: true, supplier: { select: { name: true } } },
    }) : Promise.resolve([]),
    canSeeRepairs ? prisma.job.findMany({
      where: { ...techWhere },
      orderBy: [{ deliveredAt: "asc" }, { completedAt: "asc" }, { updatedAt: "asc" }],
      take: 200,
      select: { id: true, jobNumber: true, status: true, externalTechFee: true, externalTechBill: true, completedAt: true, deliveredAt: true, updatedAt: true, assignedTo: { select: { id: true, name: true } } },
    }) : Promise.resolve([]),
    canSeeBills ? prisma.supplierBill.groupBy({
      by: ["supplierId", "currency", "exchangeRateToBase"],
      where: { orgId, ...branch, status: { in: UNPAID_BILL_STATUSES } },
      _sum: { totalAmount: true, paidAmount: true },
      _count: { id: true },
    }) : Promise.resolve([]),
    canSeeExpenses ? prisma.expense.groupBy({
      by: ["supplierId", "currency", "exchangeRateToBase"],
      where: { ...expenseWhereBase, supplierId: { not: null } },
      _sum: { amount: true, paidAmount: true },
      _count: { id: true },
    }) : Promise.resolve([]),
    canSeeExpenses ? prisma.expense.groupBy({
      by: ["currency", "exchangeRateToBase"],
      where: { ...expenseWhereBase, supplierId: null },
      _sum: { amount: true, paidAmount: true },
      _count: { id: true },
    }) : Promise.resolve([]),
    canSeeBills ? prisma.supplier.findMany({ where: { orgId }, select: { id: true, name: true } }) : Promise.resolve([]),
    canSeeExpenses ? prisma.supplier.findMany({ where: { orgId }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const payTechTotals = await getTechnicianPayoutTotalsByJobIds(payTechRows.map((j) => j.id), orgId);

  const DAY = 86_400_000;
  const ageOf = (d: Date | null | undefined) => (d ? Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / DAY)) : 0);
  const daysUntil = (d: Date | null | undefined) => (d ? Math.ceil((new Date(d).getTime() - Date.now()) / DAY) : null);

  const creditorRows: CreditorRow[] = [
    ...payBillRows.map((b): CreditorRow => {
      const balance = b.totalAmount - b.paidAmount;
      const overdue = daysOverdue(b.dueAt);
      const until = daysUntil(b.dueAt);
      return {
        kind: "BILL", id: b.id, creditor: b.supplier.name, ref: b.billNumber,
        detail: b.status === "PART_PAID" ? `Part paid ${formatMoneyCompact(b.paidAmount, currency)}` : "Posted",
        balance, currency: b.currency || baseCurrency,
        ageDays: overdue ?? 0,
        ageLabel: overdue != null ? `${overdue}d overdue` : until != null && until > 0 ? `Due in ${until}d` : b.dueAt ? "Due now" : "No due date",
        dueAt: b.dueAt, status: b.status,
      };
    }),
    ...payExpenseRows.map((e): CreditorRow => {
      // Maturity follows the due date when set, otherwise the time owed.
      const overdue = daysOverdue(e.dueAt);
      const until = daysUntil(e.dueAt);
      const balance = Math.max(0, e.amount - e.paidAmount);
      const age = overdue ?? ageOf(e.createdAt);
      return {
        kind: "EXPENSE", id: e.id, creditor: e.supplier?.name ?? "Unlinked payee", ref: e.expenseNumber,
        detail: e.paidAmount > 0 ? `${e.description} (part paid)` : e.description,
        balance, currency: e.currency || baseCurrency,
        ageDays: age,
        ageLabel: overdue != null ? `${overdue}d overdue` : until != null && until > 0 ? `Due in ${until}d` : age === 0 ? "Recorded today" : `${age}d owed`,
        createdAt: e.createdAt, category: e.category, method: e.method,
      };
    }),
    ...payTechRows.map((j): CreditorRow => {
      const paid = payTechTotals.get(j.id)?.paidAmount ?? 0;
      const remaining = Math.max(0, resolveTechCost(j.externalTechFee, j.externalTechBill) - paid);
      const since = j.deliveredAt ?? j.completedAt ?? j.updatedAt;
      const age = ageOf(since);
      return {
        kind: "TECH", id: j.id, creditor: j.assignedTo?.name ?? "Unassigned tech", ref: j.jobNumber,
        detail: paid > 0 ? `Part paid ${formatMoneyCompact(paid, currency)}` : `Job ${enumLabel(String(j.status)).toLowerCase()}`,
        balance: remaining, currency: baseCurrency,
        ageDays: age, ageLabel: age === 0 ? "Due now" : `${age}d owed`,
        jobNumber: j.jobNumber,
      };
    }),
  ].filter((r) => r.balance > 0);

  // Aging buckets mirror the invoice collections (current / 1–30 / 31–60 /
  // 61+). Bills age from their due date (not yet due, or no due date, is
  // Current); expenses and tech dues are payable immediately, so they age
  // from creation/completion.
  const bucketOf = (age: number) => (age <= 0 ? "current" : age <= 30 ? "d30" : age <= 60 ? "d60" : "d61");
  const bucketFilter = (["current", "d30", "d60", "d61"] as const).includes(filters.bucket as never) ? (filters.bucket as string) : "all";
  const bucketedRows = bucketFilter === "all" ? creditorRows : creditorRows.filter((r) => bucketOf(r.ageDays) === bucketFilter);
  // Oldest debts first — maturity order. Due-first floats dated bills up;
  // highest-first is a raw-balance queue (rows carry their own currency).
  const rowSort = filters.sort === "due" ? "due" : filters.sort === "highest" ? "highest" : "oldest";
  bucketedRows.sort((a, b) =>
    rowSort === "highest"
      ? b.balance - a.balance
      : rowSort === "due"
        ? (("dueAt" in a && a.dueAt?.getTime()) || Number.MAX_SAFE_INTEGER) - ((("dueAt" in b && b.dueAt?.getTime())) || Number.MAX_SAFE_INTEGER) || b.ageDays - a.ageDays
        : b.ageDays - a.ageDays,
  );

  // Creditor rollup over the FULL open sets (exact, not page-bound).
  const supplierNameById = new Map([...billSuppliers, ...expenseSuppliers].map((s) => [s.id, s.name] as const));
  const creditorTotals = new Map<string, { base: number; count: number }>();
  const addCreditor = (name: string, base: number, count: number | undefined) => {
    if (!(base > 0)) return;
    const prev = creditorTotals.get(name) ?? { base: 0, count: 0 };
    creditorTotals.set(name, { base: prev.base + base, count: prev.count + (count ?? 0) });
  };
  for (const g of billCreditorGroups) {
    addCreditor(
      supplierNameById.get(g.supplierId ?? "") ?? "Unknown supplier",
      toBase((g._sum.totalAmount ?? 0) - (g._sum.paidAmount ?? 0), g.currency, g.exchangeRateToBase),
      g._count.id,
    );
  }
  // Expenses owe their amount less what has been paid, like the rows above.
  const expenseOwed = (g: { _sum: { amount: number | null; paidAmount: number | null } }) =>
    Math.max(0, (g._sum.amount ?? 0) - (g._sum.paidAmount ?? 0));
  for (const g of expenseCreditorGroups) {
    addCreditor(supplierNameById.get(g.supplierId ?? "") ?? "Unknown supplier", toBase(expenseOwed(g), g.currency, g.exchangeRateToBase), g._count.id);
  }
  let unlinkedBase = 0;
  let unlinkedCount = 0;
  for (const g of expenseUnlinkedGroups) {
    unlinkedBase += toBase(expenseOwed(g), g.currency, g.exchangeRateToBase);
    unlinkedCount += g._count.id;
  }
  if (unlinkedCount > 0) {
    addCreditor("Unlinked payees", unlinkedBase, unlinkedCount);
  }
  const topCreditors = [...creditorTotals.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.base - a.base)
    .slice(0, 10);

  // Pagination and links keep the active section + filters (not one-off messages).
  const preserved = Object.fromEntries(
    Object.entries(filters).filter(([k, v]) => !["page", "error", "saved", "branch"].includes(k) && typeof v === "string" && v.length > 0),
  ) as Record<string, string>;
  if (branchView.picked) preserved.branch = branchView.picked;

  // Shell view: only the active section's list renders.
  const sectionTabs = [
    { key: "payables", label: "Everything", count: bucketedRows.length, allowed: canSeePayables },
    { key: "bills", label: "Supplier bills", count: billTotal, allowed: canSeeBills },
    { key: "tech", label: `${sw.Worker} payouts`, count: techTotal, allowed: canSeeRepairs },
  ].filter((t) => t.allowed);
  const requestedSection = filters.section ?? "";
  const activeTab = sectionTabs.some((t) => t.key === requestedSection) ? requestedSection : (sectionTabs[0]?.key ?? "payables");
  function tabHref(key: string) {
    const p = new URLSearchParams();
    if (filters.q) p.set("q", filters.q);
    if (filters.tech) p.set("tech", filters.tech);
    if (filters.bucket) p.set("bucket", filters.bucket);
    if (filters.sort) p.set("sort", filters.sort);
    if (branchView.picked) p.set("branch", branchView.picked);
    p.set("section", key);
    return `/payables?${p.toString()}`;
  }

  // Paginate only the active section (each list has its own row count).
  const activeSectionCount = activeTab === "bills" ? billTotal : activeTab === "payables" ? bucketedRows.length : techTotal;
  // CSV export of the active list, honouring the same search + bucket filters.
  const exportHref = (() => {
    const p = new URLSearchParams();
    p.set("section", activeTab);
    if (filters.q) p.set("q", filters.q);
    if (filters.tech) p.set("tech", filters.tech);
    if (filters.bucket) p.set("bucket", filters.bucket);
    if (filters.sort) p.set("sort", filters.sort);
    if (branchView.picked) p.set("branch", branchView.picked);
    return `/api/payout-followups/export?${p.toString()}`;
  })();
  const pagination = {
    page,
    pageSize: PAGE_SIZE,
    total: activeSectionCount,
    hrefForPage: (n: number) => `/payables?${new URLSearchParams({ ...preserved, section: activeTab, page: String(n) }).toString()}`,
  };

  const totalPayable = billPayable + techPayoutDue + expensePayable;
  // Payables rows honor the shared pager like every other tab.
  const pagedPayablesRows = bucketedRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const clearSearchHref = (() => {
    const p = new URLSearchParams(preserved);
    p.delete("q");
    p.set("section", activeTab);
    return `/payables?${p.toString()}`;
  })();
  const filtersActive = Boolean(filters.tech) || rowSort !== "oldest" || bucketFilter !== "all";
  const kindLabel = (r: CreditorRow) => (r.kind === "BILL" ? "Supplier bill" : r.kind === "EXPENSE" ? "Expense" : `${sw.Worker} payout`);
  const maturityTone = (r: CreditorRow) =>
    r.ageDays > 60 || r.ageLabel.includes("overdue") ? "danger" : r.ageDays > 30 ? "warning" : "neutral";
  // Where a row in the full list opens: the bill, the job, or the unpaid expenses.
  const rowHref = (r: CreditorRow) =>
    r.kind === "BILL"
      ? `/inventory/supplier-bills/${r.id}`
      : r.kind === "TECH"
        ? `/jobs/${r.id}?tab=financials&returnTo=/payables&returnLabel=Payables`
        : "/finance/expenses?status=unpaid";

  // One menu for a payables row: the pay form, then the links.
  const payablesMenu = (r: CreditorRow, withTechPay: boolean) => (
    <RowActionsMenu label={`Actions for ${docNo(r.ref)}`}>
      {(r.kind === "EXPENSE" ? canPayExpenses : r.kind !== "TECH" || withTechPay) ? (
        <>
          <MenuSection label={r.kind === "BILL" ? "Pay this bill" : r.kind === "EXPENSE" ? "Pay this expense" : `Pay the ${sw.worker}`} />
          <div className="px-3 pb-2 [&_form]:flex-wrap">
            <PayablesRowPay r={r} branch={branchView.picked} />
          </div>
          <MenuSection label="More" />
        </>
      ) : null}
      {r.kind === "BILL" ? (
        <>
          {canFollow("/inventory/supplier-bills", user) ? <MenuActionLink href={`/inventory/supplier-bills/${r.id}`} icon="open">Open</MenuActionLink> : null}
          {canBillPdf ? <MenuActionLink href={`/api/procurement/documents/supplier-bill/${r.id}`} external icon="download">Print</MenuActionLink> : null}
        </>
      ) : r.kind === "TECH" ? (
        <>
          <MenuActionLink href={`/jobs/${r.id}?tab=financials&returnTo=/payables&returnLabel=Payables`} icon="open">Open</MenuActionLink>
          {canJobCard ? <MenuActionLink href={`/api/jobs/${r.id}/job-card?download=1`} external icon="job">Download job card</MenuActionLink> : null}
        </>
      ) : canFollow("/finance/expenses", user) ? (
        <MenuActionLink href="/finance/expenses?status=unpaid" icon="open">Open expenses</MenuActionLink>
      ) : null}
    </RowActionsMenu>
  );

  const billMenu = (bill: (typeof billRows)[number]) => {
    const balance = bill.totalAmount - bill.paidAmount;
    return (
      <RowActionsMenu label={`Actions for ${bill.billNumber}`}>
        <MenuSection label="Pay this bill" />
        <form action={paySupplierBillAction} className="flex flex-wrap items-center gap-1.5 px-3 pb-2">
          <input type="hidden" name="billId" value={bill.id} />
          <input type="hidden" name="section" value="bills" />
          {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
          <input name="amount" required type="number" min="0.01" step="0.01" max={balance} defaultValue={String(balance)} aria-label="Amount" className="h-8 w-24 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none focus:border-emerald-500/50" />
          <select name="method" defaultValue="CASH" aria-label="Payment method" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>)}
          </select>
          <SubmitButton bare pendingLabel="…" className="h-8 rounded-lg bg-emerald-600 px-2.5 text-[0.75rem] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60">Pay</SubmitButton>
        </form>
        <MenuSection label="More" />
        <MenuActionLink href={`/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`} icon="open">Open</MenuActionLink>
        {canBillPdf ? <MenuActionLink href={`/api/procurement/documents/supplier-bill/${bill.id}`} external icon="download">Print</MenuActionLink> : null}
      </RowActionsMenu>
    );
  };

  const techJobHref = (id: string) => `/jobs/${id}?tab=financials&returnTo=/payables&returnLabel=Payables`;
  const techMarkPaid = (job: (typeof techRows)[number], quiet: boolean) => (
    <form action={markExternalTechPaid}>
      <input type="hidden" name="jobId" value={job.id} />
      <ConfirmSubmitButton
        message={`Record a payout of ${formatMoneyCompact(remainingTechnicianPayout(job), currency)} to this technician? This can't be undone.`}
        confirmLabel="Mark paid"
        className={quiet
          ? "inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--line)] px-2.5 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-emerald-500/50 hover:text-emerald-600 dark:hover:text-emerald-400"
          : "w-full rounded-lg px-3 py-2 text-left text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--panel-strong)]"}
      >
        Mark paid
      </ConfirmSubmitButton>
    </form>
  );
  const techMenu = (job: (typeof techRows)[number], withPay: boolean) => (
    <RowActionsMenu label={`Actions for ${job.jobNumber}`}>
      {withPay ? techMarkPaid(job, false) : null}
      <MenuActionLink href={techJobHref(job.id)} icon="open">Open</MenuActionLink>
      {canJobCard ? <MenuActionLink href={`/api/jobs/${job.id}/job-card?download=1`} external icon="job">Download job card</MenuActionLink> : null}
    </RowActionsMenu>
  );

  const quietButton =
    "rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  const inViewTotal = formatMoneyCompact(bucketedRows.reduce((s, r) => s + toBase(r.balance, r.currency, null), 0), currency);

  // Technician, age and order live behind one quiet Filters button.
  const filterPanel = (
    <FilterDisclosure active={filtersActive}>
      <form method="GET" action="/payables" className="space-y-2">
        <input type="hidden" name="section" value={activeTab} />
        {filters.q ? <input type="hidden" name="q" value={filters.q} /> : null}
        {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
        {canSeeRepairs ? (
          <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
            Technician
            <select name="tech" defaultValue={filters.tech} className={`mt-1 ${filterCtrl}`}>
              <option value="">All {sw.workers}</option>
              {technicians.map((tech) => (
                <option key={tech.id} value={tech.id}>{tech.name}</option>
              ))}
            </select>
          </label>
        ) : null}
        {/* Age narrows the Everything list only; other tabs carry it along. */}
        {activeTab === "payables" && canSeePayables ? (
          <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
            How long it has been owed
            <select name="bucket" defaultValue={bucketFilter === "all" ? "" : bucketFilter} className={`mt-1 ${filterCtrl}`}>
              <option value="">Any age</option>
              <option value="current">Not late yet</option>
              <option value="d30">1 to 30 days</option>
              <option value="d60">31 to 60 days</option>
              <option value="d61">61 days or more</option>
            </select>
          </label>
        ) : filters.bucket ? (
          <input type="hidden" name="bucket" value={filters.bucket} />
        ) : null}
        <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
          Order
          <select name="sort" defaultValue={rowSort} className={`mt-1 ${filterCtrl}`}>
            <option value="oldest">Oldest first</option>
            <option value="due">Due first</option>
            <option value="highest">Highest first</option>
          </select>
        </label>
        <div className="flex items-center gap-2 pt-1">
          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem]">Apply</SubmitButton>
          <Link href={`/payables?section=${activeTab}${branchQuery(branchView)}`} className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
        </div>
      </form>
    </FilterDisclosure>
  );
  const exportLink = can.exportMoney(user) ? <a href={exportHref} className={quietButton} title="Download this list as a spreadsheet file">Export</a> : null;
  // Entering a bill needs the same right as the page it opens.
  const canAddBill = canSeeBills && canBillPdf;

  return (
    <section className="space-y-4 pb-24 lg:pb-8">
      <FormErrorBanner message={filters.error} />
      {filters.saved ? (
        <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
          {filters.saved}
        </p>
      ) : null}

      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}

      <StatCards
        cards={[
          ...(canSeePayables ? [{
            label: "You owe",
            value: formatMoneyCompact(totalPayable, currency),
            sub: totalPayable > 0 ? `Bills, ${sw.worker} payouts and unpaid expenses` : "Nothing owed, all settled",
            muted: totalPayable === 0,
          }] : []),
          ...(canSeeBills ? [{
            label: "Supplier bills",
            value: formatMoneyCompact(billPayable, currency),
            sub: `${owed.bills.count} bill${owed.bills.count !== 1 ? "s" : ""} to pay`,
            muted: billPayable === 0,
          }] : []),
          ...(canSeeRepairs ? [{
            label: `${sw.Worker} payouts`,
            value: formatMoneyCompact(techPayoutDue, currency),
            sub: `${owed.technicians.count} payout${owed.technicians.count !== 1 ? "s" : ""} to make`,
            muted: techPayoutDue === 0,
          }] : []),
          ...(canSeeExpenses ? [{
            label: "Unpaid expenses",
            value: formatMoneyCompact(expensePayable, currency),
            sub: `${owed.expenses.count} expense${owed.expenses.count !== 1 ? "s" : ""} to pay`,
            muted: expensePayable === 0,
          }] : []),
        ]}
      />
      <p className="text-[0.75rem] text-[var(--ink-muted)] lg:hidden">
        {totalPayable > 0 ? `You owe ${formatMoneyCompact(totalPayable, currency)} in bills, technician payouts and unpaid expenses` : "Nothing owed, all settled"}
      </p>

      <DocListToolbar
        action="/payables"
        q={filters.q ?? ""}
        hidden={{ section: activeTab, tech: filters.tech ?? "", bucket: filters.bucket ?? "", sort: filters.sort ?? "", branch: branchView.picked ?? "" }}
        clearHref={clearSearchHref}
        label="Search what you owe"
        placeholder={`Search supplier, ${sw.worker}, job or bill number`}
        phonePlaceholder="Search what you owe"
        navLabel="Show"
        tabs={sectionTabs.map((t) => ({ key: t.key, label: t.label, href: tabHref(t.key), count: t.count, active: t.key === activeTab }))}
        extra={<>{filterPanel}{exportLink}</>}
        primary={canAddBill ? <Link href="/inventory/supplier-bills/new" className="btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold">New bill</Link> : null}
        phonePrimary={canAddBill ? <Link href="/inventory/supplier-bills/new" className="btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold">New bill</Link> : null}
        phoneExtra={<>{exportLink}{filterPanel}</>}
      />

      {/* Everything, one age group chosen: pay the whole group in one go, on
          the branch shown (the action checks the branch it is sent). */}
      {activeTab === "payables" && canSeePayables && bucketFilter !== "all" && bucketedRows.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3 py-2">
          <p className="text-[0.8125rem] text-[var(--ink-muted)]">
            <span className="font-semibold tabular-nums text-[var(--ink)]">{inViewTotal}</span> in this age group
          </p>
          <form action={payBucketAction} className="ml-auto flex items-center gap-1.5">
            <input type="hidden" name="bucket" value={bucketFilter} />
            {branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null}
            <select name="method" defaultValue="CASH" aria-label="Payment method" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>)}
            </select>
            <ConfirmSubmitButton
              message={`Pay all ${bucketedRows.length} item${bucketedRows.length !== 1 ? "s" : ""} in this age group? This moves real money and can't be undone.`}
              confirmLabel={`Pay ${bucketedRows.length}`}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-emerald-500/50 hover:text-emerald-600 dark:hover:text-emerald-400"
            >
              Pay all {bucketedRows.length}
            </ConfirmSubmitButton>
          </form>
        </div>
      ) : null}

      {/* ── Supplier bills ─────────────────────────────────────────────────── */}
      {activeTab === "bills" && canSeeBills && (
        <DataTable stickyHeader
          rows={billRows}
          getRowKey={(bill) => bill.id}
          empty={filters.q ? "No bills match this search." : "No supplier bills to pay. All settled."}
          pagination={pagination}
          renderMobileCard={(bill) => {
            const balance = bill.totalAmount - bill.paidAmount;
            const overdueDays = daysOverdue(bill.dueAt);
            return (
              <div className="relative">
                <Link href={`/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{bill.supplier.name}</p>
                    <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(balance, currency)}</p>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                    <p className="truncate text-[var(--ink-muted)]">
                      <span className="mono">{docNo(bill.billNumber)}</span>
                      {bill.dueAt ? `, due ${formatEATDocDate(new Date(bill.dueAt))}` : ", no due date"}
                    </p>
                    {overdueDays != null
                      ? <StatusBadge tone="danger">{overdueDays}d overdue</StatusBadge>
                      : <StatusBadge tone={bill.status === "PART_PAID" ? "warning" : "neutral"}>{enumLabel(bill.status)}</StatusBadge>}
                  </div>
                </Link>
                <div className="absolute right-2 top-1/2 -translate-y-1/2">{billMenu(bill)}</div>
              </div>
            );
          }}
          columns={[
            {
              key: "supplier",
              header: "Supplier",
              cell: (bill) => (
                <Link href={`/inventory/supplier-bills/${linkRef(bill.billNumber, bill.id)}`} className="block min-w-0">
                  <span className="block max-w-[16rem] truncate font-semibold text-[var(--ink)] transition-colors group-hover/row:text-[var(--accent)]">{bill.supplier.name}</span>
                  <span className="mono block text-[0.75rem] text-[var(--ink-muted)]">{docNo(bill.billNumber)}</span>
                </Link>
              ),
            },
            {
              key: "status",
              header: "Status",
              cell: (bill) => <StatusBadge tone={bill.status === "PART_PAID" ? "warning" : "neutral"}>{enumLabel(bill.status)}</StatusBadge>,
            },
            {
              key: "balance",
              header: "Still to pay",
              align: "right",
              cell: (bill) => (
                <span className="block whitespace-nowrap tabular-nums">
                  <span className="block font-semibold text-[var(--ink)]">{formatMoneyCompact(bill.totalAmount - bill.paidAmount, currency)}</span>
                  <span className="block text-[0.75rem] text-[var(--ink-muted)]">
                    {bill.paidAmount > 0 ? `${formatMoneyCompact(bill.paidAmount, currency)} paid of ${formatMoneyCompact(bill.totalAmount, currency)}` : `of ${formatMoneyCompact(bill.totalAmount, currency)}`}
                  </span>
                </span>
              ),
            },
            {
              key: "due",
              header: "Due",
              cell: (bill) => {
                const overdueDays = daysOverdue(bill.dueAt);
                return (
                  <span className="block whitespace-nowrap">
                    <span className="block text-[var(--ink)]">{bill.dueAt ? formatEATDocDate(new Date(bill.dueAt)) : "No due date"}</span>
                    {overdueDays != null
                      ? <span className="block text-[0.75rem] font-semibold text-red-600 dark:text-red-400">{overdueDays}d overdue</span>
                      : <span className="block text-[0.75rem] text-[var(--ink-muted)]">On time</span>}
                  </span>
                );
              },
            },
          ]}
          actions={(bill) => billMenu(bill)}
        />
      )}

      {/* ── External tech payouts ──────────────────────────────────────────── */}
      {activeTab === "tech" && canSeeRepairs && (
        <DataTable stickyHeader
          rows={techRows}
          getRowKey={(job) => job.id}
          empty={filters.q || filters.tech ? "No payouts match these filters." : `No ${sw.worker} payouts to make. All settled.`}
          pagination={pagination}
          renderMobileCard={(job) => {
            const payoutDue = resolveTechCost(job.externalTechFee, job.externalTechBill);
            const alreadyPaid = paidToTechnician(job.id);
            const doneAt = job.deliveredAt ?? job.completedAt;
            return (
              <div className="relative">
                <Link href={techJobHref(job.id)} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{job.assignedTo?.name ?? "Unassigned"}</p>
                    <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(remainingTechnicianPayout(job), currency)}</p>
                  </div>
                  <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">
                    <span className="mono">{docNo(job.jobNumber)}</span>
                    {`, ${clientDisplayName(job.client, "—")}`}
                    {doneAt ? `, ${formatEATDocDate(new Date(doneAt))}` : ""}
                    {alreadyPaid > 0 ? `, paid ${formatMoneyCompact(alreadyPaid, currency)} of ${formatMoneyCompact(payoutDue, currency)}` : ""}
                  </p>
                </Link>
                <div className="absolute right-2 top-1/2 -translate-y-1/2">{techMenu(job, true)}</div>
              </div>
            );
          }}
          columns={[
            {
              key: "technician",
              header: sw.Worker,
              cell: (job) => (
                <Link href={techJobHref(job.id)} className="block min-w-0">
                  <span className="block max-w-[14rem] truncate whitespace-nowrap font-semibold text-[var(--ink)] transition-colors group-hover/row:text-[var(--accent)]">{job.assignedTo?.name ?? "Unassigned"}</span>
                  <span className="mono block text-[0.75rem] text-[var(--ink-muted)]">{docNo(job.jobNumber)}</span>
                </Link>
              ),
            },
            {
              key: "client",
              header: "Client",
              cell: (job) => (
                <span className="block min-w-0">
                  <span className="block max-w-[14rem] truncate text-[var(--ink)]">{clientDisplayName(job.client, "—")}</span>
                  <span className="block whitespace-nowrap text-[0.75rem] text-[var(--ink-muted)]">{job.client?.phone ?? "—"}</span>
                </span>
              ),
            },
            {
              key: "status",
              header: "Job status",
              headerClassName: "hidden xl:table-cell",
              className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
              cell: (job) => enumLabel(String(job.status)),
            },
            {
              key: "clientBill",
              header: "Client bill",
              align: "right",
              headerClassName: "hidden xl:table-cell",
              className: "hidden whitespace-nowrap tabular-nums text-[var(--ink-muted)] xl:table-cell",
              cell: (job) => (typeof job.clientBill === "number" ? formatMoneyCompact(job.clientBill, currency) : "—"),
            },
            {
              key: "payoutDue",
              header: "Still to pay",
              align: "right",
              cell: (job) => {
                const payoutDue = resolveTechCost(job.externalTechFee, job.externalTechBill);
                const alreadyPaid = paidToTechnician(job.id);
                return (
                  <span className="block whitespace-nowrap tabular-nums">
                    <span className="block font-semibold text-[var(--ink)]">{formatMoneyCompact(remainingTechnicianPayout(job), currency)}</span>
                    {alreadyPaid > 0 ? <span className="block text-[0.75rem] text-[var(--ink-muted)]">{formatMoneyCompact(alreadyPaid, currency)} paid of {formatMoneyCompact(payoutDue, currency)}</span> : null}
                  </span>
                );
              },
            },
            {
              key: "doneAt",
              header: "Finished on",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (job) => {
                const doneAt = job.deliveredAt ?? job.completedAt;
                return doneAt ? formatEATDocDate(new Date(doneAt)) : "—";
              },
            },
          ]}
          actions={(job) => (
            <>
              {techMarkPaid(job, true)}
              {techMenu(job, false)}
            </>
          )}
        />
      )}

      {/* ── Everything (every open debt) ───────────────────────────────────── */}
      {activeTab === "payables" && canSeePayables && (
        <section id="payables" className="space-y-2">
          <DataTable stickyHeader
            rows={pagedPayablesRows}
            getRowKey={(r) => `${r.kind}-${r.id}`}
            empty={filters.q || bucketFilter !== "all" ? "Nothing owed matches these filters." : "Nothing owed. All settled."}
            pagination={pagination}
            renderMobileCard={(r) => (
              <div className="relative">
                <MaybeLink href={rowHref(r)} open={canFollow(rowHref(r), user)} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-[0.9375rem] font-semibold text-[var(--ink)]">{r.creditor}</p>
                    <p className="shrink-0 text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{formatMoneyCompact(r.balance, r.currency)}</p>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                    <p className="truncate text-[var(--ink-muted)]">{kindLabel(r)}, <span className="mono">{docNo(r.ref)}</span></p>
                    <StatusBadge tone={maturityTone(r)}>{r.ageLabel}</StatusBadge>
                  </div>
                </MaybeLink>
                <div className="absolute right-2 top-1/2 -translate-y-1/2">{payablesMenu(r, true)}</div>
              </div>
            )}
            columns={[
              {
                key: "creditor",
                header: "Owed to",
                cell: (r) => (
                  <MaybeLink href={rowHref(r)} open={canFollow(rowHref(r), user)} className="block min-w-0">
                    <span className="block max-w-[16rem] truncate whitespace-nowrap font-semibold text-[var(--ink)] transition-colors group-hover/row:text-[var(--accent)]">{r.creditor}</span>
                    <span className="mono block text-[0.75rem] text-[var(--ink-muted)]">{docNo(r.ref)}</span>
                  </MaybeLink>
                ),
              },
              { key: "type", header: "What it is", className: "whitespace-nowrap text-[var(--ink-muted)]", cell: (r) => kindLabel(r) },
              {
                key: "detail",
                header: "Details",
                headerClassName: "hidden xl:table-cell",
                className: "hidden max-w-[220px] truncate text-[var(--ink-muted)] xl:table-cell",
                cell: (r) => r.detail,
              },
              {
                key: "balance",
                header: "Still to pay",
                align: "right",
                className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
                cell: (r) => formatMoneyCompact(r.balance, r.currency),
              },
              {
                key: "age",
                header: "Age",
                className: "whitespace-nowrap",
                cell: (r) => <StatusBadge tone={maturityTone(r)}>{r.ageLabel}</StatusBadge>,
              },
            ]}
            // Technician payouts keep their one-click "Mark paid" on the row.
            // Bill and expense payments take an amount, date and method, so
            // their forms live in the row menu with Open and the PDFs.
            actions={(r) => (
              <>
                {r.kind === "TECH" ? <PayablesRowPay r={r} branch={branchView.picked} /> : null}
                {payablesMenu(r, false)}
              </>
            )}
          />
          {(payBillRows.length >= 200 || payExpenseRows.length >= 200 || payTechRows.length >= 200) ? (
            <p className="text-[0.75rem] text-[var(--ink-muted)]">Showing the 200 oldest of each kind. Search or filter to see more.</p>
          ) : null}
          {/* Largest balances first; a click searches for that name. */}
          {topCreditors.length > 0 ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.75rem] text-[var(--ink-muted)]">
              <span>You owe the most to</span>
              {topCreditors.map((c) => (
                <Link
                  key={c.name}
                  href={`/payables?section=payables${filters.q ? "" : `&q=${encodeURIComponent(c.name)}`}${branchQuery(branchView)}`}
                  title={`${c.count} open item${c.count !== 1 ? "s" : ""}`}
                  className="whitespace-nowrap hover:text-[var(--ink)]"
                >
                  {c.name} <span className="font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(c.base, currency)}</span>
                </Link>
              ))}
            </p>
          ) : null}
        </section>
      )}

      <RelatedLinks
        links={[
          { label: "Collections", href: "/payout-followups" },
          ...(canSeeBills ? [{ label: "Supplier bills", href: "/inventory/supplier-bills" }] : []),
          { label: "Unpaid expenses", href: "/finance/expenses?status=unpaid" },
          { label: "Accounts", href: "/finance/accounts" },
        ].filter((link) => canFollow(link.href, user))}
      />
    </section>
  );
}

/** A row that opens its record only for people that record's page lets in. */
function MaybeLink({ href, open, className, children }: { href: string; open: boolean; className?: string; children: ReactNode }) {
  return open ? <Link href={href} className={className}>{children}</Link> : <div className={className}>{children}</div>;
}

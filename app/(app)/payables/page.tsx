// Reads the live session and org-scoped DB rows, so it must never be
// prerendered at build time. Aligns with the force-dynamic convention used
// across the app.
export const dynamic = "force-dynamic";

import Link from "next/link";
import { redirect } from "next/navigation";
import { Prisma, JobStatus, SupplierBillStatus } from "@prisma/client";

import { resolveTechCost } from "@/lib/billing";
import { formatMoneyCompact, getAppCurrency, rowToBase } from "@/lib/currency";
import { filterSupportedJobStatuses } from "@/lib/job-status-server";
import { can } from "@/lib/permissions";
import { getTechnicianPayoutTotalsByJobIds } from "@/lib/payouts";
import { prisma } from "@/lib/prisma";
import { requireOrgSession } from "@/lib/org-context";
import { PAYMENT_METHODS, formatPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { DataTable } from "@/components/ui/DataTable";
import { ListPageLayout } from "@/components/ui/ListPageLayout";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { MenuActionLink, MenuSection, RowActionsMenu } from "@/components/shared/RowActionsMenu";
import { enumLabel } from "@/lib/labels";
import { clientDisplayName } from "@/lib/client-name";
import { FilterDisclosure, RelatedLinks, ToolbarSearch, UnderlineTabs, filterCtrl, quietLink } from "../payout-followups/toolbar-parts";

import { icontains } from "@/lib/db/search";
import {
  markExternalTechPaid,
  paySupplierBillAction,
  payExpenseAction,
  payBucketAction,
} from "../payout-followups/actions";
import { eatDateKey } from "@/lib/date-eat";
type SearchParams = {
  q?: string;
  tech?: string;
  page?: string;
  section?: string;
  bucket?: string;
  sort?: string;
  error?: string;
  saved?: string;
};

const PAGE_SIZE = 20;
const TERMINAL = filterSupportedJobStatuses(["READY_FOR_PICKUP", "COMPLETED", "DELIVERED"]) as JobStatus[];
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
function PayablesRowPay({ r }: { r: CreditorRow }) {
  if (r.kind === "BILL") {
    return (
      <form action={paySupplierBillAction} className="flex items-center gap-1.5">
        <input type="hidden" name="billId" value={r.id} />
        <input type="hidden" name="section" value="payables" />
        <input name="amount" required type="number" min="0.01" step="0.01" max={r.balance} defaultValue={String(r.balance)} placeholder="Amt" className="h-8 w-20 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none focus:border-emerald-500/50" />
        <select name="method" defaultValue="CASH" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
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
        <input name="amount" required type="number" min="0.01" step="0.01" max={r.balance} defaultValue={String(r.balance)} placeholder="Amt" className="h-8 w-20 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none focus:border-emerald-500/50" />
        <input name="paidAt" type="date" defaultValue={eatDateKey()} required className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none" />
        <select name="method" defaultValue="CASH" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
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

  const canSeeRepairs = can.approveInvoices(user) || can.reviewExternalBills(user);
  const canSeeBills = can.approveInvoices(user) || can.runFinancialReports(user);
  const canSeeExpenses = can.viewFinancials(user);
  const canSeePayables = canSeeBills || canSeeRepairs || canSeeExpenses;
  const canBillPdf = can.manageInventory(user);
  const canJobCard = can.generateJobCards(user);

  if (!canSeeRepairs && !canSeeBills && !canSeeExpenses) {
    redirect("/dashboard");
  }

  const filters = await searchParams;
  const page = Math.max(Number(filters.page ?? "1") || 1, 1);
  const currency = getAppCurrency();
  const jobSearch = buildJobSearch(filters.q);
  const billSearch = buildBillSearch(filters.q);
  const techFilter = filters.tech ? { assignedToId: filters.tech } : {};

  // ── External tech payouts ─────────────────────────────────────────────────
  const techWhere: Prisma.JobWhereInput = {
    orgId,
    repairPath: "EXTERNAL",
    externalPaid: false,
    status: { in: TERMINAL },
    ...jobSearch,
    ...techFilter,
  };

  // ── Supplier bills payable ────────────────────────────────────────────────
  const billWhere: Prisma.SupplierBillWhereInput = {
    orgId,
    status: { in: UNPAID_BILL_STATUSES },
    ...billSearch,
  };

  const [
    techRows, techTotal,
    billRows, billTotal,
    technicians,
    // Summary aggregates (unfiltered for header cards)
    techSummary,
    billSummary,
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

    // Technician filter options
    prisma.user.findMany({
      where: { orgId, role: { in: ["TECHNICIAN_EXTERNAL", "TECHNICIAN_INTERNAL"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),

    // Summary aggregates (unfiltered)
    canSeeRepairs ? prisma.job.aggregate({
      where: { orgId, repairPath: "EXTERNAL", externalPaid: false, status: { in: TERMINAL } },
      _sum: { externalTechFee: true, externalTechBill: true },
      _count: { id: true },
    }) : Promise.resolve({ _sum: { externalTechFee: null, externalTechBill: null }, _count: { id: 0 } }),
    canSeeBills ? prisma.supplierBill.aggregate({
      where: { orgId, status: { in: UNPAID_BILL_STATUSES } },
      _sum: { totalAmount: true, paidAmount: true },
      _count: { id: true },
    }) : Promise.resolve({ _sum: { totalAmount: null, paidAmount: null }, _count: { id: 0 } }),
  ]);

  // Compute summary values
  const techSummaryRows = canSeeRepairs ? await prisma.job.findMany({
    where: { orgId, repairPath: "EXTERNAL", externalPaid: false, status: { in: TERMINAL } },
    select: { id: true, externalTechFee: true, externalTechBill: true, completedAt: true, deliveredAt: true, assignedTo: { select: { name: true } } },
  }) : [];
  const techSummaryPayoutTotals = await getTechnicianPayoutTotalsByJobIds(techSummaryRows.map((job) => job.id), orgId);
  const _techPayoutDue = techSummaryRows.reduce((sum, job) => {
    const paid = techSummaryPayoutTotals.get(job.id)?.paidAmount ?? 0;
    return sum + Math.max(0, resolveTechCost(job.externalTechFee, job.externalTechBill) - paid);
  }, 0);
  const billPayable = (billSummary._sum.totalAmount ?? 0) - (billSummary._sum.paidAmount ?? 0);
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

  const expenseWhereBase = { orgId, paidAt: null };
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
      where: { orgId, status: { in: UNPAID_BILL_STATUSES }, ...billSearch },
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
      where: { orgId, status: { in: UNPAID_BILL_STATUSES } },
      _sum: { totalAmount: true, paidAmount: true },
      _count: { id: true },
    }) : Promise.resolve([]),
    canSeeExpenses ? prisma.expense.groupBy({
      by: ["supplierId", "currency", "exchangeRateToBase"],
      where: { ...expenseWhereBase, supplierId: { not: null } },
      _sum: { amount: true },
      _count: { id: true },
    }) : Promise.resolve([]),
    canSeeExpenses ? prisma.expense.groupBy({
      by: ["currency", "exchangeRateToBase"],
      where: { ...expenseWhereBase, supplierId: null },
      _sum: { amount: true },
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
  // Header total (base currency, exact full-set) + creditor rollup entries.
  let expenseUnpaidBase = 0;
  for (const g of expenseCreditorGroups) {
    const base = toBase(g._sum.amount ?? 0, g.currency, g.exchangeRateToBase);
    expenseUnpaidBase += base;
    addCreditor(supplierNameById.get(g.supplierId ?? "") ?? "Unknown supplier", base, g._count.id);
  }
  let unlinkedBase = 0;
  let unlinkedCount = 0;
  for (const g of expenseUnlinkedGroups) {
    unlinkedBase += toBase(g._sum.amount ?? 0, g.currency, g.exchangeRateToBase);
    unlinkedCount += g._count.id;
  }
  expenseUnpaidBase += unlinkedBase;
  if (unlinkedCount > 0) {
    addCreditor("Unlinked payees", unlinkedBase, unlinkedCount);
  }
  const topCreditors = [...creditorTotals.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.base - a.base)
    .slice(0, 10);

  // Pagination and links keep the active section + filters (not one-off messages).
  const preserved = Object.fromEntries(
    Object.entries(filters).filter(([k, v]) => !["page", "error", "saved"].includes(k) && typeof v === "string" && v.length > 0),
  ) as Record<string, string>;

  // Shell view: only the active section's list renders.
  const sectionTabs = [
    { key: "payables", label: "Payables", count: bucketedRows.length, allowed: canSeePayables },
    { key: "bills", label: "Supplier bills", count: billTotal, allowed: canSeeBills },
    { key: "tech", label: "Tech payouts", count: techTotal, allowed: canSeeRepairs },
  ].filter((t) => t.allowed);
  const requestedSection = filters.section ?? "";
  const activeTab = sectionTabs.some((t) => t.key === requestedSection) ? requestedSection : (sectionTabs[0]?.key ?? "payables");
  function tabHref(key: string) {
    const p = new URLSearchParams();
    if (filters.q) p.set("q", filters.q);
    if (filters.tech) p.set("tech", filters.tech);
    if (filters.bucket) p.set("bucket", filters.bucket);
    if (filters.sort) p.set("sort", filters.sort);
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
    return `/api/payout-followups/export?${p.toString()}`;
  })();
  const pagination = {
    page,
    pageSize: PAGE_SIZE,
    total: activeSectionCount,
    hrefForPage: (n: number) => `/payables?${new URLSearchParams({ ...preserved, section: activeTab, page: String(n) }).toString()}`,
  };

  const totalPayable = billPayable + _techPayoutDue + expenseUnpaidBase;
  // Payables rows honor the shared pager like every other tab.
  const pagedPayablesRows = bucketedRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const clearSearchHref = (() => {
    const p = new URLSearchParams(preserved);
    p.delete("q");
    p.set("section", activeTab);
    return `/payables?${p.toString()}`;
  })();
  const filtersActive = Boolean(filters.tech) || rowSort !== "oldest";
  const kindLabel = (r: CreditorRow) => (r.kind === "BILL" ? "Supplier bill" : r.kind === "EXPENSE" ? "Expense" : "Tech payout");
  const maturityClass = (r: CreditorRow) =>
    r.ageDays > 60 || r.ageLabel.includes("overdue")
      ? "font-semibold text-red-600 dark:text-red-400"
      : r.ageDays > 30
        ? "font-semibold text-amber-600 dark:text-amber-400"
        : "text-[var(--ink-muted)]";

  // One menu for a payables row: the pay form, then the links.
  const payablesMenu = (r: CreditorRow, withTechPay: boolean) => (
    <RowActionsMenu label={`Actions for ${r.ref}`}>
      {r.kind !== "TECH" || withTechPay ? (
        <>
          <MenuSection label={r.kind === "BILL" ? "Pay this bill" : r.kind === "EXPENSE" ? "Pay this expense" : "Pay the technician"} />
          <div className="px-3 pb-2 [&_form]:flex-wrap">
            <PayablesRowPay r={r} />
          </div>
          <MenuSection label="More" />
        </>
      ) : null}
      {r.kind === "BILL" ? (
        <>
          <MenuActionLink href={`/inventory/supplier-bills/${r.id}`} icon="open">Open bill</MenuActionLink>
          {canBillPdf ? <MenuActionLink href={`/api/procurement/documents/supplier-bill/${r.id}`} external icon="download">Bill PDF</MenuActionLink> : null}
        </>
      ) : r.kind === "TECH" ? (
        <>
          <MenuActionLink href={`/jobs/${r.id}?tab=financials&returnTo=/payables&returnLabel=Payables`} icon="open">Open job</MenuActionLink>
          {canJobCard ? <MenuActionLink href={`/api/jobs/${r.id}/job-card`} external icon="job">Job card</MenuActionLink> : null}
        </>
      ) : (
        <MenuActionLink href="/finance/expenses?status=unpaid" icon="open">Open expenses</MenuActionLink>
      )}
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
          <input name="amount" required type="number" min="0.01" step="0.01" max={balance} defaultValue={String(balance)} placeholder="Amount" aria-label="Amount" className="h-8 w-24 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none focus:border-emerald-500/50" />
          <select name="method" defaultValue="CASH" aria-label="Payment method" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
            {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>)}
          </select>
          <SubmitButton bare pendingLabel="…" className="h-8 rounded-lg bg-emerald-600 px-2.5 text-[0.75rem] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60">Pay</SubmitButton>
        </form>
        <MenuSection label="More" />
        <MenuActionLink href={`/inventory/supplier-bills/${bill.id}`} icon="open">Open bill</MenuActionLink>
        {canBillPdf ? <MenuActionLink href={`/api/procurement/documents/supplier-bill/${bill.id}`} external icon="download">Bill PDF</MenuActionLink> : null}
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
      <MenuActionLink href={techJobHref(job.id)} icon="open">Open job</MenuActionLink>
      {canJobCard ? <MenuActionLink href={`/api/jobs/${job.id}/job-card`} external icon="job">Job card</MenuActionLink> : null}
    </RowActionsMenu>
  );

  const bucketHref = (value: string) => {
    const p = new URLSearchParams();
    if (filters.q) p.set("q", filters.q);
    if (filters.tech) p.set("tech", filters.tech);
    if (filters.sort) p.set("sort", filters.sort);
    p.set("section", "payables");
    if (value !== "all") p.set("bucket", value);
    return `/payables?${p.toString()}`;
  };

  return (
    <ListPageLayout
      headerNode={
        <>
          <FormErrorBanner message={filters.error} />
          {filters.saved ? (
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
              {filters.saved}
            </p>
          ) : null}
          <StatCards
            cards={[
            ...(canSeePayables ? [{
              label: "Accounts payable",
              value: formatMoneyCompact(totalPayable, currency),
              sub: totalPayable > 0 ? "Bills, tech payouts and open expenses" : "Nothing owed, all settled",
            }] : []),
            ...(canSeeBills ? [{
              label: "Supplier bills due",
              value: formatMoneyCompact(billPayable, currency),
              sub: `${billSummary._count.id} bill${billSummary._count.id !== 1 ? "s" : ""} payable`,
            }] : []),
            ...(canSeeRepairs ? [{
              label: "Tech payouts pending",
              value: formatMoneyCompact(_techPayoutDue, currency),
              sub: `${techSummary._count.id} payout${techSummary._count.id !== 1 ? "s" : ""}`,
            }] : []),
            ]}
          />
          <p className="text-[0.75rem] text-[var(--ink-muted)] lg:hidden">
            {totalPayable > 0 ? `${formatMoneyCompact(totalPayable, currency)} payable across bills, tech payouts and open expenses` : "Nothing owed, all settled"}
          </p>
        </>
      }
    >
      {/* Toolbar: search, filters and export, then the section tabs. */}
      <div className="dc-card">
        <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
          <ToolbarSearch
            action="/payables"
            q={filters.q}
            hidden={{ section: activeTab, tech: filters.tech, bucket: filters.bucket, sort: filters.sort }}
            label="Search payables"
            placeholder="Search supplier, technician, job # or bill #"
          />
          {filters.q ? (
            <Link href={clearSearchHref} className="text-[0.75rem] font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]">Clear</Link>
          ) : null}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            <FilterDisclosure active={filtersActive}>
              <form method="GET" action="/payables" className="space-y-2">
                <input type="hidden" name="section" value={activeTab} />
                {filters.q ? <input type="hidden" name="q" value={filters.q} /> : null}
                {filters.bucket ? <input type="hidden" name="bucket" value={filters.bucket} /> : null}
                {canSeeRepairs ? (
                  <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                    Technician
                    <select name="tech" defaultValue={filters.tech} className={`mt-1 ${filterCtrl}`}>
                      <option value="">All technicians</option>
                      {technicians.map((tech) => (
                        <option key={tech.id} value={tech.id}>{tech.name}</option>
                      ))}
                    </select>
                  </label>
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
                  <Link href={`/payables?section=${activeTab}`} className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
                </div>
              </form>
            </FilterDisclosure>
            <a href={exportHref} className={quietLink} title="Download the current list as CSV">Export CSV</a>
          </div>
        </div>

        <div className="mt-2">
          <UnderlineTabs
            label="Payables sections"
            tabs={sectionTabs.map((t) => ({ key: t.key, label: t.label, href: tabHref(t.key), count: t.count, active: t.key === activeTab }))}
          />
        </div>

        {/* Payables only: age buckets, largest creditors and pay-the-bucket. */}
        {activeTab === "payables" && canSeePayables ? (
          <div className="space-y-1.5 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
              <span className="mr-1 text-[0.75rem] text-[var(--ink-muted)]">Age</span>
              {([
                { label: "All", value: "all" },
                { label: "Current", value: "current" },
                { label: "1-30 days", value: "d30" },
                { label: "31-60 days", value: "d60" },
                { label: "61+ days", value: "d61" },
              ] as const).map(({ label, value }) => {
                const active = bucketFilter === value;
                return (
                  <Link
                    key={value}
                    href={bucketHref(value)}
                    className={`rounded-md px-2 py-1 text-[0.75rem] font-medium transition ${active ? "bg-[var(--panel-strong)] text-[var(--ink)]" : "text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
                  >
                    {label}
                  </Link>
                );
              })}
              <span className="ml-2 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">
                {formatMoneyCompact(bucketedRows.reduce((s, r) => s + toBase(r.balance, r.currency, null), 0), currency)} in view
              </span>
              {bucketFilter !== "all" && bucketedRows.length > 0 ? (
                <form action={payBucketAction} className="ml-auto flex items-center gap-1.5">
                  <input type="hidden" name="bucket" value={bucketFilter} />
                  <select name="method" defaultValue="CASH" aria-label="Payment method" className="h-8 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 text-[0.75rem] text-[var(--ink)] outline-none">
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>)}
                  </select>
                  <ConfirmSubmitButton
                    message={`Pay all ${bucketedRows.length} item${bucketedRows.length !== 1 ? "s" : ""} in this bucket? This moves real money and can't be undone.`}
                    confirmLabel={`Pay ${bucketedRows.length}`}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-emerald-500/50 hover:text-emerald-600 dark:hover:text-emerald-400"
                  >
                    Pay all {bucketedRows.length}
                  </ConfirmSubmitButton>
                </form>
              ) : null}
            </div>
            {/* Largest balances first; a click searches for that creditor. */}
            {topCreditors.length > 0 ? (
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.75rem] text-[var(--ink-muted)]">
                <span>Largest:</span>
                {topCreditors.map((c) => (
                  <Link
                    key={c.name}
                    href={`/payables?section=payables${filters.q ? "" : `&q=${encodeURIComponent(c.name)}`}`}
                    title={`${c.count} open item${c.count !== 1 ? "s" : ""}`}
                    className="whitespace-nowrap hover:text-[var(--ink)]"
                  >
                    {c.name} <span className="font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(c.base, currency)}</span>
                  </Link>
                ))}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* ── Supplier bills ─────────────────────────────────────────────────── */}
      {activeTab === "bills" && canSeeBills && (
        <DataTable
          rows={billRows}
          getRowKey={(bill) => bill.id}
          empty={filters.q ? "No bills match this search." : "No outstanding supplier bills. All settled."}
          pagination={pagination}
          renderMobileCard={(bill) => {
            const balance = bill.totalAmount - bill.paidAmount;
            const overdueDays = daysOverdue(bill.dueAt);
            return (
              <div className="flex items-center gap-2 px-4 py-3">
                <Link href={`/inventory/supplier-bills/${bill.id}`} className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[var(--ink)]">{bill.supplier.name}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(balance, currency)}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[0.75rem] text-[var(--ink-muted)]">
                    <span className="mono">{bill.billNumber}</span>
                    {" · "}
                    {overdueDays != null
                      ? <span className="font-semibold text-red-600 dark:text-red-400">{overdueDays}d overdue</span>
                      : bill.dueAt ? `Due ${new Date(bill.dueAt).toLocaleDateString()}` : "No due date"}
                  </span>
                </Link>
                {billMenu(bill)}
              </div>
            );
          }}
          columns={[
            {
              key: "supplier",
              header: "Supplier",
              cell: (bill) => (
                <Link href={`/inventory/supplier-bills/${bill.id}`} className="block min-w-0">
                  <span className="block max-w-[16rem] truncate font-semibold text-[var(--ink)] transition-colors group-hover/row:text-[var(--accent)]">{bill.supplier.name}</span>
                  <span className="mono block text-[0.75rem] text-[var(--ink-muted)]">{bill.billNumber}</span>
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
              header: "Balance",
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
                    <span className="block text-[var(--ink)]">{bill.dueAt ? new Date(bill.dueAt).toLocaleDateString() : "No due date"}</span>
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
        <DataTable
          rows={techRows}
          getRowKey={(job) => job.id}
          empty={filters.q || filters.tech ? "No payouts match these filters." : "No pending external tech payouts. All settled."}
          pagination={pagination}
          renderMobileCard={(job) => {
            const payoutDue = resolveTechCost(job.externalTechFee, job.externalTechBill);
            const alreadyPaid = paidToTechnician(job.id);
            const doneAt = job.deliveredAt ?? job.completedAt;
            return (
              <div className="flex items-center gap-2 px-4 py-3">
                <Link href={techJobHref(job.id)} className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[var(--ink)]">{job.assignedTo?.name ?? "Unassigned"}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(remainingTechnicianPayout(job), currency)}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[0.75rem] text-[var(--ink-muted)]">
                    <span className="mono">{job.jobNumber}</span>
                    {` · ${clientDisplayName(job.client, "—")}`}
                    {doneAt ? ` · ${new Date(doneAt).toLocaleDateString()}` : ""}
                    {alreadyPaid > 0 ? ` · paid ${formatMoneyCompact(alreadyPaid, currency)} of ${formatMoneyCompact(payoutDue, currency)}` : ""}
                  </span>
                </Link>
                {techMenu(job, true)}
              </div>
            );
          }}
          columns={[
            {
              key: "technician",
              header: "Technician",
              cell: (job) => (
                <Link href={techJobHref(job.id)} className="block min-w-0">
                  <span className="block max-w-[14rem] truncate whitespace-nowrap font-semibold text-[var(--ink)] transition-colors group-hover/row:text-[var(--accent)]">{job.assignedTo?.name ?? "Unassigned"}</span>
                  <span className="mono block text-[0.75rem] text-[var(--ink-muted)]">{job.jobNumber}</span>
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
            { key: "status", header: "Job", className: "whitespace-nowrap text-[var(--ink-muted)]", cell: (job) => enumLabel(String(job.status)) },
            {
              key: "clientBill",
              header: "Client bill",
              align: "right",
              className: "whitespace-nowrap tabular-nums text-[var(--ink-muted)]",
              cell: (job) => (typeof job.clientBill === "number" ? formatMoneyCompact(job.clientBill, currency) : "—"),
            },
            {
              key: "payoutDue",
              header: "Payout due",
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
              header: "Done",
              className: "whitespace-nowrap text-[var(--ink-muted)]",
              cell: (job) => {
                const doneAt = job.deliveredAt ?? job.completedAt;
                return doneAt ? new Date(doneAt).toLocaleDateString() : "—";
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

      {/* ── Payables (every open debt) ─────────────────────────────────────── */}
      {activeTab === "payables" && canSeePayables && (
        <section id="payables" className="space-y-2">
          <DataTable
            rows={pagedPayablesRows}
            getRowKey={(r) => `${r.kind}-${r.id}`}
            empty={filters.q || bucketFilter !== "all" ? "No payables match these filters." : "Nothing owed. All settled."}
            pagination={pagination}
            renderMobileCard={(r) => (
              <div className="flex items-center gap-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center justify-between gap-2">
                    <span className="truncate font-semibold text-[var(--ink)]">{r.creditor}</span>
                    <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{formatMoneyCompact(r.balance, r.currency)}</span>
                  </p>
                  <p className="mt-0.5 truncate text-[0.75rem] text-[var(--ink-muted)]">
                    {kindLabel(r)} · <span className="mono">{r.ref}</span> · <span className={maturityClass(r)}>{r.ageLabel}</span>
                  </p>
                </div>
                {payablesMenu(r, true)}
              </div>
            )}
            columns={[
              {
                key: "creditor",
                header: "Creditor",
                cell: (r) => (
                  <span className="block min-w-0">
                    <span className="block max-w-[16rem] truncate whitespace-nowrap font-semibold text-[var(--ink)]">{r.creditor}</span>
                    <span className="mono block text-[0.75rem] text-[var(--ink-muted)]">{r.ref}</span>
                  </span>
                ),
              },
              { key: "type", header: "Type", className: "whitespace-nowrap text-[var(--ink-muted)]", cell: (r) => kindLabel(r) },
              { key: "detail", header: "Detail", className: "max-w-[220px] truncate text-[var(--ink-muted)]", cell: (r) => r.detail },
              {
                key: "balance",
                header: "Balance",
                align: "right",
                className: "whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]",
                cell: (r) => formatMoneyCompact(r.balance, r.currency),
              },
              {
                key: "age",
                header: "Maturity",
                className: "whitespace-nowrap",
                cell: (r) => <span className={maturityClass(r)}>{r.ageLabel}</span>,
              },
            ]}
            // Technician payouts keep their one-click "Mark paid" on the row.
            // Bill and expense payments take an amount, date and method, so
            // their forms live in the row menu with Open and the PDFs.
            actions={(r) => (
              <>
                {r.kind === "TECH" ? <PayablesRowPay r={r} /> : null}
                {payablesMenu(r, false)}
              </>
            )}
          />
          {(payBillRows.length >= 200 || payExpenseRows.length >= 200 || payTechRows.length >= 200) ? (
            <p className="text-[0.75rem] text-[var(--ink-muted)]">Showing the 200 oldest per source. Search or filter to see more.</p>
          ) : null}
        </section>
      )}

      <RelatedLinks
        links={[
          { label: "Collections", href: "/payout-followups" },
          ...(canSeeBills ? [{ label: "Supplier bills", href: "/inventory/supplier-bills" }] : []),
          { label: "Open expenses", href: "/finance/expenses?status=unpaid" },
          { label: "Accounts", href: "/finance/accounts" },
        ]}
      />
    </ListPageLayout>
  );
}

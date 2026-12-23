
import { canFollow, pageAdmits } from "@/lib/nav/page-guards";
import Link from "next/link";
import { parseSupportedCurrencies, readCurrencyAndRate, rowToBase } from "@/lib/currency";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ExpenseCategory, PaymentMethod } from "@prisma/client";
import { Prisma } from "@prisma/client";

import { can } from "@/lib/permissions";
import { orgDb } from "@/lib/db";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { prisma } from "@/lib/prisma";
import { recordExpensePayment } from "@/lib/commercial/expense-payments";
import { branchWhere } from "@/lib/branches/scope";
import { withBranchParam } from "@/lib/branches/keep-branch";
import { BranchNote, BranchPicker } from "@/components/shared/BranchPicker";
import { branchQuery, resolveBranchView } from "@/lib/reports/branch-view";
import { formatMoneyCompact } from "@/lib/currency";
import { NeedsRateNote } from "@/components/shared/NeedsRateNote";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { RowActionsMenu, MenuDestructiveRow, MenuActionLink } from "@/components/shared/RowActionsMenu";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { enumLabel } from "@/lib/labels";
import { FilterDisclosure, filterCtrl } from "../../payout-followups/toolbar-parts";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { recordExpense } from "@/lib/finance/record-expense";
import { expenseScope } from "@/lib/finance/expense-scope";
import { icontains } from "@/lib/db/search";
import { CreateExpenseDialog, type ExpenseFormState } from "./CreateExpenseDialog";
import { deleteExpenseAction, removeExpenseFileAction, voidExpenseAction } from "./actions";
import { bookExpense, expenseInClosedBooks, moveExpenseCategory, MADE_BY_SALARIES, refuseSalariesExpense, withholdingFor } from "@/lib/finance/expense-books";
import { ExpenseFileUpload } from "@/components/procurement/BillFileUpload";
import { fileSizeLabel } from "@/lib/procurement/bill-files";
import { EditDialog } from "@/components/ui/EditDialog";

export const dynamic = "force-dynamic";
import { eatDateKey, paidAtFromDayKey } from "@/lib/date-eat";
import { expensePaidDateKey } from "@/lib/finance/expense-paid-date";
import { calendarDateIn, startOfMonthIn } from "@/lib/date-ranges";
import { loadExpensePaymentEvents } from "@/lib/finance/period-figures";
import { loadOrgZone } from "@/lib/org-zone";
import { docNo } from "@/lib/document-number-display";
import { readFailed } from "@/lib/read-failed";

const CATEGORIES: ExpenseCategory[] = [
  "RENT", "UTILITIES", "SALARIES", "SUPPLIES", "MARKETING",
  "TRAVEL", "EQUIPMENT", "MAINTENANCE", "TAXES", "OTHER",
];
const METHODS: PaymentMethod[] = ["CASH", "MOBILE_MONEY", "BANK_TRANSFER", "CARD", "OTHER"];

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  RENT: "Rent",
  UTILITIES: "Utilities",
  SALARIES: "Salaries",
  SUPPLIES: "Supplies",
  MARKETING: "Marketing",
  TRAVEL: "Travel",
  EQUIPMENT: "Equipment",
  MAINTENANCE: "Maintenance",
  TAXES: "Taxes",
  OTHER: "Other",
};

/** Salaries are offered only to someone who may see them (ADR-016). */
const categoriesFor = (user: Parameters<typeof can.viewSalaries>[0]) =>
  CATEGORIES.filter((c) => c !== "SALARIES" || can.viewSalaries(user));

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const fmt = (d: Date | null) =>
  d ? d.toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" }) : "—";

interface Props {
  searchParams: Promise<Record<string, string | undefined>>;
}

export default async function ExpensesPage({ searchParams }: Props) {
  const { user, orgId } = await requireOrgSession();
  await assertModule(orgId, "INVOICING");
  const db = orgDb(orgId);
  if (!pageAdmits("/finance/expenses", user)) redirect("/dashboard");
  const zone = await loadOrgZone(user.orgId);

  // Someone who only enters expenses sees their own, with no totals (ADR-016).
  const seesAll = can.viewAllExpenses(user);
  const categories = categoriesFor(user);

  const sp = await searchParams;
  const catFilter = categories.includes(sp.category as ExpenseCategory)
    ? (sp.category as ExpenseCategory)
    : undefined;
  const q = sp.q?.trim() ?? "";
  const editId = sp.edit?.trim() || null;
  const periodFilter = (sp.period ?? "all") as "all" | "this_month" | "last_month" | "ytd";
  const statusFilter = (["paid", "unpaid", "void"].includes(sp.status ?? "") ? sp.status : "all") as "all" | "paid" | "unpaid" | "void";
  const sort = sp.sort === "oldest" ? "oldest" : sp.sort === "due" ? "due" : "newest";
  const page = parsePage(sp.page);
  const pageSize = parsePageSize(sp.size);
  // ADR-012: someone who sees every branch may narrow the list and its totals
  // to one with ?branch=<id>; a limited person always gets their own.
  const branchView = await resolveBranchView(orgId, user, sp.branch);
  const branchHidden = branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null;
  const resetHref = `/finance/expenses${branchQuery(branchView, "?")}`;

  // The business's own calendar, not the server's: a month starts at
  // midnight where the business is.
  const now = new Date();
  const today = calendarDateIn(now, zone);
  const thisYear = today.year;
  const thisMonth = today.month - 1;
  const prevMonthStart = new Date(thisYear, thisMonth - 1, 1);
  const monthStart = startOfMonthIn(now, zone);
  const periodRange: { gte?: Date; lte?: Date } | null =
    periodFilter === "this_month" ? { gte: monthStart }
    : periodFilter === "last_month" ? { gte: startOfMonthIn(now, zone, -1), lte: new Date(monthStart.getTime() - 1) }
    : periodFilter === "ytd" ? { gte: startOfMonthIn(now, zone, -thisMonth) }
    : null;

  // Everything but the paid/unpaid split, which the tabs count against.
  // Period and search are ANDed: both used to set OR, so a search
  // silently dropped the period.
  // A staff member with a branch sees that branch's expenses only (ADR-012).
  const baseWhere: Prisma.ExpenseWhereInput = {
    ...branchView.where,
    ...(catFilter ? { category: catFilter } : {}),
    AND: [
      expenseScope(user),
      // paidAt where it exists, falling back to createdAt — the same pairing the
      // KPI tiles on this page already use, so the filter and the tiles agree.
      ...(periodRange
        ? [{ OR: [{ paidAt: periodRange }, { AND: [{ paidAt: null }, { createdAt: periodRange }] }] }]
        : []),
      ...(q
        ? [{
            OR: [
              { description: icontains(q) },
              { expenseNumber: icontains(q) },
              { reference: icontains(q) },
            ],
          }]
        : []),
    ],
  };
  // A voided expense is listed only under Void, and counted nowhere else.
  const where: Prisma.ExpenseWhereInput = {
    ...baseWhere,
    ...(statusFilter === "void" ? { voidedAt: { not: null } } : { voidedAt: null }),
    ...(statusFilter === "paid" ? { paidAt: { not: null } } : {}),
    ...(statusFilter === "unpaid" ? { paidAt: null } : {}),
  };

  const [expenses, statsRows, total, suppliers, allCount, unpaidCount, voidCount] =
    await Promise.all([
      db.expense.findMany({
        where,
        include: {
          supplier: { select: { id: true, name: true } },
          createdBy: { select: { name: true } },
          _count: { select: { files: true } },
          staffAdvance: { select: { staffPayId: true } },
          payslip: { select: { month: true } },
          payslipsPaye: { select: { month: true }, take: 1 },
          payslipsNssf: { select: { month: true }, take: 1 },
        },
        orderBy: sort === "oldest" ? { createdAt: "asc" } : sort === "due" ? { dueAt: "asc" } : { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      // Whole-dataset KPIs (total, still owed, by category), summed by the
      // database per category, currency, rate and paid or not, so the page no
      // longer reads every expense on each visit (owner, 2026-12-20). Each
      // group is converted to the home currency once, below.
      Promise.all([
        prisma.expense.groupBy({
          by: ["category", "currency", "exchangeRateToBase"],
          where: { AND: [where, { orgId }] },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        prisma.expense.groupBy({
          by: ["currency", "exchangeRateToBase"],
          where: { AND: [where, { orgId }, { paidAt: null }] },
          _sum: { amount: true, paidAmount: true },
          _count: { _all: true },
        }),
      ]),
      db.expense.count({ where }),
      db.supplier
        .findMany({ where: {}, select: { id: true, name: true }, orderBy: { name: "asc" } })
        .catch(() => [] as { id: string; name: string }[]),
      // Tab counts under the same category, period and search.
      db.expense.count({ where: { ...baseWhere, voidedAt: null } }),
      db.expense.count({ where: { ...baseWhere, paidAt: null, voidedAt: null } }),
      db.expense.count({ where: { ...baseWhere, voidedAt: { not: null } } }),
    ]);

  // The organisation's own currency, not a literal. A tenant whose books are
  // kept in KES was shown every figure on this page labelled UGX.
  const orgMoney = await prisma.organization.findUnique({
    where: { id: user.orgId ?? "" },
    select: { baseCurrency: true, supportedCurrencies: true },
  });
  const currency = orgMoney?.baseCurrency ?? "UGX";
  // Spend is what was paid, when it was paid: each payment on its own date, in
  // the business's months, the same figure the profit takes off (finding 29).
  const thisMonthStart = monthStart;
  const prevMonth = { start: startOfMonthIn(now, zone, -1), end: new Date(thisMonthStart.getTime() - 1) };
  const ytdStart = startOfMonthIn(now, zone, -(calendarDateIn(now, zone).month - 1));
  const prevYtdStart = startOfMonthIn(now, zone, -(calendarDateIn(now, zone).month - 1) - 12);
  const prevYtdEnd = new Date(now.getTime() - 365 * 86_400_000);
  const spent = seesAll
    ? (await loadExpensePaymentEvents(orgId, currency, { start: prevYtdStart }, branchView.where.branchId))
        .filter((e) => e.category !== "SALARIES" || can.viewSalaries(user))
    : [];
  const spentIn = (start: Date, end?: Date) =>
    spent.filter((e) => e.at >= start && (!end || e.at <= end)).reduce((sum, e) => sum + e.amount, 0);
  // The currencies an expense can be recorded in, home first.
  const orgCurrencies = parseSupportedCurrencies(orgMoney?.supportedCurrencies, currency);
  const pageView = paginationView(page, total, pageSize);

  // Every expense total on this page is converted. Expense has carried a rate
  // for some time; the page simply never used it, so a foreign expense was
  // summed at face value into a base-currency figure.
  const toBase = (e: { amount: number; currency?: string | null; exchangeRateToBase?: number | null }) =>
    rowToBase(e, currency);

  const [categoryGroups, unpaidGroups] = statsRows;
  const rate = (r: unknown) => (r == null ? null : Number(r));
  const statsGroups = categoryGroups.map((g) => ({
    category: g.category,
    currency: g.currency,
    exchangeRateToBase: rate(g.exchangeRateToBase),
    amount: Number(g._sum.amount ?? 0),
    count: g._count._all,
  }));
  const totalAmount = statsGroups.reduce((sum, e) => sum + toBase(e), 0);
  // Still owed: recorded but never paid. The ledger posts on payment, so
  // these rows are debt, not spend.
  // A part-paid expense owes only what is left on it.
  const unpaidRowsCount = unpaidGroups.reduce((n, g) => n + g._count._all, 0);
  const unpaidTotal = unpaidGroups.reduce(
    (sum, g) => sum + toBase({ currency: g.currency, exchangeRateToBase: rate(g.exchangeRateToBase), amount: Math.max(0, Number(g._sum.amount ?? 0) - Number(g._sum.paidAmount ?? 0)) }),
    0,
  );

  const thisMonthAmount = spentIn(thisMonthStart);
  const prevMonthTotal = spentIn(prevMonth.start, prevMonth.end);
  const ytdTotal = spentIn(ytdStart);
  const prevYtdTotal = spentIn(prevYtdStart, prevYtdEnd);
  const momDelta = thisMonthAmount - prevMonthTotal;
  const ytdDelta = ytdTotal - prevYtdTotal;

  // Build 6-month trend chart data
  const trendMonths = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(thisYear, thisMonth - (5 - i), 1);
    return {
      key: `${MONTHS_SHORT[d.getMonth()]}${d.getFullYear() !== thisYear ? " '" + String(d.getFullYear()).slice(2) : ""}`,
      yr: d.getFullYear(),
      mo: d.getMonth(),
      amount: 0,
    };
  });
  for (const e of spent) {
    const d = calendarDateIn(e.at, zone);
    const bucket = trendMonths.find((m) => m.yr === d.year && m.mo === d.month - 1);
    if (bucket) bucket.amount += e.amount;
  }
  const trendData = trendMonths.map(({ key, amount }) => ({ key, amount }));

  // Category breakdown (from full filtered dataset, not just the current page)
  const byCategory = CATEGORIES.map((cat) => {
    const items = statsGroups.filter((e) => e.category === cat);
    return {
      cat,
      total: items.reduce((s, e) => s + toBase(e), 0),
      count: items.reduce((n, e) => n + e.count, 0),
    };
  }).filter((x) => x.count > 0);

  async function createExpenseAction(_prev: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const db = orgDb(orgId);
    if (!pageAdmits("/finance/expenses", user)) redirect("/dashboard");

    const description = String(formData.get("description") ?? "").trim();
    const amountRaw = Number(String(formData.get("amount") ?? "").trim());
    const vatRaw = String(formData.get("taxAmount") ?? "").trim();
    const taxAmount = vatRaw ? Number(vatRaw) : 0;
    if (!Number.isFinite(taxAmount) || taxAmount < 0) return { error: "Enter the VAT as a number, or leave it empty." };
    const withhold = formData.get("withhold") === "on";
    const payee = String(formData.get("payee") ?? "").trim().slice(0, 120) || null;
    const payeeTin = String(formData.get("payeeTin") ?? "").trim().slice(0, 20) || null;
    const categoryRaw = String(formData.get("category") ?? "OTHER").trim();
    const methodRaw = String(formData.get("method") ?? "").trim();
    // An expense may be in any currency the business has switched on. Its
    // rate is optional: left empty, the expense is listed under Settings,
    // Currencies as needing one, and counts and posts nothing until it has it.
    const rateRaw = String(formData.get("exchangeRate") ?? "").trim();
    const money = readCurrencyAndRate({ currency: formData.get("currency"), exchangeRate: rateRaw, baseCurrency: org.baseCurrency });
    const rateLeftEmpty = !rateRaw && money.currency !== org.baseCurrency;
    if (money.error && !rateLeftEmpty) return { error: money.error };
    if (money.currency !== org.baseCurrency && !(org.supportedCurrencies as readonly string[]).includes(money.currency)) {
      return { error: `${money.currency} is not switched on. Add it under Settings, Currencies.` };
    }
    // The column holds six whole digits and six decimals.
    if (money.exchangeRateToBase !== null && money.exchangeRateToBase >= 1_000_000) {
      return { error: "That exchange rate is too large." };
    }
    const currency = money.currency;
    const exchangeRateToBase = money.exchangeRateToBase;
    const supplierId = String(formData.get("supplierId") ?? "").trim() || null;
    const reference = String(formData.get("reference") ?? "").trim() || null;
    const notes = String(formData.get("notes") ?? "").trim() || null;
    const paidAtRaw = String(formData.get("paidAt") ?? "").trim();
    const manualNumber = String(formData.get("expenseNumber") ?? "").trim() || null;
    if (manualNumber) {
      const taken = await db.expense.findFirst({ where: { orgId, expenseNumber: manualNumber }, select: { id: true } });
      if (taken) {
        return { error: `Expense number ${manualNumber} already exists — update it and try again.` };
      }
    }

    // Was a bare `return`, so a description of only spaces — which passes the
    // HTML `required` attribute and is then trimmed to "" here — made Save
    // Expense do nothing at all, with no message. Tell the user instead.
    if (!description) {
      return { error: "Enter a description for this expense." };
    }
    if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
      return { error: "Enter an amount greater than zero." };
    }

    if (categoryRaw === "SALARIES" && !can.viewSalaries(user)) {
      return { error: "Ask an administrator to let you record salaries." };
    }
    const category = CATEGORIES.includes(categoryRaw as ExpenseCategory)
      ? (categoryRaw as ExpenseCategory)
      : ("OTHER" as ExpenseCategory);
    const method =
      methodRaw && METHODS.includes(methodRaw as PaymentMethod)
        ? (methodRaw as PaymentMethod)
        : null;
    // A method with no date means paid today, in the business's own day.
    const paidKey = expensePaidDateKey({ method, paidAtRaw, todayKey: eatDateKey(new Date(), org.timezone) });
    const paidAt = paidKey ? paidAtFromDayKey(paidKey, { zone: org.timezone }) : null;
    const dueAtRaw = String(formData.get("dueAt") ?? "").trim();
    const dueAt = dueAtRaw ? new Date(`${dueAtRaw}T12:00:00.000Z`) : null;
    if (dueAt && Number.isNaN(dueAt.getTime())) {
      return { error: "Enter a valid due date." };
    }

    const recorded = await recordExpense({
      orgId,
      baseCurrency: org.baseCurrency,
      actor: user,
      description,
      amount: amountRaw,
      currency,
      exchangeRateToBase,
      category,
      method,
      taxAmount,
      withhold,
      payee,
      payeeTin,
      supplierId,
      reference,
      notes,
      paidAt,
      dueAt,
      manualNumber,
    });
    if (!recorded.ok) return { error: recorded.error };

    revalidatePath("/finance/expenses");
    return null;
  }

  async function markExpensePaidAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
    if (!pageAdmits("/finance/expenses", user)) redirect("/dashboard");

    const fail = (message: string): never =>
      redirect(withBranchParam(`/finance/expenses?error=${encodeURIComponent(message)}`, formData));

    const expenseId = String(formData.get("expenseId") ?? "").trim();
    if (!expenseId) return;
    const methodRaw = String(formData.get("method") ?? "").trim();
    const amountRaw = Number(String(formData.get("amount") ?? "").trim());
    const paidAtRaw = String(formData.get("paidAt") ?? "").trim();
    // Today is now, so a till open today counts it; an earlier day is midday.
    const paidAt = paidAtRaw ? paidAtFromDayKey(paidAtRaw, { zone: org.timezone }) : new Date();
    if (!paidAt) return fail("Enter a valid payment date.");

    // The recorder locks the expense, so of two taps the second sees the
    // balance the first left and gets the balance message, not a double pay.
    await prisma.$transaction(async (tx) => {
      // An expense of another branch is treated as not there (ADR-012).
      const own = await tx.expense.findFirst({ where: { id: expenseId, orgId, ...branchWhere(user), ...expenseScope(user) }, select: { id: true } });
      if (!own) throw new Error("Expense not found.");
      await recordExpensePayment(tx, {
        orgId,
        userId: user.id,
        expenseId,
        amount: amountRaw,
        method: methodRaw || null,
        paidAt,
      });
    }).catch((error: unknown) => {
      // NEXT_REDIRECT (from fail()) must propagate.
      if (error instanceof Error && "digest" in error) throw error;
      fail(error instanceof Error ? error.message : "Could not record the payment.");
    });

    revalidatePath("/finance/expenses");
    revalidatePath("/payables");
  }

  async function updateExpenseAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const db = orgDb(orgId);
    if (!pageAdmits("/finance/expenses", user)) redirect("/dashboard");

    const fail = (message: string): never =>
      redirect(withBranchParam(`/finance/expenses?error=${encodeURIComponent(message)}`, formData));

    const expenseId = String(formData.get("expenseId") ?? "").trim();
    if (!expenseId) return;
    const description = String(formData.get("description") ?? "").trim();
    const amountRaw = Number(String(formData.get("amount") ?? "").trim());
    const vatRaw = String(formData.get("taxAmount") ?? "").trim();
    const taxRaw = vatRaw ? Number(vatRaw) : 0;
    const withhold = formData.get("withhold") === "on";
    const categoryRaw = String(formData.get("category") ?? "").trim();
    const supplierId = String(formData.get("supplierId") ?? "").trim() || null;
    const payee = String(formData.get("payee") ?? "").trim().slice(0, 120) || null;
    const payeeTin = String(formData.get("payeeTin") ?? "").trim().slice(0, 20) || null;
    const reference = String(formData.get("reference") ?? "").trim() || null;
    const notes = String(formData.get("notes") ?? "").trim() || null;
    const dueAtRaw = String(formData.get("dueAt") ?? "").trim();

    if (!description) fail("Enter a description for this expense.");
    if (!Number.isFinite(amountRaw) || amountRaw <= 0) fail("Enter an amount greater than zero.");
    if (!Number.isFinite(taxRaw) || taxRaw < 0) fail("Enter the VAT as a number, or leave it empty.");
    const category = (categoriesFor(user) as readonly string[]).includes(categoryRaw)
      ? (categoryRaw as ExpenseCategory)
      : fail("Pick a valid category.");
    const dueAt = dueAtRaw ? new Date(`${dueAtRaw}T12:00:00.000Z`) : null;
    if (dueAt && Number.isNaN(dueAt.getTime())) fail("Enter a valid due date.");
    if (supplierId) {
      const supplier = await db.supplier.findFirst({ where: { id: supplierId }, select: { id: true } });
      if (!supplier) fail("That supplier was not found.");
    }

    const existing = await db.expense.findFirst({
      where: { id: expenseId, ...branchWhere(user), ...expenseScope(user) },
      select: {
        id: true, expenseNumber: true, paidAt: true, paidAmount: true, amount: true, category: true,
        taxAmount: true, withholdingAmount: true, bookedAt: true, voidedAt: true,
      },
    });
    if (!existing) return;
    if (existing.voidedAt) fail(`${existing.expenseNumber} is void.`);
    const nothingPaid = !existing.paidAt && existing.paidAmount === 0;
    // Money already paid keeps its amount, VAT and tax withheld: the payments
    // carry their shares of them. Unpaid, all three may change.
    const amount = nothingPaid ? amountRaw : existing.amount;
    const taxAmount = nothingPaid ? Math.round(taxRaw * 100) / 100 : existing.taxAmount;
    const withholdingAmount = nothingPaid ? (withhold ? withholdingFor(amount, taxAmount) : 0) : existing.withholdingAmount;
    if (taxAmount >= amount) fail("The VAT must be less than the amount.");
    // Part paid with no VAT or tax withheld (owner 2026-12-08, finding 29):
    // the amount may come down to what has been paid and no lower; brought
    // down to exactly that, the expense is paid, dated by its last payment.
    const partPaidAmount = !existing.paidAt && existing.paidAmount > 0 && existing.taxAmount === 0 && existing.withholdingAmount === 0 && amountRaw !== existing.amount;
    if (partPaidAmount && amountRaw < existing.paidAmount) {
      fail(`${existing.paidAmount.toLocaleString()} has already been paid on ${existing.expenseNumber}, so the amount can't be lower than that.`);
    }
    const newAmount = partPaidAmount ? amountRaw : amount;
    const moneyChanged = newAmount !== existing.amount || taxAmount !== existing.taxAmount || withholdingAmount !== existing.withholdingAmount;
    const categoryChanged = category !== existing.category;

    const data: Prisma.ExpenseUncheckedUpdateManyInput = {
      description, category, supplierId, payee, payeeTin, reference, notes, dueAt,
      amount: newAmount, taxAmount, withholdingAmount,
    };

    await prisma.$transaction(async (tx) => {
      await refuseSalariesExpense(tx, orgId, expenseId);
      // What the books already hold in a closed month stays as it is.
      if ((moneyChanged || categoryChanged) && (await expenseInClosedBooks(tx, orgId, expenseId))) {
        throw new Error(`${existing.expenseNumber} is in closed books, so its amount, VAT and category stay.`);
      }
      if (partPaidAmount && amountRaw <= existing.paidAmount) {
        const last = await tx.expensePayment.findFirst({ where: { orgId, expenseId }, orderBy: { paidAt: "desc" }, select: { paidAt: true } });
        data.paidAt = last?.paidAt ?? new Date();
      }
      const updated = await tx.expense.updateMany({ where: { id: expenseId, orgId, ...branchWhere(user), ...expenseScope(user) }, data });
      if (!updated.count) throw new Error("Expense not found.");
      // The books follow: booked as owed again, and anything posted on cash
      // basis moved to the new category's account on its own date.
      if (existing.bookedAt && (moneyChanged || categoryChanged)) {
        await bookExpense(tx, { orgId, userId: user.id, expenseId, replace: true });
      }
      if (categoryChanged) {
        await moveExpenseCategory(tx, { orgId, userId: user.id, expenseId, from: existing.category, to: category });
      }
    }).catch((error: unknown) => {
      if (error instanceof Error && "digest" in error) throw error;
      fail(error instanceof Error ? error.message : "Could not save the expense.");
    });

    const changes = [
      newAmount !== existing.amount ? `amount ${existing.amount.toLocaleString()} to ${newAmount.toLocaleString()}` : null,
      taxAmount !== existing.taxAmount ? `VAT ${existing.taxAmount.toLocaleString()} to ${taxAmount.toLocaleString()}` : null,
      withholdingAmount !== existing.withholdingAmount ? `tax withheld ${existing.withholdingAmount.toLocaleString()} to ${withholdingAmount.toLocaleString()}` : null,
      categoryChanged ? `category ${CATEGORY_LABELS[existing.category]} to ${CATEGORY_LABELS[category]}` : null,
    ].filter(Boolean);
    await writeSystemAuditEvent({
      // The business's own audit screen lists only its own rows: without
      // orgId this was saved for nobody (owner, 2026-12-20).
      orgId,
      entityType: "Expense",
      entityId: expenseId,
      action: "EXPENSE_UPDATED",
      summary: `${existing.expenseNumber} — ${description} updated${changes.length ? `: ${changes.join(", ")}` : ""}`,
      actorUserId: user.id,
    }).catch(() => {});

    revalidatePath("/finance/expenses");
    revalidatePath("/payout-followups");
    // Close the edit dialog: a plain revalidate would leave ?edit= set.
    redirect(withBranchParam("/finance/expenses", formData));
  }

  const canWrite = pageAdmits("/finance/expenses", user);
  // Void and delete: administrators, as deleting always was.
  const canCorrect = user.role === "ADMIN";
  const todayInput = eatDateKey();

  const menuField =
    "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.75rem]";

  // Made by Salaries (ADR-017): opened there, where it can be undone.
  type ExpenseRow = (typeof expenses)[number];
  const payMonth = (e: ExpenseRow) => (e.payslip ?? e.payslipsPaye[0] ?? e.payslipsNssf[0])?.month;
  const fromSalaries = (e: ExpenseRow) => Boolean(e.staffAdvance || payMonth(e));
  const opensSalaries = canFollow("/finance/salaries", user);
  const openHref = (e: ExpenseRow): string | null => {
    if (e.voidedAt) return null;
    if (!fromSalaries(e)) return canWrite ? filterUrl({ edit: e.id }) : null;
    if (!opensSalaries) return null;
    return e.staffAdvance ? `/finance/salaries?advance=${e.staffAdvance.staffPayId}` : `/finance/salaries/${payMonth(e)}`;
  };

  // Named so the same actions menu renders in the desktop table AND mobile card.
  // Mark-paid is a finance action (anyone who can write); void and delete stay ADMIN.
  // Text editing lives in the ?edit= dialog below, not in this menu.
  const renderExpenseActions =
    canCorrect || canWrite
      ? (expense: (typeof expenses)[number]) => expense.voidedAt ? null : (
          <RowActionsMenu label="Expense actions">
            {openHref(expense) ? (
              <MenuActionLink href={openHref(expense)!} icon="open">{fromSalaries(expense) ? "Open in Salaries" : "Edit details"}</MenuActionLink>
            ) : null}
            {!expense.paidAt && canWrite ? (
              <form action={markExpensePaidAction} className="space-y-2 border-b border-[var(--line)] px-3 py-2.5">
                <input type="hidden" name="expenseId" value={expense.id} />
                {branchHidden}
                <p className="text-[0.75rem] font-semibold text-[var(--ink)]">
                  Still to pay: {expense.currency} {(expense.amount - expense.paidAmount).toLocaleString()}
                  {expense.paidAmount > 0 ? ` (paid ${expense.paidAmount.toLocaleString()} so far)` : ""}
                </p>
                {expense.withholdingAmount > 0 ? (
                  <p className="text-[0.75rem] text-[var(--ink-muted)]">6% of it is held back for URA.</p>
                ) : null}
                <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                  Amount paid
                  {/* No min/max/step: native constraints can refuse to submit
                      with no visible feedback (fractional dues, float dust),
                      and the server already rejects non-positive and
                      over-balance amounts with an error banner. */}
                  <input
                    name="amount"
                    type="number"
                    step="any"
                    required
                    defaultValue={expense.amount - expense.paidAmount}
                    className={menuField}
                  />
                </label>
                <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                  Date paid
                  <input aria-label="Date paid"
                    name="paidAt"
                    type="date"
                    defaultValue={todayInput}
                    required
                    className={menuField}
                  />
                </label>
                <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                  How it was paid
                  <select aria-label="Method"
                    name="method"
                    defaultValue={expense.method ?? "CASH"}
                    className={menuField}
                  >
                    {METHODS.map((m) => (
                      <option key={m} value={m}>{enumLabel(m, m)}</option>
                    ))}
                  </select>
                </label>
                <SubmitButton
                  bare
                  className="w-full rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[0.75rem] font-bold text-black disabled:opacity-60"
                  pendingLabel="Recording…"
                >
                  Record payment
                </SubmitButton>
              </form>
            ) : null}
            {canCorrect && !fromSalaries(expense) ? (
              <form action={voidExpenseAction} className="space-y-2 border-b border-[var(--line)] px-3 py-2.5">
                <input type="hidden" name="expenseId" value={expense.id} />
                {branchHidden}
                <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
                  Why void it
                  <input name="reason" required maxLength={300} className={menuField} />
                </label>
                <ConfirmSubmitButton
                  message={`Void expense ${expense.expenseNumber}? It stays on file and comes out of the books.`}
                  className="w-full rounded-lg border border-red-400/40 px-3 py-1.5 text-[0.75rem] font-semibold text-red-600 dark:text-red-400"
                >
                  Void
                </ConfirmSubmitButton>
              </form>
            ) : null}
            {canCorrect && !fromSalaries(expense) && !expense.paidAt && expense.paidAmount === 0 ? (
              <MenuDestructiveRow>
                <form action={deleteExpenseAction}>
                  <input type="hidden" name="expenseId" value={expense.id} />
                  {branchHidden}
                  <ConfirmSubmitButton
                    message={`Delete expense ${expense.expenseNumber}? This cannot be undone.`}
                    className="w-full text-left text-[0.75rem] text-red-600 dark:text-red-400"
                  >
                    Delete
                  </ConfirmSubmitButton>
                </form>
              </MenuDestructiveRow>
            ) : null}
          </RowActionsMenu>
        )
      : undefined;

  const filterUrl = (params: Record<string, string | undefined>) => {
    const base = new URLSearchParams();
    const nextCat = params.category !== undefined ? params.category : catFilter;
    const nextQ = params.q !== undefined ? params.q : q;
    // period was accepted as an argument and then ignored, so all four chips
    // produced the same URL and none of them could ever become active.
    const nextPeriod =
      params.period !== undefined ? params.period : periodFilter !== "all" ? periodFilter : "";
    const nextStatus =
      params.status !== undefined ? params.status : statusFilter !== "all" ? statusFilter : "";
    const nextSort = params.sort !== undefined ? params.sort : sort !== "newest" ? sort : "";
    const nextEdit = params.edit !== undefined ? params.edit : editId ?? "";
    if (nextCat) base.set("category", nextCat);
    if (nextQ) base.set("q", nextQ);
    if (nextPeriod) base.set("period", nextPeriod);
    if (nextStatus) base.set("status", nextStatus);
    if (nextSort) base.set("sort", nextSort);
    if (nextEdit) base.set("edit", nextEdit);
    if (branchView.picked) base.set("branch", branchView.picked);
    const s = base.toString();
    return `/finance/expenses${s ? `?${s}` : ""}`;
  };

  const topCategory =
    byCategory.length > 0 ? [...byCategory].sort((a, b) => b.total - a.total)[0] : null;

  const expensesHrefFilters = {
    category: catFilter ?? "",
    q,
    period: periodFilter !== "all" ? periodFilter : "",
    status: statusFilter !== "all" ? statusFilter : "",
    sort: sort !== "newest" ? sort : "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
    branch: branchView.picked ?? "",
  };
  const expensesHref = pageHrefBuilder("/finance/expenses", expensesHrefFilters);
  const expensesHrefSize = sizeHrefBuilder("/finance/expenses", expensesHrefFilters);

  // Edit-dialog target: loaded only when ?edit= is set, org-scoped.
  const editExpense = editId && canWrite
    ? await db.expense.findFirst({
        where: { id: editId, orgId: user.orgId ?? "", ...branchWhere(user), ...expenseScope(user), AND: { NOT: MADE_BY_SALARIES } },
        select: {
          id: true, expenseNumber: true, description: true, category: true,
          amount: true, paidAt: true, paidAmount: true, dueAt: true, reference: true,
          notes: true, supplierId: true, taxAmount: true, withholdingAmount: true,
          payee: true, payeeTin: true, currency: true, voidedAt: true,
          supplier: { select: { tin: true } },
          files: { select: { id: true, fileName: true, sizeBytes: true }, orderBy: { uploadedAt: "asc" } },
        },
      }).catch(readFailed("(app)/finance/expenses/page.tsx", null))
    : null;
  // Paid, or part paid with VAT or tax withheld: the payments carry those
  // shares, so the amount stays (updateExpenseAction keeps it either way).
  const amountLocked = Boolean(
    editExpense && (editExpense.paidAt || (editExpense.paidAmount > 0 && (editExpense.taxAmount > 0 || editExpense.withholdingAmount > 0))),
  );

  const monthsWithSpend = trendData.filter((d) => d.amount > 0).length;
  const periodLabel =
    periodFilter === "this_month" ? "this month"
    : periodFilter === "last_month" ? "last month"
    : periodFilter === "ytd" ? "this year so far"
    : null;
  // What the list is narrowed to, said in words beside the total.
  const narrowedTo = [catFilter ? CATEGORY_LABELS[catFilter] : null, periodLabel].filter(Boolean).join(", ");

  // Paid, part paid or unpaid, with the date that matters under it.
  const paidState = (expense: (typeof expenses)[number]) =>
    expense.voidedAt ? (
      <span>
        <StatusBadge tone="neutral">Void</StatusBadge>
        {expense.voidReason ? <span className="mt-0.5 block max-w-[12rem] truncate text-[0.75rem] text-[var(--ink-muted)]" title={expense.voidReason}>{expense.voidReason}</span> : null}
      </span>
    ) : expense.paidAt ? (
      <span>
        <StatusBadge tone="success">Paid</StatusBadge>
        <span className="mt-0.5 block text-[0.75rem] text-[var(--ink-muted)]">{fmt(expense.paidAt)}</span>
      </span>
    ) : expense.paidAmount > 0 ? (
      <span>
        <StatusBadge tone="warning">Part paid</StatusBadge>
        <span className="mt-0.5 block text-[0.75rem] text-[var(--ink-muted)]">
          {expense.currency} {expense.paidAmount.toLocaleString()} of {expense.amount.toLocaleString()}
        </span>
        {expense.dueAt ? (
          <span className="mt-0.5 block text-[0.75rem] text-[var(--ink-muted)]">Due {fmt(expense.dueAt)}</span>
        ) : null}
      </span>
    ) : (
      <span>
        <StatusBadge tone="warning">Unpaid</StatusBadge>
        {expense.dueAt ? (
          <span className="mt-0.5 block text-[0.75rem] text-[var(--ink-muted)]">Due {fmt(expense.dueAt)}</span>
        ) : null}
      </span>
    );
  const paidBadge = (expense: (typeof expenses)[number]) =>
    expense.voidedAt ? (
      <StatusBadge tone="neutral">Void</StatusBadge>
    ) : expense.paidAt ? (
      <StatusBadge tone="success">Paid</StatusBadge>
    ) : (
      <StatusBadge tone="warning">{expense.paidAmount > 0 ? "Part paid" : "Unpaid"}</StatusBadge>
    );
  // The quieter facts on a phone card's second line.
  const phoneFacts = (expense: (typeof expenses)[number]) =>
    [
      CATEGORY_LABELS[expense.category],
      expense.payee ?? expense.supplier?.name ?? null,
      expense.paidAt
        ? fmt(expense.paidAt)
        : expense.paidAmount > 0
          ? `${(expense.amount - expense.paidAmount).toLocaleString()} left`
          : null,
      !expense.paidAt && expense.dueAt ? `due ${fmt(expense.dueAt)}` : null,
    ].filter(Boolean).join(", ");

  const filterForm = (
    <FilterDisclosure active={Boolean(catFilter) || periodFilter !== "all" || sort !== "newest"}>
      <form method="GET" action="/finance/expenses" className="space-y-2">
        {q ? <input type="hidden" name="q" value={q} /> : null}
        {statusFilter !== "all" ? <input type="hidden" name="status" value={statusFilter} /> : null}
        {branchHidden}
        <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
          Period
          <select name="period" defaultValue={periodFilter === "all" ? "" : periodFilter} className={`mt-1 ${filterCtrl}`}>
            <option value="">All time</option>
            <option value="this_month">This month</option>
            <option value="last_month">Last month</option>
            <option value="ytd">This year so far</option>
          </select>
        </label>
        <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
          Category
          <select name="category" defaultValue={catFilter ?? ""} className={`mt-1 ${filterCtrl}`}>
            <option value="">All categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>{CATEGORY_LABELS[cat]}</option>
            ))}
          </select>
        </label>
        <label className="block text-[0.75rem] font-medium text-[var(--ink-muted)]">
          Sort by
          <select name="sort" defaultValue={sort} className={`mt-1 ${filterCtrl}`}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="due">Due first</option>
          </select>
        </label>
        <div className="flex items-center gap-2 pt-1">
          <SubmitButton bare className="btn-premium-secondary rounded-lg px-3 py-1.5 text-[0.8125rem]">Apply</SubmitButton>
          <Link href={resetHref} className="text-[0.8125rem] text-[var(--ink-muted)] hover:text-[var(--ink)]">Reset</Link>
        </div>
      </form>
    </FilterDisclosure>
  );
  // The download covers the period the list is showing. It used to be this
  // month whatever was on screen.
  const pad = (n: number) => String(n).padStart(2, "0");
  const exportPeriod =
    periodFilter === "this_month" ? { month: `${thisYear}-${pad(thisMonth + 1)}`, words: "this month's" }
    : periodFilter === "last_month" ? { month: `${prevMonthStart.getFullYear()}-${pad(prevMonthStart.getMonth() + 1)}`, words: "last month's" }
    : { month: String(thisYear), words: "this year's" };
  const otherLinks = !seesAll ? null : (
    <RowActionsMenu label="More">
      <MenuActionLink href="/finance/recurring-expenses" icon="calendar">Repeating expenses</MenuActionLink>
      <MenuActionLink href="/finance/reports/pl" icon="open">Profit and loss</MenuActionLink>
      {/* Same rule as /api/reports/export for expenses: operations staff see the list but not the file. */}
      {can.runFinancialReports(user) && can.exportData(user) ? (
        <MenuActionLink href={`/api/reports/export?type=expenses&month=${exportPeriod.month}${branchQuery(branchView)}`} icon="download">
          Export {exportPeriod.words} expenses
        </MenuActionLink>
      ) : null}
    </RowActionsMenu>
  );
  const dialogProps = {
    action: createExpenseAction,
    categories: categories.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })),
    methods: METHODS.map((m) => ({ value: m, label: enumLabel(m, m) })),
    suppliers: suppliers.map((s) => ({ id: s.id, name: s.name })),
    currency,
    currencies: [currency, ...orgCurrencies.filter((code) => code !== currency)],
    today: eatDateKey(new Date(), await loadOrgZone(user.orgId)),
  };

  const editLabel = "block text-[0.8125rem] font-medium text-[var(--ink)]";
  const editField =
    "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] outline-none focus:border-[var(--accent)]/50";

  return (
    <section className="space-y-4">
      {sp.error ? (
        <p className="rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-[0.8125rem] font-medium text-red-600 dark:text-red-400">
          {sp.error}
        </p>
      ) : null}

      {branchView.showPicker ? (
        <div className="flex justify-end max-sm:justify-stretch">
          <BranchPicker options={branchView.options} value={branchView.picked} className="max-sm:flex-1" />
        </div>
      ) : branchView.showLimitNote && branchView.branchName ? (
        <BranchNote name={branchView.branchName} className="text-right max-sm:text-left" />
      ) : null}

      {seesAll ? <StatCards
        cards={[
          {
            label: "This month",
            value: formatMoneyCompact(thisMonthAmount, currency),
            sub:
              prevMonthTotal > 0
                ? `${formatMoneyCompact(Math.abs(momDelta), currency)} ${momDelta > 0 ? "more" : "less"} than last month`
                : undefined,
          },
          {
            label: `This year (${thisYear})`,
            value: formatMoneyCompact(ytdTotal, currency),
            sub:
              prevYtdTotal > 0
                ? `${formatMoneyCompact(Math.abs(ytdDelta), currency)} ${ytdDelta > 0 ? "more" : "less"} than this time in ${thisYear - 1}`
                : undefined,
          },
          {
            label: "Still to pay",
            value: unpaidRowsCount > 0 ? formatMoneyCompact(unpaidTotal, currency) : "—",
            sub: unpaidRowsCount > 0 ? `${unpaidRowsCount} unpaid` : "Nothing to pay",
            muted: unpaidRowsCount === 0,
            href: filterUrl({ status: "unpaid", edit: "" }),
          },
          {
            label: "Average a month",
            value:
              monthsWithSpend > 0
                ? formatMoneyCompact(
                    trendData.reduce((s, d) => s + d.amount, 0) / Math.max(1, monthsWithSpend),
                    currency,
                  )
                : "—",
            sub: "Last 6 months",
          },
        ]}
      /> : null}

      <DocListToolbar
        action="/finance/expenses"
        q={q}
        hidden={{
          category: catFilter ?? "",
          period: periodFilter !== "all" ? periodFilter : "",
          status: statusFilter !== "all" ? statusFilter : "",
          sort: sort !== "newest" ? sort : "",
          branch: branchView.picked ?? "",
        }}
        clearHref={filterUrl({ q: "" })}
        label="Search expenses"
        placeholder="Search description, number or receipt"
        phonePlaceholder="Search expenses"
        navLabel="Filter by payment"
        tabs={[
          { key: "all", label: "All", href: filterUrl({ status: "" }), count: allCount, active: statusFilter === "all" },
          { key: "unpaid", label: "Unpaid", href: filterUrl({ status: "unpaid" }), count: unpaidCount, active: statusFilter === "unpaid" },
          { key: "paid", label: "Paid", href: filterUrl({ status: "paid" }), count: allCount - unpaidCount, active: statusFilter === "paid" },
          ...(voidCount > 0 || statusFilter === "void"
            ? [{ key: "void", label: "Void", href: filterUrl({ status: "void" }), count: voidCount, active: statusFilter === "void" }]
            : []),
        ]}
        extra={<>{filterForm}{otherLinks}</>}
        primary={
          canWrite ? (
            <CreateExpenseDialog {...dialogProps} triggerClassName="btn-premium cursor-pointer rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold" />
          ) : undefined
        }
        phonePrimary={
          canWrite ? (
            <CreateExpenseDialog {...dialogProps} triggerClassName="btn-premium shrink-0 cursor-pointer rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold" />
          ) : undefined
        }
        phoneExtra={<>{filterForm}{otherLinks}</>}
      />

      <DataTable stickyHeader
        rows={expenses}
        getRowKey={(expense) => expense.id}
        empty={
          q || catFilter || statusFilter !== "all" || periodFilter !== "all" ? (
            <>No expenses match. <Link href={resetHref} className="text-[var(--accent)] hover:underline">Show all expenses</Link></>
          ) : (
            "No expenses recorded yet."
          )
        }
        columns={[
          // What it was for first; the expense number and date are the
          // reference under it, so the description gets the room it needs.
          {
            key: "description",
            header: "Expense",
            cell: (expense) => (
              <div className="min-w-[14rem] max-w-[22rem]">
                {openHref(expense) ? (
                  <Link href={openHref(expense)!} className="line-clamp-2 font-semibold text-[var(--ink)] hover:underline" title={expense.description}>{expense.description}</Link>
                ) : (
                  <p className="line-clamp-2 font-semibold text-[var(--ink)]" title={expense.description}>{expense.description}</p>
                )}
                <p className="flex flex-wrap gap-x-2 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                  <span className="mono">{docNo(expense.expenseNumber)}</span>
                  <span>{fmt(expense.createdAt)}</span>
                  {expense.reference ? <span>Receipt {expense.reference}</span> : null}
                  {expense._count.files > 0 ? <span>{expense._count.files === 1 ? "1 file" : `${expense._count.files} files`}</span> : null}
                </p>
                {expense.notes ? <p className="truncate text-[0.75rem] text-[var(--ink-muted)]" title={expense.notes}>{expense.notes}</p> : null}
              </div>
            ),
          },
          {
            key: "category",
            header: "Category",
            className: "whitespace-nowrap text-[var(--ink-muted)]",
            cell: (expense) => CATEGORY_LABELS[expense.category],
          },
          {
            key: "supplier",
            header: "Paid to",
            className: "text-[var(--ink-muted)]",
            cell: (expense) => expense.payee ?? expense.supplier?.name ?? "—",
          },
          {
            key: "method",
            header: "How paid",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
            cell: (expense) => enumLabel(expense.method),
          },
          {
            key: "paid",
            header: "Status",
            className: "whitespace-nowrap",
            cell: (expense) => paidState(expense),
          },
          {
            key: "amount",
            header: "Amount",
            align: "right",
            className: "whitespace-nowrap tabular-nums",
            cell: (expense) => (
              <span className={`font-semibold tabular-nums text-[var(--ink)] ${expense.voidedAt ? "line-through opacity-60" : ""}`}>
                {expense.currency} {expense.amount.toLocaleString()}
                <NeedsRateNote row={expense} baseCurrency={currency} />
                {expense.taxAmount > 0 ? <span className="block text-[0.75rem] font-normal text-[var(--ink-muted)]">VAT {expense.taxAmount.toLocaleString()}</span> : null}
              </span>
            ),
          },
          {
            key: "by",
            header: "Recorded by",
            headerClassName: "hidden xl:table-cell",
            className: "hidden whitespace-nowrap text-[var(--ink-muted)] xl:table-cell",
            cell: (expense) => expense.createdBy.name,
          },
        ]}
        actions={renderExpenseActions}
        renderMobileCard={(expense) => {
          const lines = (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <p className="line-clamp-2 min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)]">{expense.description}</p>
                <p className="shrink-0 text-right text-[0.9375rem] font-bold tabular-nums text-[var(--ink)]">{expense.currency} {expense.amount.toLocaleString()}<NeedsRateNote row={expense} baseCurrency={currency} /></p>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                <p className="text-[var(--ink-muted)] [overflow-wrap:anywhere]">{phoneFacts(expense)}</p>
                <span className="shrink-0">{paidBadge(expense)}</span>
              </div>
            </>
          );
          return (
            <div className="relative">
              {openHref(expense) ? (
                <Link href={openHref(expense)!} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">{lines}</Link>
              ) : (
                <div className="px-4 py-3 pr-14">{lines}</div>
              )}
              {renderExpenseActions ? (
                <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderExpenseActions(expense)}</div>
              ) : null}
            </div>
          );
        }}
      />

      {/* Voided money was never spent: no total under the Void tab. */}
      {seesAll && total > 0 && statusFilter !== "void" ? (
        <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
          <span>
            {total} expense{total !== 1 ? "s" : ""}
            {narrowedTo ? ` (${narrowedTo})` : ""}
            {topCategory ? `, most spent on ${CATEGORY_LABELS[topCategory.cat]}: ${formatMoneyCompact(topCategory.total, currency)}` : ""}
          </span>
          <span className="font-semibold tabular-nums text-[var(--ink)]">
            {can.viewSalaries(user) ? "Total" : "Total without salaries"}: {currency} {totalAmount.toLocaleString()}
          </span>
        </p>
      ) : null}

      <TablePagination
        page={pageView.page}
        totalPages={pageView.totalPages}
        rangeStart={pageView.rangeStart}
        rangeEnd={pageView.rangeEnd}
        total={pageView.total}
        unit="expenses"
        hrefForPage={expensesHref}
        pageSize={pageSize}
        hrefForSize={expensesHrefSize}
      />

      {editExpense && !editExpense.voidedAt ? (
        <EditDialog title={`Edit ${editExpense.expenseNumber}`} closeHref={resetHref}>
          <form action={updateExpenseAction} className="space-y-3">
            <input type="hidden" name="expenseId" value={editExpense.id} />
            {branchHidden}
            <label className={editLabel}>
              Description <span className="text-red-500">*</span>
              <input
                name="description"
                required
                defaultValue={editExpense.description}
                className={editField}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className={editLabel}>
                Category
                <select
                  name="category"
                  defaultValue={editExpense.category}
                  className={editField}
                >
                  {categories.map((c) => (
                    <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
                  ))}
                </select>
              </label>
              <label className={editLabel}>
                {amountLocked ? "Amount (paid, cannot change)" : <>Amount <span className="text-red-500">*</span></>}
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  defaultValue={editExpense.amount}
                  readOnly={amountLocked}
                  title={amountLocked ? "A paid expense keeps its amount. An administrator can void it." : undefined}
                  className={`${editField} read-only:opacity-60`}
                />
              </label>
            </div>
            {/* Paid in part or whole: the payments carry their shares of the VAT and tax withheld. */}
            <div className="grid grid-cols-2 gap-3">
              <label className={editLabel}>
                VAT in the amount
                <input
                  name="taxAmount"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={editExpense.taxAmount || ""}
                  readOnly={editExpense.paidAmount > 0 || Boolean(editExpense.paidAt)}
                  className={`${editField} read-only:opacity-60`}
                />
              </label>
              <label className={`${editLabel} flex items-end gap-2 pb-2`}>
                <input
                  type="checkbox"
                  name="withhold"
                  defaultChecked={editExpense.withholdingAmount > 0}
                  disabled={editExpense.paidAmount > 0 || Boolean(editExpense.paidAt)}
                  className="h-4 w-4"
                />
                Withhold 6% for URA
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className={editLabel}>
                Paid to
                <input name="payee" maxLength={120} defaultValue={editExpense.payee ?? ""} className={editField} />
              </label>
              <label className={editLabel}>
                TIN
                <input name="payeeTin" maxLength={20} defaultValue={editExpense.payeeTin ?? ""} placeholder={editExpense.supplier?.tin ?? undefined} className={editField} />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className={editLabel}>
                Due date
                <input aria-label="Due date"
                  name="dueAt"
                  type="date"
                  defaultValue={editExpense.dueAt ? eatDateKey(new Date(editExpense.dueAt)) : ""}
                  className={editField}
                />
              </label>
              <label className={editLabel}>
                Receipt or invoice number
                <input aria-label="Reference"
                  name="reference"
                  defaultValue={editExpense.reference ?? ""}
                  className={editField}
                />
              </label>
            </div>
            {suppliers.length > 0 ? (
              <label className={editLabel}>
                Supplier
                <select
                  name="supplierId"
                  defaultValue={editExpense.supplierId ?? ""}
                  className={editField}
                >
                  <option value="">None</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className={editLabel}>
              Notes
              <input
                name="notes"
                defaultValue={editExpense.notes ?? ""}
                className={editField}
              />
            </label>
            <SubmitButton bare className="btn-premium w-full rounded-lg px-3 py-2 text-sm font-bold">
              Save changes
            </SubmitButton>
          </form>
          <div className="mt-4 space-y-2 border-t border-[var(--line)] pt-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[0.8125rem] font-medium text-[var(--ink)]">Receipt</p>
              <ExpenseFileUpload expenseId={editExpense.id} />
            </div>
            {editExpense.files.map((file) => (
              <div key={file.id} className="flex items-center justify-between gap-2 text-[0.8125rem]">
                <a href={`/api/finance/expense-files/${file.id}`} target="_blank" rel="noreferrer" className="min-w-0 truncate text-[var(--accent)] hover:underline">{file.fileName}</a>
                <span className="flex shrink-0 items-center gap-2 text-[0.75rem] text-[var(--ink-muted)]">
                  {fileSizeLabel(file.sizeBytes)}
                  <form action={removeExpenseFileAction}>
                    <input type="hidden" name="fileId" value={file.id} />
                    <ConfirmSubmitButton message={`Remove ${file.fileName}?`} className="text-red-600 hover:underline dark:text-red-400">Remove</ConfirmSubmitButton>
                  </form>
                </span>
              </div>
            ))}
          </div>
        </EditDialog>
      ) : null}
    </section>
  );
}


import { pageAdmits } from "@/lib/nav/page-guards";
import Link from "next/link";
import { parseSupportedCurrencies, readCurrencyAndRate, rowToBase } from "@/lib/currency";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { ExpenseCategory, PaymentMethod } from "@prisma/client";
import { Prisma } from "@prisma/client";

import { can } from "@/lib/permissions";
import { orgDb } from "@/lib/db";
import { nextExpenseNumber } from "@/lib/commercial/org-number";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { prisma } from "@/lib/prisma";
import { findRecentDuplicate } from "@/lib/dedup";
import { postExpensePayment, reverseJournalEntry } from "@/lib/accounting/post";
import {
  expenseLedgerAmount,
  expenseLedgerDescription,
  expensePaidOnRecordReference,
  recordExpensePayment,
} from "@/lib/commercial/expense-payments";
import { branchForNewRecord, branchWhere } from "@/lib/branches/scope";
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
import { icontains } from "@/lib/db/search";
import { CreateExpenseDialog, type ExpenseFormState } from "./CreateExpenseDialog";
import { EditDialog } from "@/components/ui/EditDialog";

export const dynamic = "force-dynamic";
import { eatDateKey } from "@/lib/date-eat";
import { expensePaidDateKey } from "@/lib/finance/expense-paid-date";
import { calendarDateIn, startOfMonthIn } from "@/lib/date-ranges";
import { loadExpensePaymentEvents } from "@/lib/finance/period-figures";
import { loadOrgZone } from "@/lib/org-zone";
import { docNo } from "@/lib/document-number-display";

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

  const sp = await searchParams;
  const catFilter = CATEGORIES.includes(sp.category as ExpenseCategory)
    ? (sp.category as ExpenseCategory)
    : undefined;
  const q = sp.q?.trim() ?? "";
  const editId = sp.edit?.trim() || null;
  const periodFilter = (sp.period ?? "all") as "all" | "this_month" | "last_month" | "ytd";
  const statusFilter = (sp.status ?? "all") as "all" | "paid" | "unpaid";
  const sort = sp.sort === "oldest" ? "oldest" : sp.sort === "due" ? "due" : "newest";
  const page = parsePage(sp.page);
  const pageSize = parsePageSize(sp.size);
  // ADR-012: someone who sees every branch may narrow the list and its totals
  // to one with ?branch=<id>; a limited person always gets their own.
  const branchView = await resolveBranchView(orgId, user, sp.branch);
  const branchHidden = branchView.picked ? <input type="hidden" name="branch" value={branchView.picked} /> : null;
  const resetHref = `/finance/expenses${branchQuery(branchView, "?")}`;

  const now = new Date();
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth();

  const prevMonthStart = new Date(thisYear, thisMonth - 1, 1);
  const prevMonthEnd = new Date(thisYear, thisMonth, 0, 23, 59, 59);
  const _thisMonthStart = new Date(thisYear, thisMonth, 1);

  // The period chips have never narrowed anything: `periodFilter` was read from
  // the URL and used only to highlight the active chip, and `where` referenced
  // no date at all. Clicking "This month" reloaded the identical list, so the
  // chips looked like a filter and behaved like decoration.
  const periodRange: { gte?: Date; lte?: Date } | null =
    periodFilter === "this_month" ? { gte: new Date(thisYear, thisMonth, 1) }
    : periodFilter === "last_month" ? { gte: prevMonthStart, lte: prevMonthEnd }
    : periodFilter === "ytd" ? { gte: new Date(thisYear, 0, 1) }
    : null;

  // Everything but the paid/unpaid split, which the tabs count against.
  // Period and search are ANDed: both used to set OR, so a search
  // silently dropped the period.
  // A staff member with a branch sees that branch's expenses only (ADR-012).
  const baseWhere: Prisma.ExpenseWhereInput = {
    ...branchView.where,
    ...(catFilter ? { category: catFilter } : {}),
    AND: [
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
  const where: Prisma.ExpenseWhereInput = {
    ...baseWhere,
    ...(statusFilter === "paid" ? { paidAt: { not: null } } : {}),
    ...(statusFilter === "unpaid" ? { paidAt: null } : {}),
  };

  const [expenses, statsRows, total, suppliers, allCount, unpaidCount] =
    await Promise.all([
      db.expense.findMany({
        where,
        include: {
          supplier: { select: { id: true, name: true } },
          createdBy: { select: { name: true } },
        },
        orderBy: sort === "oldest" ? { createdAt: "asc" } : sort === "due" ? { dueAt: "asc" } : { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      // Whole-dataset KPIs: totalAmount, thisMonthAmount (paidAt ?? createdAt
      // fallback isn't SQL-aggregatable) and byCategory are computed in JS from
      // this slim, filter-scoped fetch so they don't reflect only the page.
      db.expense.findMany({
        where,
        select: { amount: true, paidAmount: true, currency: true, exchangeRateToBase: true, paidAt: true, createdAt: true, category: true },
      }),
      db.expense.count({ where }),
      db.supplier
        .findMany({ where: {}, select: { id: true, name: true }, orderBy: { name: "asc" } })
        .catch(() => [] as { id: string; name: string }[]),
      // Tab counts under the same category, period and search.
      db.expense.count({ where: baseWhere }),
      db.expense.count({ where: { ...baseWhere, paidAt: null } }),
    ]);

  // The organisation's own currency, not a literal. A tenant whose books are
  // kept in KES was shown every figure on this page labelled UGX.
  const orgMoney = await prisma.organization.findUnique({
    where: { id: user.orgId ?? "" },
    select: { baseCurrency: true, supportedCurrencies: true },
  }).catch(() => null);
  const currency = orgMoney?.baseCurrency ?? "UGX";
  // Spend is what was paid, when it was paid: each payment on its own date, in
  // the business's months, the same figure the profit takes off (finding 29).
  const zone = await loadOrgZone(user.orgId);
  const thisMonthStart = startOfMonthIn(now, zone);
  const prevMonth = { start: startOfMonthIn(now, zone, -1), end: new Date(thisMonthStart.getTime() - 1) };
  const ytdStart = startOfMonthIn(now, zone, -(calendarDateIn(now, zone).month - 1));
  const prevYtdStart = startOfMonthIn(now, zone, -(calendarDateIn(now, zone).month - 1) - 12);
  const prevYtdEnd = new Date(now.getTime() - 365 * 86_400_000);
  const spent = await loadExpensePaymentEvents(orgId, currency, { start: prevYtdStart }, branchView.where.branchId);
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

  const totalAmount = statsRows.reduce((sum, e) => sum + toBase(e), 0);
  // Still owed: recorded but never paid. The ledger posts on payment, so
  // these rows are debt, not spend.
  // A part-paid expense owes only what is left on it.
  const unpaidRows = statsRows.filter((e) => !e.paidAt);
  const unpaidTotal = unpaidRows.reduce((sum, e) => sum + toBase({ ...e, amount: Math.max(0, e.amount - e.paidAmount) }), 0);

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
    const items = statsRows.filter((e) => e.category === cat);
    return {
      cat,
      total: items.reduce((s, e) => s + toBase(e), 0),
      count: items.length,
    };
  }).filter((x) => x.count > 0);

  async function createExpenseAction(_prev: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const db = orgDb(orgId);
    if (!can.viewFinancials(user)) redirect("/dashboard");

    const description = String(formData.get("description") ?? "").trim();
    const amountRaw = Number(String(formData.get("amount") ?? "").trim());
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

    const category = CATEGORIES.includes(categoryRaw as ExpenseCategory)
      ? (categoryRaw as ExpenseCategory)
      : ("OTHER" as ExpenseCategory);
    const method =
      methodRaw && METHODS.includes(methodRaw as PaymentMethod)
        ? (methodRaw as PaymentMethod)
        : null;
    // A method with no date means paid today, in the business's own day.
    const paidKey = expensePaidDateKey({ method, paidAtRaw, todayKey: eatDateKey(new Date(), org.timezone) });
    const paidAt = paidKey ? new Date(paidKey) : null;
    const dueAtRaw = String(formData.get("dueAt") ?? "").trim();
    const dueAt = dueAtRaw ? new Date(`${dueAtRaw}T12:00:00.000Z`) : null;
    if (dueAt && Number.isNaN(dueAt.getTime())) {
      return { error: "Enter a valid due date." };
    }

    // Double-submit guard: an identical expense landed seconds ago — reuse it
    // instead of recording (and paying out) the same money twice.
    const dupExpense = await findRecentDuplicate(db.expense, { orgId, description, amount: amountRaw, category });
    if (dupExpense) {
      // Double-submit guard. Silently returning here looked identical to a
      // broken button, so name it — the expense is already recorded.
      return { error: "That expense was just recorded — not saving it twice." };
    }

    // Compact number Exp/TAG/YY/MM/NNN (e.g. Exp/EIS/26/09/042), auto-allocated
    // unless the user typed their own (checked for existence above).
    let expense: { id: string } | null = null;
    let expenseNumber = manualNumber ?? "";
    for (let attempt = 0; attempt < 3 && !expense; attempt += 1) {
      if (!manualNumber) expenseNumber = await nextExpenseNumber(orgId, new Date());
      try {
        // The expense and, when it is recorded as already paid, its ledger
        // entry are written together: one cannot exist without the other.
        expense = await prisma.$transaction(async (tx) => {
          const branchId = await branchForNewRecord(tx, orgId, user);
          const created = await tx.expense.create({
            data: {
              branchId,
              expenseNumber,
              description,
              amount: amountRaw,
              currency,
              exchangeRateToBase,
              category,
              method: method ?? undefined,
              supplierId,
              reference,
              notes,
              paidAt,
              dueAt,
              // Paid on record: balance starts settled so part-pay math holds.
              ...(paidAt ? { paidAmount: amountRaw } : {}),
              createdById: user.id,
              orgId,
            },
            select: { id: true },
          });
          // Cash-basis post on payment only: an unpaid expense is owed, not spent.
          // In home currency at the expense's rate; with no rate it posts
          // nothing until one is set (lib/currency/post-after-rate).
          if (paidAt) {
            await postExpensePayment(tx, {
              orgId,
              userId: user.id,
              amount: expenseLedgerAmount(amountRaw, currency, exchangeRateToBase, org.baseCurrency),
              method,
              category,
              date: paidAt,
              reference: expensePaidOnRecordReference(created.id),
              description: expenseLedgerDescription({ expenseNumber, description }),
            });
          }
          return created;
        });
      } catch (error) {
        const collision = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
        if (collision && manualNumber) {
          return { error: `Expense number ${manualNumber} already exists — update it and try again.` };
        }
        if (collision && attempt < 2) continue;
        throw error;
      }
    }
    if (!expense) {
      return { error: "Could not number the expense. Please try again." };
    }

    await writeSystemAuditEvent({
      entityType: "Expense",
      entityId: expense.id,
      action: "EXPENSE_CREATED",
      summary: `${expenseNumber} — ${description} — ${currency} ${amountRaw.toLocaleString()}${paidAt ? "" : " (recorded as owed)"}`,
      actorUserId: user.id,
    });

    revalidatePath("/finance/expenses");
    return null;
  }

  async function markExpensePaidAction(formData: FormData) {
    "use server";
    const { user, orgId, org } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "PAYMENT" });
    if (!can.viewFinancials(user)) redirect("/dashboard");

    const fail = (message: string): never =>
      redirect(withBranchParam(`/finance/expenses?error=${encodeURIComponent(message)}`, formData));

    const expenseId = String(formData.get("expenseId") ?? "").trim();
    if (!expenseId) return;
    const methodRaw = String(formData.get("method") ?? "").trim();
    const amountRaw = Number(String(formData.get("amount") ?? "").trim());
    const paidAtRaw = String(formData.get("paidAt") ?? "").trim();
    const paidAt = paidAtRaw ? new Date(`${paidAtRaw}T12:00:00.000Z`) : new Date();
    if (Number.isNaN(paidAt.getTime())) fail("Enter a valid payment date.");

    // The recorder locks the expense, so of two taps the second sees the
    // balance the first left and gets the balance message, not a double pay.
    await prisma.$transaction(async (tx) => {
      // An expense of another branch is treated as not there (ADR-012).
      const own = await tx.expense.findFirst({ where: { id: expenseId, orgId, ...branchWhere(user) }, select: { id: true } });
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
    if (!can.viewFinancials(user)) redirect("/dashboard");

    const fail = (message: string): never =>
      redirect(withBranchParam(`/finance/expenses?error=${encodeURIComponent(message)}`, formData));

    const expenseId = String(formData.get("expenseId") ?? "").trim();
    if (!expenseId) return;
    const description = String(formData.get("description") ?? "").trim();
    const amountRaw = Number(String(formData.get("amount") ?? "").trim());
    const categoryRaw = String(formData.get("category") ?? "").trim();
    const supplierId = String(formData.get("supplierId") ?? "").trim() || null;
    const reference = String(formData.get("reference") ?? "").trim() || null;
    const notes = String(formData.get("notes") ?? "").trim() || null;
    const dueAtRaw = String(formData.get("dueAt") ?? "").trim();

    if (!description) fail("Enter a description for this expense.");
    if (!Number.isFinite(amountRaw) || amountRaw <= 0) fail("Enter an amount greater than zero.");
    const category = (CATEGORIES as readonly string[]).includes(categoryRaw)
      ? (categoryRaw as ExpenseCategory)
      : fail("Pick a valid category.");
    const dueAt = dueAtRaw ? new Date(`${dueAtRaw}T12:00:00.000Z`) : null;
    if (dueAt && Number.isNaN(dueAt.getTime())) fail("Enter a valid due date.");
    if (supplierId) {
      const supplier = await db.supplier.findFirst({ where: { id: supplierId }, select: { id: true } });
      if (!supplier) fail("That supplier was not found.");
    }

    const existing = await db.expense.findFirst({
      where: { id: expenseId, ...branchWhere(user) },
      select: { id: true, expenseNumber: true, paidAt: true, paidAmount: true },
    });
    if (!existing) return;
    // Part paid (owner 2026-12-08, finding 29): the amount may come down to
    // what has been paid and no lower; brought down to exactly that, the
    // expense is paid, dated by its last payment.
    if (!existing.paidAt && existing.paidAmount > 0 && amountRaw < existing.paidAmount) {
      fail(`${existing.paidAmount.toLocaleString()} has already been paid on ${existing.expenseNumber}, so the amount can't be lower than that.`);
    }
    // Money already booked stays booked: amount is editable only while
    // unpaid (the input renders read-only once paid). Everything else —
    // category, supplier, dates, notes — is always editable.
    const data: Record<string, unknown> = {
      description,
      category,
      supplierId,
      reference,
      notes,
      dueAt,
    };
    if (!existing.paidAt) {
      data.amount = amountRaw;
    }

    await prisma.$transaction(async (tx) => {
      if (!existing.paidAt && existing.paidAmount > 0 && amountRaw <= existing.paidAmount) {
        const last = await tx.expensePayment.findFirst({ where: { orgId, expenseId }, orderBy: { paidAt: "desc" }, select: { paidAt: true } });
        data.paidAt = last?.paidAt ?? new Date();
      }
      const updated = await tx.expense.updateMany({ where: { id: expenseId, orgId, ...branchWhere(user) }, data });
      if (!updated.count) throw new Error("Expense not found.");
    }).catch((error: unknown) => {
      if (error instanceof Error && "digest" in error) throw error;
      fail(error instanceof Error ? error.message : "Could not save the expense.");
    });

    await writeSystemAuditEvent({
      entityType: "Expense",
      entityId: expenseId,
      action: "EXPENSE_UPDATED",
      summary: `${existing.expenseNumber} — ${description} updated`,
      actorUserId: user.id,
    }).catch(() => {});

    revalidatePath("/finance/expenses");
    revalidatePath("/payout-followups");
    // Close the edit dialog: a plain revalidate would leave ?edit= set.
    redirect(withBranchParam("/finance/expenses", formData));
  }

  async function deleteExpenseAction(formData: FormData) {
    "use server";
    const { user, org, orgId } = await requireOrgSession();
    await assertModule(orgId, "INVOICING");
    const db = orgDb(orgId);
    if (!["ADMIN"].includes(user.role)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });

    const expenseId = String(formData.get("expenseId") ?? "").trim();
    if (!expenseId) return;

    const expense = await db.expense.findFirst({
      where: { id: expenseId, ...branchWhere(user) },
      select: { expenseNumber: true, description: true },
    });
    if (!expense) return;

    // Deleting reverses every ledger post tied to the expense — each part
    // payment posted under its own key, plus the legacy single post — or the
    // P&L keeps money that no longer exists. Missing posts no-op.
    await prisma.$transaction(async (tx) => {
      const payments = await tx.expensePayment.findMany({
        where: { orgId, expenseId },
        select: { id: true },
      });
      for (const p of payments) {
        await reverseJournalEntry(tx, {
          orgId,
          userId: user.id,
          originalReference: `expensepay:${p.id}`,
          description: `Reversal — deleted ${expense.expenseNumber}`,
        });
      }
      await reverseJournalEntry(tx, {
        orgId,
        userId: user.id,
        originalReference: `expense:${expenseId}`,
        description: `Reversal — deleted ${expense.expenseNumber}`,
      });
      await tx.expense.deleteMany({ where: { id: expenseId, orgId } });
    });

    await writeSystemAuditEvent({
      entityType: "Expense",
      entityId: expenseId,
      action: "EXPENSE_DELETED",
      summary: `Deleted ${expense.expenseNumber} — ${expense.description}`,
      actorUserId: user.id,
    });

    revalidatePath("/finance/expenses");
  }

  const canWrite = can.viewFinancials(user);
  const canDelete = ["ADMIN"].includes(user.role);
  const todayInput = eatDateKey();

  const menuField =
    "mt-1 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1.5 text-[0.75rem]";

  // Named so the same actions menu renders in the desktop table AND mobile card.
  // Mark-paid is a finance action (anyone who can write), Delete stays ADMIN.
  // Text editing lives in the ?edit= dialog below, not in this menu.
  const renderExpenseActions =
    canDelete || canWrite
      ? (expense: (typeof expenses)[number]) => (
          <RowActionsMenu label="Expense actions">
            {canWrite ? (
              <MenuActionLink href={filterUrl({ edit: expense.id })} icon="open">Edit details</MenuActionLink>
            ) : null}
            {!expense.paidAt && canWrite ? (
              <form action={markExpensePaidAction} className="space-y-2 border-b border-[var(--line)] px-3 py-2.5">
                <input type="hidden" name="expenseId" value={expense.id} />
                {branchHidden}
                <p className="text-[0.75rem] font-semibold text-[var(--ink)]">
                  Still to pay: {expense.currency} {(expense.amount - expense.paidAmount).toLocaleString()}
                  {expense.paidAmount > 0 ? ` (paid ${expense.paidAmount.toLocaleString()} so far)` : ""}
                </p>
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
                    defaultValue={expense.method ?? ""}
                    className={menuField}
                  >
                    <option value="">None</option>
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
            {canDelete ? (
              <MenuDestructiveRow>
                <form action={deleteExpenseAction}>
                  <input type="hidden" name="expenseId" value={expense.id} />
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
        where: { id: editId, orgId: user.orgId ?? "", ...branchWhere(user) },
        select: {
          id: true, expenseNumber: true, description: true, category: true,
          amount: true, paidAt: true, dueAt: true, reference: true,
          notes: true, supplierId: true,
        },
      }).catch(() => null)
    : null;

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
    expense.paidAt ? (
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
    expense.paidAt ? (
      <StatusBadge tone="success">Paid</StatusBadge>
    ) : (
      <StatusBadge tone="warning">{expense.paidAmount > 0 ? "Part paid" : "Unpaid"}</StatusBadge>
    );
  // The quieter facts on a phone card's second line.
  const phoneFacts = (expense: (typeof expenses)[number]) =>
    [
      CATEGORY_LABELS[expense.category],
      expense.supplier?.name ?? null,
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
            {CATEGORIES.map((cat) => (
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
  const otherLinks = (
    <RowActionsMenu label="More">
      <MenuActionLink href="/finance/recurring-expenses" icon="calendar">Repeating expenses</MenuActionLink>
      <MenuActionLink href="/finance/reports/pl" icon="open">Profit and loss</MenuActionLink>
      {/* Same rule as /api/reports/export for expenses: operations staff see the list but not the file. */}
      {can.runFinancialReports(user) ? (
        <MenuActionLink href={`/api/reports/export?type=expenses&month=${exportPeriod.month}${branchQuery(branchView)}`} icon="download">
          Export {exportPeriod.words} expenses
        </MenuActionLink>
      ) : null}
    </RowActionsMenu>
  );
  const dialogProps = {
    action: createExpenseAction,
    categories: CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] })),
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

      <StatCards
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
            value: unpaidRows.length > 0 ? formatMoneyCompact(unpaidTotal, currency) : "—",
            sub: unpaidRows.length > 0 ? `${unpaidRows.length} unpaid` : "Nothing to pay",
            muted: unpaidRows.length === 0,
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
      />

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
      />
      {/* The toolbar shows these on a laptop only; a phone gets them here. */}
      <div className="relative flex flex-wrap items-center gap-2 lg:hidden">{filterForm}{otherLinks}</div>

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
                {canWrite ? (
                  <Link href={filterUrl({ edit: expense.id })} className="line-clamp-2 font-semibold text-[var(--ink)] hover:underline" title={expense.description}>{expense.description}</Link>
                ) : (
                  <p className="line-clamp-2 font-semibold text-[var(--ink)]" title={expense.description}>{expense.description}</p>
                )}
                <p className="flex flex-wrap gap-x-2 text-[0.75rem] text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                  <span className="mono">{docNo(expense.expenseNumber)}</span>
                  <span>{fmt(expense.createdAt)}</span>
                  {expense.reference ? <span>Receipt {expense.reference}</span> : null}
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
            header: "Supplier",
            className: "text-[var(--ink-muted)]",
            cell: (expense) => expense.supplier?.name ?? "—",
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
              <span className="font-semibold tabular-nums text-[var(--ink)]">
                {expense.currency} {expense.amount.toLocaleString()}
                <NeedsRateNote row={expense} baseCurrency={currency} />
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
              {canWrite ? (
                <Link href={filterUrl({ edit: expense.id })} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">{lines}</Link>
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

      {total > 0 ? (
        <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-1 text-[0.8125rem] text-[var(--ink-muted)]">
          <span>
            {total} expense{total !== 1 ? "s" : ""}
            {narrowedTo ? ` (${narrowedTo})` : ""}
            {topCategory ? `, most spent on ${CATEGORY_LABELS[topCategory.cat]}: ${formatMoneyCompact(topCategory.total, currency)}` : ""}
          </span>
          <span className="font-semibold tabular-nums text-[var(--ink)]">
            Total: {currency} {totalAmount.toLocaleString()}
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

      {editExpense ? (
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
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
                  ))}
                </select>
              </label>
              <label className={editLabel}>
                {editExpense.paidAt ? "Amount (paid, cannot change)" : <>Amount <span className="text-red-500">*</span></>}
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  defaultValue={editExpense.amount}
                  readOnly={Boolean(editExpense.paidAt)}
                  title={editExpense.paidAt ? "A paid expense keeps its amount. To correct it, delete it and record it again." : undefined}
                  className={`${editField} read-only:opacity-60`}
                />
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
        </EditDialog>
      ) : null}
    </section>
  );
}

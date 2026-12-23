
import { can } from "@/lib/permissions";
import { canFollow } from "@/lib/nav/page-guards";
import { loadOrgZone } from "@/lib/org-zone";
import { endOfMonthIn, startOfMonthIn } from "@/lib/date-ranges";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { BankTransactionType } from "@prisma/client";
import { getCurrentUserRole } from "@/lib/session";

import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { formatMoney, formatMoneyCompact } from "@/lib/currency";
import { RowActionsMenu, MenuActionLink, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { canAccessFinanceHub } from "@/lib/finance/routes";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { AddBankAccountDialog, AddBankTransactionDialog } from "./BankDialogs";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { DataTable, TablePagination } from "@/components/ui/DataTable";
import {PAGE_SIZE, parsePage, paginationView, pageHrefBuilder, parsePageSize, sizeHrefBuilder} from "@/lib/pagination";
import { PageEmptyState } from "@/components/page-state/PageEmptyState";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { SubmitButton } from "@/components/ui/SubmitButton";
export const dynamic = "force-dynamic";
import { eatDateKey } from "@/lib/date-eat";
import { loadCashLedgerBalances } from "@/lib/finance/statement-figures";
import { readFailed } from "@/lib/read-failed";
import { maskSalaryBankLines } from "@/lib/finance/salary-privacy";

const AUTOMATIC_ACCOUNT_NOTE =
  "Updated automatically from payments, expenses and the journal.";

// A line the system wrote carries its own marker ("bank:pay:<id>") as the
// reference, which means nothing to a person; only a typed one is shown.
function shownReference(reference: string | null | undefined) {
  return reference && !reference.startsWith("bank:") ? reference : null;
}

export default async function BankPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  const { user } = await getCurrentUserRole();
  if (!user.orgId) redirect("/dashboard");
  const orgId = user.orgId;
  const db = orgDb(orgId);
  if (!canAccessFinanceHub(user)) redirect("/dashboard");

  const sp = await searchParams;
  const selectedAccountId = sp.account ?? null;
  const q = sp.q?.trim() ?? "";
  const txperiod = sp.txperiod ?? "";
  const page = parsePage(sp.page);
  const pageSize = parsePageSize(sp.size);
  // The organisation's own currency, not a literal. A tenant whose books are
  // kept in KES was shown every figure on this page labelled UGX.
  const currency =
    (await prisma.organization.findUnique({
      where: { id: user.orgId ?? "" },
      select: { baseCurrency: true },
    }).catch(readFailed("(app)/finance/bank/page.tsx", null)))?.baseCurrency ?? "UGX";

  const now = new Date();
  const tz = await loadOrgZone(orgId);
  const thisMonthStart = startOfMonthIn(now, tz);
  const thisMonthEnd = endOfMonthIn(now, tz);
  const lastMonthStart = startOfMonthIn(now, tz, -1);
  const lastMonthEnd = endOfMonthIn(now, tz, -1);

  async function createBankAccount(fd: FormData) {
    "use server";
    const { user: actor, org } = await requireOrgSession();
    await assertModule(actor.orgId, "INVOICING");
    // The page redirects anyone without viewFinancials, but a server action is
    // invocable on its own and the render guard never runs for it. Bank
    // accounts, transactions and reconciliation are the ledger's cash side.
    if (!canAccessFinanceHub(actor)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const db = orgDb(user.orgId);
    const name = fd.get("name") as string;
    const bankName = fd.get("bankName") as string;
    const accountNumber = (fd.get("accountNumber") as string) || null;
    const openingBal = parseFloat(fd.get("openingBalance") as string) || 0;
    if (!name || !bankName) {
      redirect(`/finance/bank?error=${encodeURIComponent("Give the account a name and a bank name.")}`);
    }
    await db.bankAccount.create({
      data: { name, bankName, accountNumber, openingBalance: openingBal, currentBalance: openingBal, orgId },
    });
    revalidatePath("/finance/bank");
  }

  async function addTransaction(fd: FormData) {
    "use server";
    const { user: actor, org } = await requireOrgSession();
    await assertModule(actor.orgId, "INVOICING");
    // The page redirects anyone without viewFinancials, but a server action is
    // invocable on its own and the render guard never runs for it. Bank
    // accounts, transactions and reconciliation are the ledger's cash side.
    if (!canAccessFinanceHub(actor)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const db = orgDb(user.orgId);
    const bankAccountId = fd.get("bankAccountId") as string;
    const date = fd.get("date") as string;
    const description = fd.get("description") as string;
    const amount = parseFloat(fd.get("amount") as string) || 0;
    const type = fd.get("type") as BankTransactionType;
    const reference = (fd.get("reference") as string) || null;
    if (!bankAccountId) return;
    // An automatic account (till, mobile money, bank) is kept from the books:
    // a line typed here would move it without a ledger entry (finding 26).
    const account = await db.bankAccount.findFirst({ where: { id: bankAccountId }, select: { ledgerCode: true } });
    if (!account) return;
    if (account.ledgerCode) {
      redirect(`/finance/bank?account=${bankAccountId}&error=${encodeURIComponent(AUTOMATIC_ACCOUNT_NOTE)}`);
    }
    if (!date || !description || amount <= 0) {
      redirect(`/finance/bank?error=${encodeURIComponent("A transaction needs a date, a description and an amount greater than zero.")}`);
    }

    const balanceDelta = type === "CREDIT" ? amount : -amount;
    await prisma.$transaction([
      prisma.bankTransaction.create({
        data: { bankAccountId, date: new Date(date), description, amount, type, reference, orgId },
      }),
      db.bankAccount.update({
        where: { id: bankAccountId },
        data: { currentBalance: { increment: balanceDelta } },
      }),
    ]);
    revalidatePath("/finance/bank");
  }

  async function reconcile(fd: FormData) {
    "use server";
    const { user, org } = await requireOrgSession();
    await assertModule(user.orgId, "INVOICING");
    if (!canAccessFinanceHub(user)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
    const id = fd.get("id") as string;
    if (!user.orgId) return;
    // Verify org ownership before toggling — otherwise any staff could reconcile
    // another tenant's bank transaction by posting its id.
    const tx = await prisma.bankTransaction.findFirst({ where: { id, orgId: user.orgId } });
    if (!tx) return;
    await prisma.bankTransaction.update({
      where: { id },
      data: { reconciledAt: tx.reconciledAt ? null : new Date() },
    });
    revalidatePath("/finance/bank");
  }

  async function deleteBankAccount(fd: FormData) {
    "use server";
    const { user: actor, org } = await requireOrgSession();
    await assertModule(actor.orgId, "INVOICING");
    // The page redirects anyone without viewFinancials, but a server action is
    // invocable on its own and the render guard never runs for it. Bank
    // accounts, transactions and reconciliation are the ledger's cash side.
    if (!canAccessFinanceHub(actor)) redirect("/dashboard");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const db = orgDb(user.orgId);
    const id = fd.get("id") as string;
    const account = await db.bankAccount.findFirst({ where: { id }, select: { ledgerCode: true } });
    if (!account) return;
    if (account.ledgerCode) {
      redirect(`/finance/bank?account=${id}&error=${encodeURIComponent("This account is kept automatically from the books and cannot be deleted.")}`);
    }
    await db.bankAccount.delete({ where: { id } });
    revalidatePath("/finance/bank");
  }

  const [storedAccounts, globalMonthStats, ledgerCash] = await Promise.all([
    db.bankAccount.findMany({
      where: {},
      orderBy: { createdAt: "asc" },
      include: { _count: { select: { transactions: true } } },
    }),
    Promise.all([
      db.bankTransaction.aggregate({
        where: { orgId, type: "CREDIT", date: { gte: thisMonthStart } },
        _sum: { amount: true },
      }).catch(() => ({ _sum: { amount: null } })),
      db.bankTransaction.aggregate({
        where: { orgId, type: "DEBIT", date: { gte: thisMonthStart } },
        _sum: { amount: true },
      }).catch(() => ({ _sum: { amount: null } })),
    ]),
    loadCashLedgerBalances(orgId),
  ]);
  // An automatic account shows what the books hold for its channel, so this
  // page and the balance sheet give one figure (finding 26).
  const bankAccounts = storedAccounts.map((a) =>
    a.ledgerCode ? { ...a, currentBalance: ledgerCash.get(a.ledgerCode) ?? 0 } : a,
  );
  const [globalCreditsAgg, globalDebitsAgg] = globalMonthStats;
  const globalCreditsThisMonth = globalCreditsAgg._sum.amount ?? 0;
  const globalDebitsThisMonth = globalDebitsAgg._sum.amount ?? 0;

  const activeAccount = selectedAccountId
    ? bankAccounts.find((a) => a.id === selectedAccountId)
    : bankAccounts[0];

  const allTransactions = activeAccount
    ? await maskSalaryBankLines(user, orgId, await prisma.bankTransaction.findMany({
        where: { bankAccountId: activeAccount.id },
        orderBy: { date: "asc" },
      }))
    : [];

  // Apply search + period filter
  const transactions = allTransactions.filter((t) => {
    if (q && !t.description.toLowerCase().includes(q.toLowerCase()) && !t.reference?.toLowerCase().includes(q.toLowerCase())) return false;
    if (txperiod === "month") return t.date >= thisMonthStart && t.date <= thisMonthEnd;
    if (txperiod === "last") return t.date >= lastMonthStart && t.date <= lastMonthEnd;
    return true;
  });

  // Compute running balance for each transaction (from oldest to newest)
  // An automatic account's lines end at the books' balance; a manual one
  // starts from the opening balance it was given.
  const openingBalance = activeAccount?.ledgerCode
    ? activeAccount.currentBalance - allTransactions.reduce((s, t) => s + (t.type === "CREDIT" ? t.amount : -t.amount), 0)
    : activeAccount?.openingBalance ?? 0;
  const txWithBalance = allTransactions.reduce<Array<(typeof allTransactions)[number] & { runningBalance: number }>>((acc, tx) => {
    const previous = acc.at(-1)?.runningBalance ?? openingBalance;
    const delta = tx.type === "CREDIT" ? tx.amount : -tx.amount;
    acc.push({ ...tx, runningBalance: previous + delta });
    return acc;
  }, []);
  // Map for lookup by ID
  const balanceById = new Map(txWithBalance.map((t) => [t.id, t.runningBalance]));

  // Newest-first view of the filtered transactions + ledger totals
  const sortedTransactions = [...transactions].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
  const txCreditsTotal = transactions.filter((t) => t.type === "CREDIT").reduce((s, t) => s + t.amount, 0);
  const txDebitsTotal = transactions.filter((t) => t.type === "DEBIT").reduce((s, t) => s + t.amount, 0);

  // Paginate the displayed transactions; KPIs/totals above stay whole-dataset.
  const txPageView = paginationView(page, sortedTransactions.length, pageSize);
  const pageTransactions = sortedTransactions.slice(txPageView.skip, txPageView.skip + txPageView.take);
  const bankHrefFilters = {
    account: activeAccount?.id,
    q,
    txperiod: txperiod || "",
    size: pageSize !== PAGE_SIZE ? pageSize : "",
  };
  const bankHref = pageHrefBuilder("/finance/bank", bankHrefFilters);
  const bankHrefSize = sizeHrefBuilder("/finance/bank", bankHrefFilters);

  // Period analysis for active account
  const thisMonthTx = allTransactions.filter(
    (t) => t.date >= thisMonthStart && t.date <= thisMonthEnd,
  );
  const monthCredits = thisMonthTx.filter((t) => t.type === "CREDIT").reduce((s, t) => s + t.amount, 0);
  const monthDebits = thisMonthTx.filter((t) => t.type === "DEBIT").reduce((s, t) => s + t.amount, 0);
  const _monthNet = monthCredits - monthDebits;

  const unreconciledTx = allTransactions.filter((t) => !t.reconciledAt);
  const unreconciledAmount = unreconciledTx.reduce(
    (s, t) => s + (t.type === "CREDIT" ? t.amount : -t.amount),
    0,
  );

  const totalBalance = bankAccounts.filter((a) => a.isActive).reduce((s, a) => s + a.currentBalance, 0);

  // How many of this account's transactions fall in each period, for the tabs.
  const lastMonthCount = allTransactions.filter((t) => t.date >= lastMonthStart && t.date <= lastMonthEnd).length;
  const periodTabs = [
    { key: "all", label: "All", val: "", count: allTransactions.length },
    { key: "month", label: "This month", val: "month", count: thisMonthTx.length },
    { key: "last", label: "Last month", val: "last", count: lastMonthCount },
  ];
  const checkedCount = allTransactions.filter((t) => t.reconciledAt).length;
  const txDate = (d: Date) => new Date(d).toLocaleDateString("en-UG", { day: "numeric", month: "short", year: "numeric" });

  const quietButton =
    "rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  const filledButton = "btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold";
  const phoneFilledButton = "btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold";
  const cardClass = "overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]";
  const cardHeadClass = "border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]";

  // One tap per line: ticking transactions off against the bank statement is
  // done many times in a row, so it stays a button on the row, not in a menu.
  const renderTxActions = (tx: (typeof pageTransactions)[number]) => (
    <form action={reconcile}>
      <input type="hidden" name="id" value={tx.id} />
      <SubmitButton bare className="whitespace-nowrap text-[0.8125rem] font-semibold text-[var(--accent)] hover:underline">
        {tx.reconciledAt ? "Undo" : "Mark checked"}
      </SubmitButton>
    </form>
  );

  // The other things to do here; a laptop gets them in the toolbar, a phone under it.
  const otherActions = activeAccount ? (
    <>
      <AddBankAccountDialog action={createBankAccount} currency={currency} triggerClassName={quietButton} />
      <RowActionsMenu label="Account actions">
        {can.exportData(user) ? <MenuActionLink
          href={`/api/lists/export?${new URLSearchParams({ type: "bank-transactions", account: activeAccount.id, ...(txperiod ? { txperiod } : {}), ...(q ? { q } : {}) }).toString()}`}
          icon="download"
        >
          Export these transactions
        </MenuActionLink> : null}
        {canFollow("/finance/accounts", user) ? <MenuActionLink href="/finance/accounts" icon="open">Ledger accounts</MenuActionLink> : null}
        {activeAccount.ledgerCode ? null : (
          <MenuDestructiveRow>
            <form action={deleteBankAccount}>
              <input type="hidden" name="id" value={activeAccount.id} />
              <ConfirmSubmitButton
                message="Delete this bank account and all its transactions?"
                className="w-full px-3 py-1.5 text-left text-sm text-red-600 hover:bg-red-500/10 dark:text-red-400"
              >
                Delete bank account
              </ConfirmSubmitButton>
            </form>
          </MenuDestructiveRow>
        )}
      </RowActionsMenu>
    </>
  ) : null;

  return (
    <section className="space-y-4">
      <FormErrorBanner message={sp.error} />

      <StatCards cards={[
          {
            label: "Bank accounts",
            value: bankAccounts.filter((a) => a.isActive).length,
            sub: "in use",
          },
          {
            label: "Money in the bank",
            value: `${totalBalance < 0 ? "−" : ""}${formatMoneyCompact(Math.abs(totalBalance), currency)}`,
            valueClass: totalBalance >= 0 ? undefined : "text-red-600 dark:text-red-400",
            sub: "across all accounts",
          },
          {
            label: "Money in this month",
            value: formatMoneyCompact(globalCreditsThisMonth, currency),
            valueClass: "text-emerald-600 dark:text-emerald-400",
            sub: "all accounts",
          },
          {
            label: "Money out this month",
            value: formatMoneyCompact(globalDebitsThisMonth, currency),
            valueClass: "text-red-600 dark:text-red-400",
            sub: "all accounts",
          },
        ]} />

      {bankAccounts.length === 0 ? (
        <PageEmptyState
          title="No bank accounts yet"
          description="Add a bank account to start."
          action={<AddBankAccountDialog action={createBankAccount} currency={currency} triggerClassName={filledButton} />}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          {/* Which bank account is being shown. */}
          <div className="flex min-w-0 flex-col gap-4 lg:self-start">
            <div className={cardClass}>
              <p className={cardHeadClass}>Bank accounts</p>
              <div className="divide-y divide-[var(--line)]/50">
                {bankAccounts.map((acc) => {
                  const acctMonthTx = allTransactions.filter(
                    (t) => t.bankAccountId === acc.id && t.date >= thisMonthStart && t.date <= thisMonthEnd,
                  );
                  const acctMonthNet = acctMonthTx.reduce(
                    (s, t) => s + (t.type === "CREDIT" ? t.amount : -t.amount),
                    0,
                  );
                  const isShown = activeAccount?.id === acc.id;
                  return (
                    <a
                      key={acc.id}
                      href={`/finance/bank?account=${acc.id}`}
                      aria-current={isShown ? "true" : undefined}
                      className={`block px-4 py-3 transition-colors ${
                        isShown ? "bg-[var(--accent)]/10" : "hover:bg-[var(--panel-strong)]/60"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="min-w-0 text-[0.875rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{acc.name}</p>
                        <p className="shrink-0 text-[0.875rem] font-bold tabular-nums text-[var(--ink)]">
                          {formatMoney(acc.currentBalance, currency)}
                        </p>
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-between gap-3 text-[0.75rem] text-[var(--ink-muted)]">
                        <p className="min-w-0 [overflow-wrap:anywhere]">
                          {acc.bankName}
                          {acc.accountNumber ? <>, <span className="mono">{acc.accountNumber}</span></> : null}
                        </p>
                        <p className="shrink-0 tabular-nums">{acc._count.transactions} {acc._count.transactions === 1 ? "transaction" : "transactions"}</p>
                      </div>
                      {acc.ledgerCode === "1010" || acc.ledgerCode === "1020" || acc.ledgerCode === "1030" ? (
                        <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">
                          Tracks {acc.ledgerCode === "1010" ? "Till" : acc.ledgerCode === "1020" ? "Mobile Money" : "Bank"} postings
                        </p>
                      ) : null}
                      {acctMonthNet !== 0 && (
                        <p className={`mt-0.5 text-[0.75rem] font-semibold tabular-nums ${acctMonthNet >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                          {acctMonthNet >= 0 ? "+" : "−"}
                          {formatMoneyCompact(Math.abs(acctMonthNet), currency)} this month
                        </p>
                      )}
                    </a>
                  );
                })}
              </div>
            </div>

            {/* Checking the shown account against the bank statement. */}
            {activeAccount && allTransactions.length > 0 && (
              <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
                <p className="mb-2 text-[0.8125rem] font-semibold text-[var(--ink)]">Checked off</p>
                <dl className="flex flex-col gap-1.5 text-[0.78125rem]">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-[var(--ink-muted)]">Checked</dt>
                    <dd className="text-right font-medium tabular-nums">
                      {checkedCount} of {allTransactions.length}
                    </dd>
                  </div>
                  {unreconciledTx.length > 0 && (
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-[var(--ink-muted)]">Not checked yet</dt>
                      <dd className="text-right font-medium tabular-nums text-amber-600 dark:text-amber-400">
                        {unreconciledTx.length}, {formatMoneyCompact(Math.abs(unreconciledAmount), currency)}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
            )}
          </div>

          {/* The shown account's transactions. */}
          <div className="flex min-w-0 flex-col gap-4">
            {activeAccount && (
              <>
                <DocListToolbar
                  action="/finance/bank"
                  q={q}
                  hidden={{ account: activeAccount.id, txperiod: sp.txperiod ?? "" }}
                  clearHref={`/finance/bank?account=${activeAccount.id}`}
                  label="Search transactions"
                  placeholder={`Search ${activeAccount.name}`}
                  phonePlaceholder="Search transactions"
                  navLabel="Filter by period"
                  tabs={periodTabs.map((t) => ({
                    key: t.key,
                    label: t.label,
                    href: `/finance/bank?account=${activeAccount.id}&txperiod=${t.val}`,
                    active: (sp.txperiod ?? "") === t.val,
                    count: t.count,
                  }))}
                  extra={otherActions}
                  phoneExtra={otherActions}
                  primary={
                    activeAccount.ledgerCode ? undefined : <AddBankTransactionDialog
                      action={addTransaction}
                      bankAccountId={activeAccount.id}
                      accountName={activeAccount.name}
                      currency={currency}
                      today={eatDateKey()}
                      triggerClassName={filledButton}
                    />
                  }
                  phonePrimary={
                    activeAccount.ledgerCode ? undefined : <AddBankTransactionDialog
                      action={addTransaction}
                      bankAccountId={activeAccount.id}
                      accountName={activeAccount.name}
                      currency={currency}
                      today={eatDateKey()}
                      triggerClassName={phoneFilledButton}
                    />
                  }
                />
                {activeAccount.ledgerCode ? (
                  <p className="text-[0.8125rem] text-[var(--ink-muted)]">{AUTOMATIC_ACCOUNT_NOTE}</p>
                ) : null}

                <DataTable stickyHeader
                  rows={pageTransactions}
                  getRowKey={(tx) => tx.id}
                  empty={q ? "No transactions match your search." : "No transactions yet."}
                  rowClassName={(tx) => (tx.reconciledAt ? "opacity-60" : undefined)}
                  columns={[
                    {
                      key: "date",
                      header: "Date",
                      // Beside the list of accounts a laptop has no room for
                      // it: the date then sits under the description.
                      headerClassName: "hidden 2xl:table-cell",
                      className: "hidden whitespace-nowrap text-[var(--ink-muted)] 2xl:table-cell",
                      cell: (tx) => txDate(tx.date),
                    },
                    {
                      key: "description",
                      header: "Description",
                      className: "min-w-[13rem]",
                      cell: (tx) => (
                        <>
                          <p className="font-medium text-[var(--ink)]">{tx.description}</p>
                          <p className="text-[0.75rem] text-[var(--ink-muted)]">
                            <span className="2xl:hidden">{txDate(tx.date)}</span>
                            {shownReference(tx.reference) && (
                              <span>
                                <span className="2xl:hidden">, </span>
                                {shownReference(tx.reference)}
                              </span>
                            )}
                          </p>
                        </>
                      ),
                    },
                    {
                      key: "in",
                      header: "Money in",
                      align: "right",
                      className: "font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap tabular-nums",
                      cell: (tx) => (tx.type === "CREDIT" ? formatMoney(tx.amount, currency) : ""),
                    },
                    {
                      key: "out",
                      header: "Money out",
                      align: "right",
                      className: "font-medium text-red-600 dark:text-red-400 whitespace-nowrap tabular-nums",
                      cell: (tx) => (tx.type === "DEBIT" ? formatMoney(tx.amount, currency) : ""),
                    },
                    {
                      key: "balance",
                      header: "Balance",
                      align: "right",
                      // Gives way on a laptop, like the date: the account's
                      // balance is on its card beside the table.
                      headerClassName: "hidden 2xl:table-cell",
                      className: "hidden whitespace-nowrap tabular-nums 2xl:table-cell",
                      cell: (tx) => {
                        const rb = balanceById.get(tx.id);
                        return (
                          <span className={`font-semibold tabular-nums ${(rb ?? 0) >= 0 ? "text-[var(--ink)]" : "text-red-600 dark:text-red-400"}`}>
                            {rb !== undefined ? `${rb < 0 ? "−" : ""}${formatMoney(Math.abs(rb), currency)}` : "—"}
                          </span>
                        );
                      },
                    },
                    {
                      key: "reconciled",
                      header: "Checked",
                      align: "center",
                      // Gives way on a laptop, where the table shares the row
                      // with the list of accounts: a checked line is faded and
                      // its action reads "Undo", so the state is still shown.
                      headerClassName: "hidden 2xl:table-cell",
                      className: "hidden 2xl:table-cell",
                      cell: (tx) =>
                        tx.reconciledAt ? (
                          <StatusBadge tone="success">Checked</StatusBadge>
                        ) : (
                          <StatusBadge tone="warning">Not yet</StatusBadge>
                        ),
                    },
                  ]}
                  actions={renderTxActions}
                  tableFooter={
                    <tr>
                      <td colSpan={2} className="px-4 py-2.5 text-[0.75rem] font-bold text-[var(--ink-muted)]">
                        {transactions.length} {transactions.length === 1 ? "transaction" : "transactions"}{q ? " (filtered)" : ""}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatMoney(txCreditsTotal, currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-red-600 dark:text-red-400">
                        {formatMoney(txDebitsTotal, currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-[var(--ink)]">
                        {formatMoney(activeAccount.currentBalance, currency)}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  }
                  renderMobileCard={(tx, i) => {
                    const rb = balanceById.get(tx.id);
                    return (
                      <>
                        <div className={`px-4 py-3 ${tx.reconciledAt ? "opacity-60" : ""}`}>
                          <div className="flex items-baseline justify-between gap-3">
                            <p className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{tx.description}</p>
                            <span className={`shrink-0 text-[0.9375rem] font-bold tabular-nums ${tx.type === "CREDIT" ? "text-emerald-700 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                              {tx.type === "CREDIT" ? "+" : "−"}{formatMoney(tx.amount, currency)}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                            <p className="min-w-0 text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                              {txDate(tx.date)}
                              {shownReference(tx.reference) ? `, ${shownReference(tx.reference)}` : ""}
                              {rb !== undefined ? (
                                <span className={`tabular-nums ${rb >= 0 ? "" : "text-red-600 dark:text-red-400"}`}>
                                  , balance {rb < 0 ? "−" : ""}{formatMoney(Math.abs(rb), currency)}
                                </span>
                              ) : null}
                            </p>
                            <div className="shrink-0">{renderTxActions(tx)}</div>
                          </div>
                        </div>
                        {i === pageTransactions.length - 1 && (
                          <div className="flex items-center justify-between border-t border-[var(--line)] bg-[var(--panel-strong)] px-4 py-2.5 text-xs font-semibold">
                            <span className="text-[var(--ink-muted)]">{transactions.length} {transactions.length === 1 ? "transaction" : "transactions"}{q ? " (filtered)" : ""}</span>
                            <span className="text-[var(--ink)]">{formatMoney(activeAccount.currentBalance, currency)}</span>
                          </div>
                        )}
                      </>
                    );
                  }}
                />

                <TablePagination
                  page={txPageView.page}
                  totalPages={txPageView.totalPages}
                  rangeStart={txPageView.rangeStart}
                  rangeEnd={txPageView.rangeEnd}
                  total={txPageView.total}
                  unit="transactions"
                  hrefForPage={bankHref}
                  pageSize={pageSize}
                  hrefForSize={bankHrefSize}
                />
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

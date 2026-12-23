
import { pageAdmits } from "@/lib/nav/page-guards";
import { linkRef } from "@/lib/routing/short-ref";
import { loadOrgZone } from "@/lib/org-zone";
import { endOfMonthIn, startOfMonthIn } from "@/lib/date-ranges";
import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { AccountType } from "@prisma/client";
import { getCurrentUserRole } from "@/lib/session";

import { prisma } from "@/lib/prisma";
import { orgDb } from "@/lib/db";
import { canAccessAccountantFinance, canAccessFinanceHub } from "@/lib/finance/routes";
import { formatMoneyCompact } from "@/lib/currency";
import { ConfirmSubmitButton } from "@/components/shared/ConfirmSubmitButton";
import { RowActionsMenu, MenuActionLink, MenuActionButton, MenuSection, MenuDestructiveRow } from "@/components/shared/RowActionsMenu";
import { DEFAULT_COA } from "@/lib/default-coa";
import { checkNewAccountCode, ensureCoreAccounts, JOURNAL_IN_BOOKS } from "@/lib/accounting/post";
import { DataTable } from "@/components/ui/DataTable";
import { DocListToolbar } from "@/app/(app)/documents/invoices/DocListToolbar";
import { AddAccountDialog } from "./AddAccountDialog";
import { StatCards } from "@/components/ui/StatCards";
import { StatusBadge, toneFor, type BadgeTone } from "@/components/ui/StatusBadge";
import { assertOrgCanMutate } from "@/lib/org-write";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { FormErrorBanner } from "@/components/ui/FormErrorBanner";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { readFailed } from "@/lib/read-failed";
import { can } from "@/lib/permissions";
import { isSalaryAccount } from "@/lib/finance/salary-privacy";
const ACCOUNT_TYPES: AccountType[] = ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"];

// Plain-English names so a non-accountant can pick the right type.
const TYPE_LABELS: Record<AccountType, string> = {
  ASSET: "Asset: things you own",
  LIABILITY: "Liability: money you owe",
  EQUITY: "Equity: the owner's stake",
  REVENUE: "Revenue: money coming in",
  EXPENSE: "Expense: money going out",
};

// What each kind is called on the tabs, the cards and the table's headings.
const TYPE_PLURAL: Record<AccountType, string> = {
  ASSET: "Assets",
  LIABILITY: "Liabilities",
  EQUITY: "Equity",
  REVENUE: "Revenue",
  EXPENSE: "Expenses",
};

const TYPE_TONES: Record<AccountType, BadgeTone> = {
  ASSET:     "info",
  LIABILITY: "danger",
  EQUITY:    "purple",
  REVENUE:   "success",
  EXPENSE:   "warning",
};

export const dynamic = "force-dynamic";

export default async function ChartOfAccountsPage({
  searchParams,
}: {
  searchParams?: Promise<{ error?: string; type?: string; q?: string }>;
}) {
  const acctParams: { error?: string; type?: string; q?: string } = searchParams ? await searchParams : {};
  const { user } = await getCurrentUserRole();
  if (!user.orgId) redirect("/dashboard");
  const orgId = user.orgId;
  const db = orgDb(orgId);
  if (!canAccessFinanceHub(user)) redirect("/dashboard");
  // Accountant-only surface — keep non-accountant finance roles (e.g. OPS) out,
  // matching the hidden nav tab.
  if (!pageAdmits("/finance/accounts", user)) redirect("/finance");

  async function createAccount(fd: FormData) {
    "use server";
    const { user: actor, org } = await requireOrgSession();
    await assertModule(actor.orgId, "INVOICING");
    // Both gates the page applies, repeated where the write happens: a server
    // action runs without the render guard that redirected the user away, and
    // the chart of accounts is the shape every report is built on.
    if (!canAccessFinanceHub(actor) || !canAccessAccountantFinance(actor)) redirect("/finance");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const db = orgDb(user.orgId);
    const code = fd.get("code") as string;
    const name = fd.get("name") as string;
    const type = fd.get("type") as AccountType;
    const parentId = (fd.get("parentId") as string) || null;
    const description = (fd.get("description") as string) || null;
    if (!code || !name || !type) {
      redirect(`/finance/accounts?error=${encodeURIComponent("An account needs a code, a name and a type.")}`);
    }
    const trimmedCode = code.trim();
    const allowed = checkNewAccountCode(trimmedCode, type);
    if (!allowed.ok) redirect(`/finance/accounts?error=${encodeURIComponent(allowed.error)}`);
    const taken = await db.chartOfAccount.findFirst({ where: { code: trimmedCode }, select: { name: true } });
    if (taken) redirect(`/finance/accounts?error=${encodeURIComponent(`${trimmedCode} is already ${taken.name}. Give the new account a code of its own.`)}`);
    await db.chartOfAccount.create({
      data: { code: trimmedCode, name: name.trim(), type, parentId, description, orgId, isSystem: allowed.ok && allowed.locked },
    });
    revalidatePath("/finance/accounts");
  }

  async function toggleActive(fd: FormData) {
    "use server";
    const { user: actor, org } = await requireOrgSession();
    await assertModule(actor.orgId, "INVOICING");
    // Both gates the page applies, repeated where the write happens: a server
    // action runs without the render guard that redirected the user away, and
    // the chart of accounts is the shape every report is built on.
    if (!canAccessFinanceHub(actor) || !canAccessAccountantFinance(actor)) redirect("/finance");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const db = orgDb(user.orgId);
    const id = fd.get("id") as string;
    const acc = await db.chartOfAccount.findFirst({ where: { id } });
    if (!acc || acc.isSystem) return;
    await db.chartOfAccount.update({ where: { id }, data: { isActive: !acc.isActive } });
    revalidatePath("/finance/accounts");
  }

  async function deleteAccount(fd: FormData) {
    "use server";
    const { user: actor, org } = await requireOrgSession();
    await assertModule(actor.orgId, "INVOICING");
    // Both gates the page applies, repeated where the write happens: a server
    // action runs without the render guard that redirected the user away, and
    // the chart of accounts is the shape every report is built on.
    if (!canAccessFinanceHub(actor) || !canAccessAccountantFinance(actor)) redirect("/finance");
    assertOrgCanMutate({ access: org.access, userRole: actor.role, userAccessMode: actor.accessMode, kind: "GENERAL" });
    const db = orgDb(user.orgId);
    const id = fd.get("id") as string;
    const acc = await db.chartOfAccount.findFirst({ where: { id } });
    if (!acc || acc.isSystem) return;
    const hasLines = await prisma.journalLine.findFirst({ where: { accountId: id } });
    if (hasLines) return;
    await db.chartOfAccount.delete({ where: { id } });
    revalidatePath("/finance/accounts");
  }

  async function seedDefaults() {
    "use server";
    const { user: _u, org } = await requireOrgSession();
    await assertModule(_u.orgId, "INVOICING");
    if (!_u.orgId) return;
    assertOrgCanMutate({ access: org.access, userRole: _u.role, userAccessMode: _u.accessMode, kind: "GENERAL" });
    // Only ADMIN and MANAGER can seed default accounts
    if (!["ADMIN", "MANAGER"].includes(_u.role)) return;
    const seedOrgId = _u.orgId;
    const db = orgDb(seedOrgId);

    // The accounts the app posts to automatically go in first, locked, so the
    // optional list below can never give one of them another meaning.
    await prisma.$transaction((tx) => ensureCoreAccounts(tx, seedOrgId));

    // Fetch codes that already exist so we can skip them
    const existing = await db.chartOfAccount.findMany({ select: { code: true } });
    const existingCodes = new Set(existing.map((a: { code: string }) => a.code));

    const toCreate = DEFAULT_COA.filter((a) => !existingCodes.has(a.code));
    if (toCreate.length === 0) return;

    await db.chartOfAccount.createMany({
      data: toCreate.map((a) => ({
        code:        a.code,
        name:        a.name,
        type:        a.type,
        description: a.description ?? null,
        isSystem:    false,
        isActive:    true,
        orgId:       seedOrgId,
      })),
    });
    revalidatePath("/finance/accounts");
  }

  const now = new Date();
  const tz = await loadOrgZone(orgId);
  const thisMonthStart = startOfMonthIn(now, tz);
  const thisMonthEnd = endOfMonthIn(now, tz);

  const [allAccounts, allTimeLines, thisMonthLines] = await Promise.all([
    db.chartOfAccount.findMany({
      where: {},
      orderBy: [{ type: "asc" }, { code: "asc" }],
      include: { parent: { select: { code: true, name: true } } },
    }),
    // Posted debits and credits per account, summed by the database: this
    // used to load every journal line the organisation has ever posted.
    prisma.journalLine.groupBy({
      by: ["accountId"],
      where: { journalEntry: { orgId, status: JOURNAL_IN_BOOKS } },
      _sum: { debit: true, credit: true },
    }),
    // The same for this month's activity.
    prisma.journalLine.groupBy({
      by: ["accountId"],
      where: {
        journalEntry: {
          orgId,
          status: JOURNAL_IN_BOOKS,
          date: { gte: thisMonthStart, lte: thisMonthEnd },
        },
      },
      _sum: { debit: true, credit: true },
    }),
  ]);

  // Salary accounts, and what is in them, are for those who may see salaries.
  const accounts = can.viewSalaries(user) ? allAccounts : allAccounts.filter((a) => !isSalaryAccount(a));

  // Aggregate balance per account (all time)
  const balanceMap = new Map<string, number>();
  for (const l of allTimeLines) {
    const acc = accounts.find((a) => a.id === l.accountId);
    if (!acc) continue;
    const isDebitNormal = acc.type === "ASSET" || acc.type === "EXPENSE";
    const debit = l._sum.debit ?? 0;
    const credit = l._sum.credit ?? 0;
    const net = isDebitNormal ? debit - credit : credit - debit;
    balanceMap.set(l.accountId, (balanceMap.get(l.accountId) ?? 0) + net);
  }

  // Aggregate this month's net activity per account
  const monthlyMap = new Map<string, number>();
  for (const l of thisMonthLines) {
    const acc = accounts.find((a) => a.id === l.accountId);
    if (!acc) continue;
    const isDebitNormal = acc.type === "ASSET" || acc.type === "EXPENSE";
    const debit = l._sum.debit ?? 0;
    const credit = l._sum.credit ?? 0;
    const net = isDebitNormal ? debit - credit : credit - debit;
    monthlyMap.set(l.accountId, (monthlyMap.get(l.accountId) ?? 0) + net);
  }

  // The organisation's own currency, not a literal. A tenant whose books are
  // kept in KES was shown every figure on this page labelled UGX.
  const currency =
    (await prisma.organization.findUnique({
      where: { id: user.orgId ?? "" },
      select: { baseCurrency: true },
    }).catch(readFailed("(app)/finance/accounts/page.tsx", null)))?.baseCurrency ?? "UGX";

  const byType = ACCOUNT_TYPES.map((t) => ({
    type: t,
    items: accounts.filter((a) => a.type === t),
    totalBalance: accounts
      .filter((a) => a.type === t)
      .reduce((s, a) => s + (balanceMap.get(a.id) ?? 0), 0),
  }));

  const totals: Record<AccountType, number> = { ASSET: 0, LIABILITY: 0, EQUITY: 0, REVENUE: 0, EXPENSE: 0 };
  for (const t of ACCOUNT_TYPES) totals[t] = accounts.filter((a) => a.type === t).length;

  // The tab and the search narrow the rows shown; every card, count and total
  // above them is still worked out from all the accounts.
  const typeFilter = ACCOUNT_TYPES.find((t) => t.toLowerCase() === (acctParams.type ?? "").trim().toLowerCase()) ?? null;
  const q = (acctParams.q ?? "").trim();
  const needle = q.toLowerCase();
  const shownAccounts = ACCOUNT_TYPES.flatMap((t) =>
    accounts.filter(
      (a) =>
        a.type === t &&
        (!typeFilter || a.type === typeFilter) &&
        (!needle || [a.code, a.name, a.description ?? ""].some((v) => v.toLowerCase().includes(needle))),
    ),
  );
  const listHref = (type: AccountType | null, query: string) => {
    const p = new URLSearchParams();
    if (type) p.set("type", type.toLowerCase());
    if (query) p.set("q", query);
    const qs = p.toString();
    return qs ? `/finance/accounts?${qs}` : "/finance/accounts";
  };

  const hasActivity = (acc: (typeof accounts)[number]) =>
    (balanceMap.get(acc.id) ?? 0) !== 0 || (monthlyMap.get(acc.id) ?? 0) !== 0;
  const balanceText = (acc: (typeof accounts)[number]) => {
    const balance = balanceMap.get(acc.id) ?? 0;
    return balance !== 0 ? `${balance < 0 ? "−" : ""}${formatMoneyCompact(Math.abs(balance), currency)}` : "—";
  };
  const monthText = (acc: (typeof accounts)[number]) => {
    const monthly = monthlyMap.get(acc.id) ?? 0;
    return monthly !== 0 ? `${monthly >= 0 ? "+" : "−"}${formatMoneyCompact(Math.abs(monthly), currency)}` : null;
  };
  const statusBadge = (acc: (typeof accounts)[number]) =>
    acc.isSystem ? (
      <StatusBadge tone="neutral">Built in</StatusBadge>
    ) : (
      <StatusBadge tone={acc.isActive ? "success" : "neutral"}>{acc.isActive ? "Active" : "Inactive"}</StatusBadge>
    );

  // Named so the same row actions render in the desktop table AND mobile card.
  const renderAccountActions = (acc: (typeof accounts)[number]) => {
    if (!hasActivity(acc) && acc.isSystem) return null;
    return (
      <RowActionsMenu label={`Account ${acc.code} ${acc.name}`}>
        {hasActivity(acc) && (
          <MenuActionLink href={`/finance/accounts/${linkRef(acc.code, acc.id)}`} icon="open">Open</MenuActionLink>
        )}
        {!acc.isSystem && (
          <>
            <form action={toggleActive}>
              <input type="hidden" name="id" value={acc.id} />
              <MenuActionButton icon="save">{acc.isActive ? "Deactivate" : "Activate"}</MenuActionButton>
            </form>
            <MenuSection label="Danger zone" />
            <MenuDestructiveRow>
              <form action={deleteAccount}>
                <input type="hidden" name="id" value={acc.id} />
                <ConfirmSubmitButton
                  message="Delete this account? Cannot be undone if it has no transactions."
                  className="w-full px-3 py-1.5 text-left text-sm text-red-600 hover:bg-red-500/10 dark:text-red-400"
                >
                  Delete
                </ConfirmSubmitButton>
              </form>
            </MenuDestructiveRow>
          </>
        )}
      </RowActionsMenu>
    );
  };

  const quietButton =
    "rounded-[10px] border border-[var(--line)] px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]";
  const filledButton = "btn-premium rounded-[10px] px-3.5 py-2 text-[0.8125rem] font-semibold";
  const phoneFilledButton = "btn-premium shrink-0 rounded-xl px-3.5 py-2.5 text-[0.8125rem] font-semibold";
  const noAccounts = accounts.length === 0;
  const addAccount = (triggerClassName: string) => (
    <AddAccountDialog
      action={createAccount}
      types={ACCOUNT_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
      parents={accounts.map((a) => ({ id: a.id, code: a.code, name: a.name }))}
      triggerClassName={triggerClassName}
    />
  );
  // With no accounts the thing to do next is load the standard set; after
  // that it is adding one, and the standard set becomes a quiet top-up.
  const loadStandard = (className: string) => (
    <form action={seedDefaults}>
      <SubmitButton bare className={className}>Load standard accounts</SubmitButton>
    </form>
  );
  // The other things to do here; a laptop gets them in the toolbar, a phone under it.
  const otherActions = (
    <>
      <Link href="/finance/reports/pl" className={quietButton}>Profit and loss</Link>
      {noAccounts ? (
        addAccount(quietButton)
      ) : (
        <form action={seedDefaults}>
          <SubmitButton bare title="Adds any standard accounts that are missing. Codes you already have are left alone." className={quietButton}>
            Add missing standard accounts
          </SubmitButton>
        </form>
      )}
    </>
  );

  return (
    <section className="space-y-4">
      <FormErrorBanner message={acctParams.error} />

      <StatCards cards={(["ASSET", "LIABILITY", "REVENUE", "EXPENSE"] as const).map((type) => {
          const bal = byType.find((b) => b.type === type)!.totalBalance;
          return {
            key: type,
            label: TYPE_PLURAL[type],
            value: bal !== 0 ? formatMoneyCompact(Math.abs(bal), currency) : "—",
            sub: `${totals[type]} account${totals[type] !== 1 ? "s" : ""}`,
            href: listHref(type, ""),
            active: typeFilter === type,
            muted: bal === 0,
          };
        })} />

      <DocListToolbar
        action="/finance/accounts"
        q={q}
        hidden={{ type: typeFilter ? typeFilter.toLowerCase() : "" }}
        clearHref={listHref(typeFilter, "")}
        label="Search accounts"
        placeholder="Search code or name"
        phonePlaceholder="Search accounts"
        navLabel="Filter by kind of account"
        tabs={[
          { key: "all", label: "All", href: listHref(null, q), active: !typeFilter, count: accounts.length },
          ...ACCOUNT_TYPES.map((t) => ({
            key: t.toLowerCase(),
            label: TYPE_PLURAL[t],
            href: listHref(t, q),
            active: typeFilter === t,
            count: totals[t],
          })),
        ]}
        extra={otherActions}
        primary={noAccounts ? loadStandard(filledButton) : addAccount(filledButton)}
        phonePrimary={noAccounts ? loadStandard(phoneFilledButton) : addAccount(phoneFilledButton)}
        phoneExtra={<>{otherActions}</>}
      />

      <DataTable stickyHeader
        rows={shownAccounts}
        getRowKey={(acc) => acc.id}
        empty={
          noAccounts ? (
            "No accounts yet. Load the standard accounts (40 you can change afterwards) or add your own."
          ) : q ? (
            <>No accounts match. <Link href={listHref(typeFilter, "")} className="text-[var(--accent)] hover:underline">Clear the search</Link></>
          ) : (
            `No ${typeFilter ? TYPE_PLURAL[typeFilter].toLowerCase() : ""} accounts yet.`
          )
        }
        // One heading line per kind of account, with how many and their total.
        renderSectionRow={(acc, i) => {
          if (i > 0 && shownAccounts[i - 1].type === acc.type) return null;
          const group = byType.find((b) => b.type === acc.type)!;
          const shownCount = shownAccounts.filter((a) => a.type === acc.type).length;
          return (
            <span className="flex items-center justify-between gap-3 text-[0.75rem]">
              <span className="flex items-center gap-2">
                <StatusBadge tone={toneFor(TYPE_TONES, acc.type)}>{TYPE_PLURAL[acc.type]}</StatusBadge>
                <span>{shownCount} account{shownCount !== 1 ? "s" : ""}</span>
              </span>
              {!q && group.totalBalance !== 0 && (
                <span className="text-[0.8125rem] font-bold tabular-nums text-[var(--ink)]">
                  {formatMoneyCompact(Math.abs(group.totalBalance), currency)}
                </span>
              )}
            </span>
          );
        }}
        columns={[
          {
            key: "code",
            header: "Code",
            cell: (acc) =>
              hasActivity(acc) ? (
                <Link href={`/finance/accounts/${linkRef(acc.code, acc.id)}`} className="mono font-semibold text-[var(--ink)] hover:underline">
                  {acc.code}
                </Link>
              ) : (
                <span className="mono font-semibold text-[var(--ink)]">{acc.code}</span>
              ),
          },
          {
            key: "name",
            header: "Name",
            cell: (acc) => (
              <>
                {hasActivity(acc) ? (
                  <Link
                    href={`/finance/accounts/${linkRef(acc.code, acc.id)}`}
                    className="font-medium text-[var(--ink)] hover:text-[var(--accent)] hover:underline"
                  >
                    {acc.name}
                  </Link>
                ) : (
                  <span className="font-medium text-[var(--ink)]">{acc.name}</span>
                )}
                {acc.description && (
                  <p className="text-[0.75rem] text-[var(--ink-muted)]">{acc.description}</p>
                )}
              </>
            ),
          },
          {
            key: "parent",
            header: "Sits under",
            headerClassName: "hidden xl:table-cell",
            className: "hidden text-[var(--ink-muted)] xl:table-cell",
            cell: (acc) => (acc.parent ? `${acc.parent.code} ${acc.parent.name}` : "—"),
          },
          {
            key: "balance",
            header: "Balance",
            align: "right",
            className: "whitespace-nowrap tabular-nums",
            cell: (acc) => {
              const balance = balanceMap.get(acc.id) ?? 0;
              return balance !== 0 ? (
                <Link
                  href={`/finance/accounts/${linkRef(acc.code, acc.id)}`}
                  className={`font-semibold tabular-nums hover:underline ${balance >= 0 ? "text-[var(--ink)]" : "text-red-600 dark:text-red-400"}`}
                >
                  {balanceText(acc)}
                </Link>
              ) : (
                <span className="text-[var(--ink-muted)]">—</span>
              );
            },
          },
          {
            key: "month",
            header: "This month",
            align: "right",
            className: "whitespace-nowrap tabular-nums",
            cell: (acc) => {
              const monthly = monthlyMap.get(acc.id) ?? 0;
              return monthly !== 0 ? (
                <span className={`font-semibold tabular-nums ${monthly >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                  {monthText(acc)}
                </span>
              ) : (
                <span className="text-[var(--ink-muted)]">—</span>
              );
            },
          },
          {
            key: "status",
            header: "Status",
            cell: (acc) => statusBadge(acc),
          },
        ]}
        actions={renderAccountActions}
        renderMobileCard={(acc) => {
          const month = monthText(acc);
          const lines = (
            <>
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 text-[0.9375rem] font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">
                  <span className="mono">{acc.code}</span> {acc.name}
                </p>
                <p className={`shrink-0 text-[0.9375rem] font-bold tabular-nums ${(balanceMap.get(acc.id) ?? 0) >= 0 ? "text-[var(--ink)]" : "text-red-600 dark:text-red-400"}`}>
                  {balanceText(acc)}
                </p>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-3 text-[0.75rem]">
                <p className="min-w-0 text-[var(--ink-muted)] [overflow-wrap:anywhere]">
                  {TYPE_PLURAL[acc.type]}
                  {acc.parent ? `, under ${acc.parent.code} ${acc.parent.name}` : ""}
                  {month ? `, ${month} this month` : ""}
                </p>
                <span className="shrink-0">{statusBadge(acc)}</span>
              </div>
            </>
          );
          return (
            <div className="relative">
              {hasActivity(acc) ? (
                <Link href={`/finance/accounts/${linkRef(acc.code, acc.id)}`} className="block px-4 py-3 pr-14 active:bg-[var(--panel-strong)]/60">
                  {lines}
                </Link>
              ) : (
                <div className="px-4 py-3 pr-14">{lines}</div>
              )}
              <div className="absolute right-2 top-1/2 -translate-y-1/2">{renderAccountActions(acc)}</div>
            </div>
          );
        }}
      />
    </section>
  );
}

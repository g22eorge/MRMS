import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

import { loadOpeningBalances } from "@/lib/finance/opening-balances";
import { loadPayables } from "@/lib/finance/payables";
import { loadAgedReceivables } from "@/lib/finance/aged-receivables";
import { loadTrialBalance } from "@/lib/finance/statement-figures";

/**
 * What is missing from the books, in plain words.
 *
 * The books are cash-basis and every entry balances, so the trial balance says
 * "balanced" even when half the business never reached them. This lists what
 * an owner should know about, each with the page that fixes or explains it.
 *
 * "action" findings need the owner to do something; "info" findings are
 * expected (unpaid invoices are not in cash-basis books) but worth seeing.
 */

export type BooksFinding = {
  id: string;
  tone: "action" | "info";
  title: string;
  body: string;
  href: string;
  cta: string;
};

export type BooksCheck = {
  findings: BooksFinding[];
  /** Findings that need the owner to act. */
  actionCount: number;
};

/** Days a till, mobile money or bank line may wait before it counts as unchecked. */
export const CHECK_AFTER_DAYS = 14;

async function countPaymentsOutsideBooks(orgId: string): Promise<number> {
  // Customer money in with no posting. Adjustments are books-only by design and
  // refunds are their own records, so neither is expected to post here.
  const rows = await prisma.$queryRaw<Array<{ n: bigint }>>(Prisma.sql`
    SELECT count(*)::bigint AS n
    FROM "Payment" p
    WHERE p."orgId" = ${orgId}
      AND p.kind NOT IN ('ADJUSTMENT', 'REFUND')
      AND NOT EXISTS (
        SELECT 1 FROM "JournalEntry" j
        WHERE j."orgId" = p."orgId"
          AND (j.reference = 'pay:' || p.id OR j.reference LIKE 'pay:' || p.id || ':%')
      )`);
  return Number(rows[0]?.n ?? 0);
}

async function countRefundsOutsideBooks(orgId: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ n: bigint }>>(Prisma.sql`
    SELECT count(*)::bigint AS n
    FROM "Refund" r
    WHERE r."orgId" = ${orgId}
      AND NOT EXISTS (
        SELECT 1 FROM "JournalEntry" j
        WHERE j."orgId" = r."orgId"
          AND (j.reference = 'refund:' || r.id OR j.reference LIKE 'refund:' || r.id || ':%')
      )`);
  return Number(rows[0]?.n ?? 0);
}

async function countPaidExpensesOutsideBooks(orgId: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ n: bigint }>>(Prisma.sql`
    SELECT count(*)::bigint AS n
    FROM "Expense" e
    WHERE e."orgId" = ${orgId}
      AND e."paidAt" IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM "JournalEntry" j
        WHERE j."orgId" = e."orgId"
          AND (
            j.reference = 'expense:' || e.id
            OR j.reference LIKE 'expense:' || e.id || ':%'
            OR j.reference IN (SELECT 'expensepay:' || ep.id FROM "ExpensePayment" ep WHERE ep."expenseId" = e.id)
          )
      )`);
  return Number(rows[0]?.n ?? 0);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export async function loadBooksCheck(params: {
  orgId: string;
  baseCurrency: string;
  zone?: string;
  now?: Date;
  formatMoney: (amount: number) => string;
}): Promise<BooksCheck> {
  const { orgId, baseCurrency, formatMoney } = params;
  const now = params.now ?? new Date();
  const checkBefore = new Date(now.getTime() - CHECK_AFTER_DAYS * 86_400_000);

  const [opening, paymentsMissing, refundsMissing, expensesMissing, unchecked, manualAccounts, trial, receivables, payables] =
    await Promise.all([
      loadOpeningBalances(prisma, orgId),
      countPaymentsOutsideBooks(orgId),
      countRefundsOutsideBooks(orgId),
      countPaidExpensesOutsideBooks(orgId),
      prisma.bankTransaction.groupBy({
        by: ["bankAccountId"],
        where: { orgId, reconciledAt: null, date: { lt: checkBefore } },
        _count: { _all: true },
      }),
      prisma.bankAccount.findMany({
        where: { orgId, ledgerCode: null, transactions: { some: {} } },
        select: { name: true },
      }),
      loadTrialBalance({ orgId, asOf: now }),
      loadAgedReceivables({ orgId, baseCurrency, zone: params.zone, asAt: now }),
      loadPayables(orgId, baseCurrency, now),
    ]);

  const findings: BooksFinding[] = [];

  if (!opening.entered) {
    findings.push({
      id: "no-opening",
      tone: "action",
      title: "No starting position",
      body: "The books do not know the cash, bank, mobile money or stock the business started with, so the balance sheet starts from nothing.",
      href: "/finance/setup",
      cta: "Set up your books",
    });
  }

  if (!trial.balanced) {
    findings.push({
      id: "not-balanced",
      tone: "action",
      title: "The books do not add up",
      body: `Debits and credits differ by ${formatMoney(Math.abs(trial.difference))}. This should never happen; look for a recent manual entry.`,
      href: "/finance/reports/trial-balance",
      cta: "Open trial balance",
    });
  }

  if (paymentsMissing + refundsMissing + expensesMissing > 0) {
    const parts = [
      paymentsMissing ? plural(paymentsMissing, "customer payment", "customer payments") : null,
      refundsMissing ? plural(refundsMissing, "refund", "refunds") : null,
      expensesMissing ? plural(expensesMissing, "paid expense", "paid expenses") : null,
    ].filter(Boolean);
    findings.push({
      id: "outside-books",
      tone: "action",
      title: "Money recorded but not in the books",
      body: `${parts.join(", ")} have no books entry. Usually these were recorded before the books were switched on, or are waiting for an exchange rate. Your starting position should account for money received before that date.`,
      href: "/finance/setup",
      cta: "Check starting position",
    });
  }

  const uncheckedLines = unchecked.reduce((sum, g) => sum + g._count._all, 0);
  if (uncheckedLines > 0) {
    findings.push({
      id: "unchecked",
      tone: "action",
      title: "Till, mobile money or bank not checked",
      body: `${plural(uncheckedLines, "line is", "lines are")} more than ${CHECK_AFTER_DAYS} days old and not ticked as matching your real statement or till count.`,
      href: "/finance/bank",
      cta: "Check balances",
    });
  }

  if (manualAccounts.length > 0) {
    findings.push({
      id: "manual-accounts",
      tone: "info",
      title: "Accounts outside the books",
      body: `${manualAccounts.map((a) => a.name).join(", ")} ${manualAccounts.length === 1 ? "was" : "were"} added by hand. Payments do not move ${manualAccounts.length === 1 ? "it" : "them"}, and ${manualAccounts.length === 1 ? "its" : "their"} movements are not in the books.`,
      href: "/finance/bank",
      cta: "Open bank",
    });
  }

  if (receivables.totals.total > 0) {
    findings.push({
      id: "receivables",
      tone: "info",
      title: "Customers owe you",
      body: `${formatMoney(receivables.totals.total)} on ${plural(receivables.totals.documents, "unpaid document", "unpaid documents")}. It reaches the books when it is paid.`,
      href: "/finance/reports/aged-receivables",
      cta: "See who owes",
    });
  }

  if (payables.total > 0) {
    findings.push({
      id: "payables",
      tone: "info",
      title: "You owe",
      body: `${formatMoney(payables.total)} in unpaid supplier bills, expenses and technician payouts. It reaches the books when you pay it.`,
      href: "/payables",
      cta: "See what you owe",
    });
  }

  return { findings, actionCount: findings.filter((f) => f.tone === "action").length };
}

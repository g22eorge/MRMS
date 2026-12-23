import type { TxClient } from "@/lib/prisma";
import { vatFractionForReference } from "@/lib/finance/vat-share";
import { assertBooksOpen } from "@/lib/accounting/period-lock";

import { currencyDecimals, normalizeCurrency, roundMoney } from "@/lib/currency";
import { composeUniversalNumber, getOrgNumberConfig } from "@/lib/commercial/org-number";
import { DEFAULT_COA, EXPENSE_CATEGORY_ACCOUNT } from "@/lib/default-coa";

/**
 * Cash-basis double-entry posting service (C5).
 *
 * Business money-events (customer payments, expenses, refunds, supplier
 * payments) post a balanced, POSTED JournalEntry against a small set of
 * system accounts so the ledger — and the P&L / Balance Sheet / Trial
 * Balance reports — populate automatically. Cash basis: revenue and
 * expense are recognised when money moves, not when invoiced.
 *
 * Every post is idempotent on `reference` (e.g. "pay:<paymentId>"): if an
 * entry with that reference already exists for the org, we skip. This makes
 * retries and one-off backfills safe.
 */

type Tx = TxClient;

// Standard cash-basis chart of accounts. Seeded per-org on first post.
export const CORE_ACCOUNTS = [
  { code: "1000", name: "Cash & Bank", type: "ASSET" },
  // Cash sub-accounts: postings hit the channel the money actually moved on,
  // so till, mobile-money and bank balances read straight out of the ledger.
  // 1000 stays as the pooled parent — history booked before channels keeps
  // living there, untouched.
  { code: "1010", name: "Cash on Hand (Till)", type: "ASSET" },
  { code: "1020", name: "Mobile Money", type: "ASSET" },
  { code: "1030", name: "Bank Account", type: "ASSET" },
  // Stock and money owed to suppliers, kept once a business starts its stock
  // books (ADR-014, lib/accounting/stock-books.ts).
  { code: "1200", name: "Inventory / Stock", type: "ASSET" },
  { code: "2000", name: "Accounts Payable", type: "LIABILITY" },
  { code: "2100", name: "VAT Payable", type: "LIABILITY" },
  // Tax held back from a payee for URA (lib/finance/expense-books.ts).
  { code: "2210", name: "Withholding Tax Payable", type: "LIABILITY" },
  { code: "3000", name: "Owner's Equity", type: "EQUITY" },
  { code: "4000", name: "Sales Revenue", type: "REVENUE" },
  { code: "5000", name: "Cost of Sales", type: "EXPENSE" },
  { code: "6000", name: "Operating Expenses", type: "EXPENSE" },
  // Bank and transfer charges are a finance cost, not part of what the goods
  // cost. Keeping them out of 5000 is what lets gross margin stay meaningful
  // while the true landed cost of stock is still reported for pricing.
  { code: "6100", name: "Bank & Transfer Charges", type: "EXPENSE" },
] as const;

export type CoreAccountCode = (typeof CORE_ACCOUNTS)[number]["code"];

/**
 * Which cash sub-account a payment method moves money on. Unknown/empty
 * methods fall back to the pooled 1000 parent, which is also where all
 * pre-channel history lives.
 */
export function cashAccountFor(method?: string | null): CoreAccountCode {
  switch ((method ?? "").trim().toUpperCase()) {
    case "CASH":
      return "1010";
    case "MOBILE_MONEY":
      return "1020";
    case "BANK_TRANSFER":
    case "CARD":
      return "1030";
    default:
      return "1000";
  }
}

/**
 * Whether an account may be created with this code and type (finding 27).
 * The app posts to the core accounts and to the expense category accounts by
 * code, so one of those codes may only be created with its standard type, and
 * it is then locked like the accounts the app creates itself.
 */
export function checkNewAccountCode(code: string, type: string): { ok: true; locked: boolean } | { ok: false; error: string } {
  const core = CORE_ACCOUNTS.find((a) => a.code === code);
  const category = Object.values(EXPENSE_CATEGORY_ACCOUNT).includes(code) ? DEFAULT_COA.find((a) => a.code === code) : undefined;
  const standard = core ?? category;
  if (!standard) return { ok: true, locked: false };
  if (standard.type !== type) {
    const kind = standard.type.toLowerCase();
    const article = /^[aeiou]/.test(kind) ? "an" : "a";
    return { ok: false, error: `${code} is ${standard.name}, which the app posts to automatically, so it can only be ${article} ${kind} account.` };
  }
  return { ok: true, locked: true };
}

/** Ensure the org has the core system accounts; returns a code -> accountId map. */
export async function ensureCoreAccounts(tx: Tx, orgId: string): Promise<Record<string, string>> {
  const existing = await tx.chartOfAccount.findMany({ where: { orgId }, select: { id: true, code: true } });
  const byCode: Record<string, string> = {};
  for (const a of existing) byCode[a.code] = a.id;

  for (const acct of CORE_ACCOUNTS) {
    if (byCode[acct.code]) continue;
    const created = await tx.chartOfAccount.create({
      data: { orgId, code: acct.code, name: acct.name, type: acct.type as never, isSystem: true, isActive: true },
      select: { id: true },
    });
    byCode[acct.code] = created.id;
  }
  return byCode;
}

/**
 * Next universal journal number TAG/JE/YYYY/MM/NNN, shared across manual and
 * auto entries. Uses the atomic per-(orgId,type,year,month) DocumentSequence
 * counter so two money-events posting concurrently in the same org can't
 * compute the same number. Legacy JE-YYYY-#### numbers stay grandfathered.
 */
async function nextEntryNumber(tx: Tx, orgId: string, at: Date): Promise<string> {
  const type = "JE";
  const year = at.getFullYear();
  const month = at.getMonth() + 1;
  // Branding read on the caller's tx (see getOrgNumberConfig deadlock note).
  const { prefix, pad } = await getOrgNumberConfig(orgId, tx);
  for (let attempt = 0; attempt < 25; attempt += 1) {
    let candidate: string;
    try {
      const seq = await tx.documentSequence.upsert({
        where: { orgId_type_year_month: { orgId, type, year, month } },
        create: { orgId, type, year, month, value: 1 },
        update: { value: { increment: 1 } },
        select: { value: true },
      });
      candidate = composeUniversalNumber(prefix, type, at, seq.value, pad);
    } catch (error) {
      if (error instanceof Error && "code" in error && (error as { code?: string }).code === "P2002" && attempt < 24) continue;
      throw error;
    }
    const taken = await tx.journalEntry.findFirst({ where: { entryNumber: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  throw new Error("Could not allocate a unique journal entry number for this organisation.");
}

/**
 * The org's base currency, for rounding ledger lines to a real minor unit.
 *
 * Read on the caller's `tx` — this runs inside interactive write transactions,
 * and on Turso/libSQL a read issued on the global client while such a
 * transaction holds the connection deadlocks it.
 */
async function ledgerCurrency(tx: Tx, orgId: string): Promise<string> {
  // A failed read fails the posting: guessing a currency would round the
  // entry to the wrong minor unit.
  const org = await tx.organization.findUnique({ where: { id: orgId }, select: { baseCurrency: true } });
  return normalizeCurrency(org?.baseCurrency, "UGX");
}

type PostLine = { code: CoreAccountCode | string; debit?: number; credit?: number; memo?: string };

export type PostJournalParams = {
  orgId: string;
  userId: string;
  date?: Date;
  description: string;
  reference?: string; // idempotency key; also shown as the entry ref
  lines: PostLine[];
};

/**
 * Post a balanced journal entry. Returns the created entry id, or null when
 * there is nothing to post (zero total) or an entry with the same reference
 * already exists (idempotent skip). Throws if debits != credits.
 */
export async function postJournalEntry(tx: Tx, params: PostJournalParams): Promise<{ id: string } | null> {
  if (params.reference) {
    const dup = await tx.journalEntry.findFirst({
      where: { orgId: params.orgId, reference: params.reference },
      select: { id: true },
    });
    if (dup) return null;
  }

  const accounts = await ensureCoreAccounts(tx, params.orgId);

  // Round to the org's actual minor unit, not a hardcoded two decimals. The
  // ledger used round2 regardless of currency, so on a zero-decimal currency
  // like UGX every line kept up to two phantom decimals — and because the
  // balance tolerance was a flat 0.01, whether an entry was accepted depended
  // on how many lines it had: three lines each 0.004 out summed past the
  // tolerance while one line did not. Same entry, different verdict.
  const currency = await ledgerCurrency(tx, params.orgId);

  let totalDebit = 0;
  let totalCredit = 0;
  const lineData = params.lines.map((l) => {
    const accountId = accounts[l.code];
    if (!accountId) throw new Error(`Auto-post: unknown account code ${l.code}`);
    const debit = roundMoney(l.debit ?? 0, currency);
    const credit = roundMoney(l.credit ?? 0, currency);
    totalDebit += debit;
    totalCredit += credit;
    return { accountId, debit, credit, description: l.memo ?? null };
  });

  totalDebit = roundMoney(totalDebit, currency);
  totalCredit = roundMoney(totalCredit, currency);
  if (totalDebit <= 0 && totalCredit <= 0) return null;
  // Both sides are now on the same minor-unit grid, so anything beyond half a
  // minor unit is a genuine imbalance rather than accumulated float dust.
  const tolerance = 10 ** -currencyDecimals(currency) / 2;
  if (Math.abs(totalDebit - totalCredit) > tolerance) {
    throw new Error(`Auto-post not balanced: debit ${totalDebit} != credit ${totalCredit} (${params.description})`);
  }

  const date = params.date ?? new Date();
  await assertBooksOpen(tx, params.orgId, date);
  const entryNumber = await nextEntryNumber(tx, params.orgId, date);

  return tx.journalEntry.create({
    data: {
      orgId: params.orgId,
      entryNumber,
      date,
      description: params.description,
      reference: params.reference ?? null,
      status: "POSTED",
      postedAt: new Date(),
      totalAmount: totalDebit,
      createdById: params.userId,
      lines: { create: lineData },
    },
    select: { id: true },
  });
}

/**
 * Post a reversing entry that exactly cancels a prior POSTED entry (found by its
 * `reference`, e.g. "pay:<id>" or "refund:<id>"): same accounts and amounts with
 * debit/credit swapped. Used when a receipt/refund is deleted so the cash-basis
 * ledger doesn't overstate cash. Idempotent on "<reference>:reversal", and a
 * no-op when the original never posted (nothing to reverse).
 */
export async function reverseJournalEntry(
  tx: Tx,
  params: { orgId: string; userId: string; originalReference: string; description?: string; date?: Date },
): Promise<{ id: string } | null> {
  const reversalRef = `${params.originalReference}:reversal`;
  const already = await tx.journalEntry.findFirst({ where: { orgId: params.orgId, reference: reversalRef }, select: { id: true } });
  if (already) return null;

  const original = await tx.journalEntry.findFirst({
    where: { orgId: params.orgId, reference: params.originalReference, status: "POSTED" },
    select: { totalAmount: true, lines: { select: { accountId: true, debit: true, credit: true, description: true } } },
  });
  if (!original || original.lines.length === 0) return null;

  const date = params.date ?? new Date();
  await assertBooksOpen(tx, params.orgId, date);
  const entryNumber = await nextEntryNumber(tx, params.orgId, date);
  const description = params.description ?? `Reversal of ${params.originalReference}`;
  const reversal = await tx.journalEntry.create({
    data: {
      orgId: params.orgId,
      entryNumber,
      date,
      description,
      reference: reversalRef,
      status: "POSTED",
      postedAt: new Date(),
      totalAmount: original.totalAmount,
      createdById: params.userId,
      lines: { create: original.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, description: l.description })) },
    },
    select: { id: true },
  });
  // The stored bank or till balance moved when the original posted; it moves
  // back with the reversal (issue #25).
  await unwindCashAccountMovement(tx, { orgId: params.orgId, originalReference: params.originalReference, reversalReference: reversalRef, date, description });
  return reversal;
}

/** The ledger reference family of one money event: the entry itself and its amendments. */
function postingFamily(orgId: string, reference: string) {
  return {
    orgId,
    status: "POSTED" as const,
    OR: [
      { reference },
      { reference: { startsWith: `${reference}:amend:` } },
      // Delta entries written by the receipts page before amendments existed.
      { reference: { startsWith: `${reference}:adj:` } },
    ],
    NOT: { reference: { endsWith: ":reversal" } },
  };
}

/**
 * Reverse everything a money event has posted: its entry, every amendment of
 * it, and the bank or till balance each one moved. Used when the payment,
 * refund or expense itself is deleted. Idempotent: an entry already reversed
 * is skipped. Returns how many entries were reversed.
 */
export async function reversePosting(
  tx: Tx,
  params: { orgId: string; userId: string; reference: string; description?: string; date?: Date },
): Promise<number> {
  const family = await tx.journalEntry.findMany({
    where: postingFamily(params.orgId, params.reference),
    select: { reference: true, date: true },
    orderBy: { createdAt: "asc" },
  });
  let reversed = 0;
  for (const entry of family) {
    if (!entry.reference) continue;
    const done = await reverseJournalEntry(tx, {
      orgId: params.orgId,
      userId: params.userId,
      originalReference: entry.reference,
      description: params.description,
      date: params.date,
    });
    if (done) reversed += 1;
  }
  return reversed;
}

/**
 * A recorded payment or refund changed amount or channel: take out what it
 * posted and post it afresh, in base currency, on the channel's own account,
 * with the bank or till balance following both steps. The entries keep the
 * original date, so the correction lands in the period the money moved.
 *
 * Does nothing (returns false) when the event never posted, e.g. a books-only
 * adjustment.
 */
export async function amendPosting(
  tx: Tx,
  params: {
    orgId: string;
    userId: string;
    /** The event's own reference, e.g. `pay:<paymentId>`. */
    reference: string;
    /** Money in (a customer payment) or money out (a refund). */
    kind: "RECEIPT" | "REFUND";
    /** The corrected amount, in base currency. */
    amount: number;
    method?: string | null;
    description?: string;
    /**
     * The day the money actually moved, when the correction is to its date:
     * the old entries are reversed on their own date and the new one posts on
     * this one, so the money leaves one period and arrives in the other.
     */
    newDate?: Date;
  },
): Promise<boolean> {
  const { orgId, userId, reference } = params;
  const everPosted = await tx.journalEntry.findFirst({
    where: { orgId, OR: [{ reference }, { reference: { startsWith: `${reference}:amend:` } }] },
    select: { date: true },
    orderBy: { createdAt: "asc" },
  });
  if (!everPosted) return false;
  const date = everPosted.date;

  await reversePosting(tx, { orgId, userId, reference, date, description: `Reversal: ${params.description ?? "amount corrected"}` });
  const amendments = await tx.journalEntry.count({
    where: { orgId, reference: { startsWith: `${reference}:amend:` }, NOT: { reference: { endsWith: ":reversal" } } },
  });
  const event: MoneyEvent = {
    orgId,
    userId,
    amount: params.amount,
    method: params.method,
    date: params.newDate ?? date,
    reference: `${reference}:amend:${amendments + 1}`,
    description: params.description,
  };
  if (params.kind === "REFUND") await postRefund(tx, event);
  else await postSalePayment(tx, event);
  return true;
}

// ---------------------------------------------------------------------------
// Manual entries (issue #32)
// ---------------------------------------------------------------------------

/**
 * The entries that make up the books. A voided entry stays in them, beside
 * the reversing entry voiding wrote, so the two net to nothing and the month
 * the entry was in keeps it. Leaving the voided entry out as well undid it twice.
 */
export const JOURNAL_IN_BOOKS = { in: ["POSTED", "VOID"] as ("POSTED" | "VOID")[] };

/**
 * A manual entry that moves till, mobile money or bank moves the matching
 * automatic bank account too, as a payment's posting does (finding 26).
 * `reverse` undoes it when the entry is voided. Idempotent per entry and code.
 */
export async function mirrorManualEntryCash(
  tx: Tx,
  params: { orgId: string; entryId: string; reverse?: boolean; date?: Date },
): Promise<void> {
  const entry = await tx.journalEntry.findFirst({
    where: { id: params.entryId, orgId: params.orgId },
    select: { entryNumber: true, date: true, description: true, lines: { select: { debit: true, credit: true, account: { select: { code: true } } } } },
  });
  if (!entry) return;
  const byCode = new Map<string, number>();
  for (const line of entry.lines) {
    if (!CHANNEL_ACCOUNT_NAMES[line.account.code]) continue;
    byCode.set(line.account.code, (byCode.get(line.account.code) ?? 0) + line.debit - line.credit);
  }
  for (const [code, net] of byCode) {
    if (!net) continue;
    await recordCashAccountMovement(tx, {
      orgId: params.orgId,
      code,
      amount: params.reverse ? -net : net,
      date: params.reverse ? params.date ?? new Date() : entry.date,
      description: `${params.reverse ? "Void of " : ""}${entry.entryNumber} ${entry.description}`.slice(0, 200),
      reference: `journal:${params.entryId}:${code}${params.reverse ? ":void" : ""}`,
    });
  }
}

/**
 * References the system writes when it posts a money event. An entry carrying
 * one belongs to that payment, refund, expense or payout: it is corrected by
 * correcting the record, never by hand, and a manual entry may not borrow one
 * (the posting's duplicate check would then skip the real event).
 */
const SYSTEM_REFERENCE = /^(pay|wht|refund|expense|expense-owed|expensepay|supplier-pay|supplier-fee|supplier-refund|supplier-bill|supplier-credit|stockbooks|cogs|techpay|journal-void|bank|opening):/i;

export function isSystemEntryReference(reference: string | null | undefined): boolean {
  return Boolean(reference && SYSTEM_REFERENCE.test(reference.trim()));
}

export type ManualEntryLine = { accountId: string; debit: number; credit: number; description?: string | null };

export type CreateManualEntryResult =
  | { status: "CREATED"; id: string; entryNumber: string; totalAmount: number }
  | { status: "TOO_FEW_LINES" }
  | { status: "NOT_BALANCED"; totalDebit: number; totalCredit: number }
  /** A line names an account that is not this organisation's. */
  | { status: "UNKNOWN_ACCOUNT" }
  | { status: "RESERVED_REFERENCE" };

/** A hand-written entry, saved as a draft. */
export async function createManualEntry(
  tx: Tx,
  input: { orgId: string; userId: string; date: Date; description: string; reference?: string | null; lines: ManualEntryLine[] },
): Promise<CreateManualEntryResult> {
  const { orgId } = input;
  if (isSystemEntryReference(input.reference)) return { status: "RESERVED_REFERENCE" };

  const currency = await ledgerCurrency(tx, orgId);
  const lines = input.lines
    .map((l) => ({
      accountId: l.accountId,
      debit: roundMoney(Math.max(0, l.debit || 0), currency),
      credit: roundMoney(Math.max(0, l.credit || 0), currency),
      description: l.description?.trim() || null,
    }))
    .filter((l) => l.debit > 0 || l.credit > 0);
  if (lines.length < 2) return { status: "TOO_FEW_LINES" };

  const totalDebit = roundMoney(lines.reduce((sum, l) => sum + l.debit, 0), currency);
  const totalCredit = roundMoney(lines.reduce((sum, l) => sum + l.credit, 0), currency);
  if (Math.abs(totalDebit - totalCredit) > 10 ** -currencyDecimals(currency) / 2) {
    return { status: "NOT_BALANCED", totalDebit, totalCredit };
  }

  const accountIds = [...new Set(lines.map((l) => l.accountId))];
  const owned = await tx.chartOfAccount.count({ where: { orgId, id: { in: accountIds } } });
  if (owned !== accountIds.length) return { status: "UNKNOWN_ACCOUNT" };

  const entryNumber = await nextEntryNumber(tx, orgId, input.date);
  const entry = await tx.journalEntry.create({
    data: {
      orgId,
      entryNumber,
      date: input.date,
      description: input.description,
      reference: input.reference?.trim() || null,
      status: "DRAFT",
      totalAmount: totalDebit,
      createdById: input.userId,
      lines: { create: lines },
    },
    select: { id: true },
  });
  return { status: "CREATED", id: entry.id, entryNumber, totalAmount: totalDebit };
}

export type VoidManualEntryResult =
  | { status: "VOIDED"; entryNumber: string }
  /** No posted entry with this id in the organisation (or already voided). */
  | { status: "NOT_FOUND" }
  /** Written by a payment, refund, expense or payout. */
  | { status: "SYSTEM_ENTRY" };

/**
 * Void a posted manual entry and post the entry that reverses it, so the
 * amount does not vanish from the reports while the books say otherwise.
 */
export async function voidManualEntry(
  tx: Tx,
  input: { orgId: string; userId: string; entryId: string },
): Promise<VoidManualEntryResult> {
  const { orgId } = input;
  const entry = await tx.journalEntry.findFirst({
    where: { id: input.entryId, orgId, status: "POSTED" },
    select: {
      id: true, entryNumber: true, description: true, reference: true, totalAmount: true, date: true,
      lines: { select: { accountId: true, debit: true, credit: true, description: true } },
    },
  });
  if (!entry) return { status: "NOT_FOUND" };
  if (isSystemEntryReference(entry.reference)) return { status: "SYSTEM_ENTRY" };
  // Voiding takes the entry out of its own month, so a closed month refuses it.
  await assertBooksOpen(tx, orgId, entry.date);

  // Claimed by the update: of two voids at once, one finds the entry posted.
  const claimed = await tx.journalEntry.updateMany({ where: { id: entry.id, orgId, status: "POSTED" }, data: { status: "VOID" } });
  if (!claimed.count) return { status: "NOT_FOUND" };

  const reversalRef = `journal-void:${entry.id}`;
  const already = await tx.journalEntry.findFirst({ where: { orgId, reference: reversalRef }, select: { id: true } });
  if (!already && entry.lines.length > 0) {
    const now = new Date();
    await tx.journalEntry.create({
      data: {
        orgId,
        entryNumber: await nextEntryNumber(tx, orgId, now),
        date: now,
        description: `Reversal — void of ${entry.entryNumber} (${entry.description})`.slice(0, 500),
        reference: reversalRef,
        status: "POSTED",
        postedAt: now,
        totalAmount: entry.totalAmount,
        createdById: input.userId,
        lines: { create: entry.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, description: l.description })) },
      },
    });
  }
  return { status: "VOIDED", entryNumber: entry.entryNumber };
}

// ---------------------------------------------------------------------------
// Event helpers (cash basis)
// ---------------------------------------------------------------------------

const CHANNEL_ACCOUNT_NAMES: Record<string, string> = {
  "1010": "Cash on Hand (Till)",
  "1020": "Mobile Money",
  "1030": "Bank Account",
};

/**
 * Mirror a cash-channel posting into the org's tracked bank account for that
 * channel, creating it (opening zero) on first movement. Manual accounts
 * (no ledgerCode) are never touched. Idempotent on `bank:<reference>`, so a
 * retried posting moves the balance once. Amounts are base-currency, signed:
 * positive in, negative out. Only call after the journal post succeeds — a
 * skipped (duplicate) post must not move money twice.
 */
export async function recordCashAccountMovement(
  tx: Tx,
  params: {
    orgId: string;
    code: string;
    amount: number;
    date?: Date;
    description?: string;
    reference?: string;
  },
): Promise<void> {
  if (!params.amount || !CHANNEL_ACCOUNT_NAMES[params.code]) return;
  const bankRef = params.reference ? `bank:${params.reference}` : null;
  if (bankRef) {
    const dup = await tx.bankTransaction.findFirst({
      where: { orgId: params.orgId, reference: bankRef },
      select: { id: true },
    });
    if (dup) return;
  }
  let account = await tx.bankAccount.findFirst({
    where: { orgId: params.orgId, ledgerCode: params.code },
    select: { id: true, currency: true },
  });
  if (!account) {
    const org = await tx.organization.findUnique({
      where: { id: params.orgId },
      select: { baseCurrency: true },
    }).catch(() => null);
    const label = CHANNEL_ACCOUNT_NAMES[params.code] ?? params.code;
    account = await tx.bankAccount.create({
      data: {
        orgId: params.orgId,
        name: label,
        bankName: label,
        currency: org?.baseCurrency ?? "UGX",
        openingBalance: 0,
        currentBalance: 0,
        ledgerCode: params.code,
      },
      select: { id: true, currency: true },
    });
  }
  const inward = params.amount > 0;
  await tx.bankTransaction.create({
    data: {
      orgId: params.orgId,
      bankAccountId: account.id,
      date: params.date ?? new Date(),
      description: params.description ?? "Till movement",
      amount: Math.abs(params.amount),
      currency: account.currency,
      type: inward ? "CREDIT" : "DEBIT",
      reference: bankRef,
    },
  });
  await tx.bankAccount.update({
    where: { id: account.id },
    data: { currentBalance: { increment: params.amount } },
  });
}

/**
 * Undo the bank or till movement a posting made, when that posting is
 * reversed. Only a movement that was actually recorded is undone: history
 * posted before balances were tracked never moved one. Idempotent on
 * `bank:<reversalReference>`.
 */
async function unwindCashAccountMovement(
  tx: Tx,
  params: { orgId: string; originalReference: string; reversalReference: string; date: Date; description: string },
): Promise<void> {
  const original = await tx.bankTransaction.findFirst({
    where: { orgId: params.orgId, reference: `bank:${params.originalReference}` },
    select: { bankAccountId: true, amount: true, currency: true, type: true },
  });
  if (!original) return;
  const bankRef = `bank:${params.reversalReference}`;
  const already = await tx.bankTransaction.findFirst({ where: { orgId: params.orgId, reference: bankRef }, select: { id: true } });
  if (already) return;
  const wasInward = original.type === "CREDIT";
  await tx.bankTransaction.create({
    data: {
      orgId: params.orgId,
      bankAccountId: original.bankAccountId,
      date: params.date,
      description: params.description,
      amount: original.amount,
      currency: original.currency,
      type: wasInward ? "DEBIT" : "CREDIT",
      reference: bankRef,
    },
  });
  await tx.bankAccount.update({
    where: { id: original.bankAccountId },
    data: { currentBalance: { increment: wasInward ? -original.amount : original.amount } },
  });
}

type MoneyEvent = {
  orgId: string;
  userId: string;
  amount: number;
  date?: Date;
  reference?: string;
  description?: string;
  /** Payment channel (CASH, MOBILE_MONEY, …) — selects the cash sub-account. */
  method?: string | null;
};

/**
 * The VAT in a payment or refund: the same share as the document it pays
 * (finding 99), rounded to the ledger's own minor unit; the rest is revenue.
 *
 * It used to round to the cent. postJournalEntry then rounds every line to the
 * ledger currency, so on UGX a VAT of exactly x.50 rounded up on both the VAT
 * and the revenue line, credits came to one shilling more than the debit, and
 * the entry threw "not balanced". That refused the whole payment: 25,000 on a
 * 50,000 sale carrying 7,627 VAT could never be taken (owner, 2026-12-20).
 * Rounding the VAT first leaves revenue as an exact remainder.
 */
async function vatPart(tx: Tx, p: MoneyEvent): Promise<number> {
  const fraction = await vatFractionForReference(tx, p.orgId, p.reference);
  const currency = await ledgerCurrency(tx, p.orgId);
  return roundMoney(p.amount * fraction, currency);
}

/**
 * Customer payment received (POS sale or invoice): Dr cash channel, Cr Sales
 * Revenue for the part earned, Cr VAT owed (2100) for the VAT in it.
 */
export async function postSalePayment(tx: Tx, p: MoneyEvent): Promise<void> {
  if (!(p.amount > 0)) return;
  const cash = cashAccountFor(p.method);
  const vat = await vatPart(tx, p);
  const posted = await postJournalEntry(tx, {
    orgId: p.orgId,
    userId: p.userId,
    date: p.date,
    description: p.description ?? "Payment received",
    reference: p.reference,
    lines: [
      { code: cash, debit: p.amount, memo: "Cash received" },
      { code: "4000", credit: p.amount - vat, memo: "Sales revenue" },
      ...(vat > 0 ? [{ code: "2100", credit: vat, memo: "VAT collected" }] : []),
    ],
  });
  if (posted) {
    await recordCashAccountMovement(tx, {
      orgId: p.orgId, code: cash, amount: p.amount, date: p.date,
      description: p.description ?? "Payment received", reference: p.reference,
    });
  }
}

/** Where tax a client withheld is kept until it is claimed from URA. */
export const TAX_WITHHELD_ACCOUNT = "1110";

/**
 * Tax a client withheld from an invoice (owner 2026-12-22): Uganda's 6%
 * withholding tax, which a client such as New Vision pays to URA in place of
 * paying it to us. No money came in, so no cash account moves. The amount is
 * still earned, and it comes back as a credit against our own tax, so it is
 * kept as a receivable in Other Receivables (1110) until it is claimed.
 *
 * It carries the invoice's VAT share like any payment on it, so the invoice's
 * payments together post exactly its revenue and its VAT.
 *
 * Posted against `wht:<paymentId>`; the payment is an ADJUSTMENT, which every
 * cash report already leaves out.
 */
export async function postTaxWithheld(tx: Tx, p: Omit<MoneyEvent, "reference" | "method"> & { paymentId: string }): Promise<void> {
  if (!(p.amount > 0)) return;
  const existing = await tx.chartOfAccount.findFirst({ where: { orgId: p.orgId, code: TAX_WITHHELD_ACCOUNT }, select: { type: true, isActive: true } });
  if (existing && (existing.type !== "ASSET" || !existing.isActive)) {
    throw new Error(`Account ${TAX_WITHHELD_ACCOUNT} is not an active asset account, so tax withheld cannot be posted to it.`);
  }
  if (!existing) {
    const def = DEFAULT_COA.find((a) => a.code === TAX_WITHHELD_ACCOUNT);
    await tx.chartOfAccount.upsert({
      where: { orgId_code: { orgId: p.orgId, code: TAX_WITHHELD_ACCOUNT } },
      create: { orgId: p.orgId, code: TAX_WITHHELD_ACCOUNT, name: def?.name ?? "Other Receivables", type: "ASSET", description: def?.description ?? null, isSystem: true, isActive: true },
      update: {},
    });
  }
  const vat = await vatPart(tx, { ...p, reference: `pay:${p.paymentId}` });
  await postJournalEntry(tx, {
    orgId: p.orgId,
    userId: p.userId,
    date: p.date,
    description: p.description ?? "Tax withheld by the client",
    reference: `wht:${p.paymentId}`,
    lines: [
      { code: TAX_WITHHELD_ACCOUNT, debit: p.amount, memo: "Tax withheld, to claim from URA" },
      { code: "4000", credit: p.amount - vat, memo: "Sales revenue" },
      ...(vat > 0 ? [{ code: "2100", credit: vat, memo: "VAT collected" }] : []),
    ],
  });
}

/**
 * Customer refund paid out: Dr Sales Revenue (contra) and Dr VAT owed for the
 * VAT given back, in the period refunded; Cr cash channel.
 */
export async function postRefund(tx: Tx, p: MoneyEvent): Promise<void> {
  if (!(p.amount > 0)) return;
  const cash = cashAccountFor(p.method);
  const vat = await vatPart(tx, p);
  const posted = await postJournalEntry(tx, {
    orgId: p.orgId,
    userId: p.userId,
    date: p.date,
    description: p.description ?? "Refund issued",
    reference: p.reference,
    lines: [
      { code: "4000", debit: p.amount - vat, memo: "Refund of sales revenue" },
      ...(vat > 0 ? [{ code: "2100", debit: vat, memo: "VAT given back" }] : []),
      { code: cash, credit: p.amount, memo: "Cash refunded" },
    ],
  });
  if (posted) {
    await recordCashAccountMovement(tx, {
      orgId: p.orgId, code: cash, amount: -p.amount, date: p.date,
      description: p.description ?? "Refund issued", reference: p.reference,
    });
  }
}

/**
 * The expense account a category posts to, created from the standard chart
 * the first time it is used. Falls back to Operating Expenses 6000 when the
 * category has no account of its own, or when the org already uses that code
 * for something that is not an expense.
 */
export async function expenseAccountFor(tx: Tx, orgId: string, category?: string | null): Promise<string> {
  const code = (category && EXPENSE_CATEGORY_ACCOUNT[category]) || "6000";
  if (code === "6000") return code;
  const existing = await tx.chartOfAccount.findFirst({ where: { orgId, code }, select: { type: true, isActive: true } });
  if (existing) return existing.type === "EXPENSE" && existing.isActive ? code : "6000";
  const def = DEFAULT_COA.find((a) => a.code === code);
  if (!def) return "6000";
  // Upsert: two expenses paid at once in a new category both get here.
  await tx.chartOfAccount.upsert({
    where: { orgId_code: { orgId, code } },
    create: { orgId, code: def.code, name: def.name, type: "EXPENSE", description: def.description ?? null, isSystem: true, isActive: true },
    update: {},
  });
  return code;
}

/** Operating expense paid: Dr the category's expense account, Cr cash channel. */
export async function postExpensePayment(
  tx: Tx,
  p: MoneyEvent & {
    category?: string | null;
    /** VAT in this amount, claimed back: Dr 2100 rather than the expense. */
    tax?: number;
    /** Of this amount, held back for URA: Cr 2210, and that much less cash. */
    withheld?: number;
    /** It clears money owed (Dr 2000): the expense was booked when recorded. */
    onAccount?: boolean;
  },
): Promise<void> {
  if (!(p.amount > 0)) return;
  // An entry already written is left alone, so a repeat post creates no account.
  if (p.reference) {
    const dup = await tx.journalEntry.findFirst({ where: { orgId: p.orgId, reference: p.reference }, select: { id: true } });
    if (dup) return;
  }
  const cash = cashAccountFor(p.method);
  const tax = Math.max(0, Math.min(p.tax ?? 0, p.amount));
  const withheld = Math.max(0, Math.min(p.withheld ?? 0, p.amount));
  const paidOut = p.amount - withheld;
  const debits = p.onAccount
    ? [{ code: "2000", debit: p.amount, memo: "Owed for an expense" }]
    : [
        { code: await expenseAccountFor(tx, p.orgId, p.category), debit: p.amount - tax, memo: "Operating expense" },
        ...(tax > 0 ? [{ code: "2100", debit: tax, memo: "VAT on purchases" }] : []),
      ];
  const posted = await postJournalEntry(tx, {
    orgId: p.orgId,
    userId: p.userId,
    date: p.date,
    description: p.description ?? "Expense paid",
    reference: p.reference,
    lines: [
      ...debits,
      ...(paidOut > 0 ? [{ code: cash, credit: paidOut, memo: "Cash paid" }] : []),
      ...(withheld > 0 ? [{ code: "2210", credit: withheld, memo: "Tax withheld, owed to URA" }] : []),
    ],
  });
  if (posted && paidOut > 0) {
    await recordCashAccountMovement(tx, {
      orgId: p.orgId, code: cash, amount: -paidOut, date: p.date,
      description: p.description ?? "Expense paid", reference: p.reference,
    });
  }
}

/** External technician payout (repair labour paid out, cash basis): Dr Operating Expenses, Cr cash channel. */
export async function postTechnicianPayout(tx: Tx, p: MoneyEvent): Promise<void> {
  if (!(p.amount > 0)) return;
  const cash = cashAccountFor(p.method);
  const posted = await postJournalEntry(tx, {
    orgId: p.orgId,
    userId: p.userId,
    date: p.date,
    description: p.description ?? "Technician payout",
    reference: p.reference,
    lines: [
      { code: "6000", debit: p.amount, memo: "Technician labour" },
      { code: cash, credit: p.amount, memo: "Cash paid to technician" },
    ],
  });
  if (posted) {
    await recordCashAccountMovement(tx, {
      orgId: p.orgId, code: cash, amount: -p.amount, date: p.date,
      description: p.description ?? "Technician payout", reference: p.reference,
    });
  }
}

/** Supplier/inventory payment (cash basis = cost recognised when paid): Dr Cost of Sales, Cr Cash. */
/**
 * The charge paid to move money to a supplier, as a finance cost.
 *
 * Posted separately from the goods so the books answer two different questions
 * correctly: cost of sales stays the cost of what was bought, and the annual
 * cost of moving money abroad is visible as its own line rather than buried in
 * stock. Pricing uses landed cost, which adds this back per item — the two
 * views are deliberately different and both are right.
 */
export async function postSupplierTransferFee(tx: Tx, p: MoneyEvent): Promise<void> {
  if (!(p.amount > 0)) return;
  const cash = cashAccountFor(p.method);
  const posted = await postJournalEntry(tx, {
    orgId: p.orgId,
    userId: p.userId,
    date: p.date,
    description: p.description ?? "Supplier transfer charge",
    reference: p.reference,
    lines: [
      { code: "6100", debit: p.amount, memo: "Bank & transfer charges" },
      { code: cash, credit: p.amount, memo: "Charge deducted on transfer" },
    ],
  });
  if (posted) {
    await recordCashAccountMovement(tx, {
      orgId: p.orgId, code: cash, amount: -p.amount, date: p.date,
      description: p.description ?? "Supplier transfer charge", reference: p.reference,
    });
  }
}

/**
 * Money a supplier paid back on a credit note: the reverse of a supplier
 * payment. In base currency: Dr Cash, Cr Cost of Sales (cash basis), or Cr
 * Accounts Payable once the stock books keep what is owed (ADR-014).
 */
export async function postSupplierRefund(tx: Tx, p: MoneyEvent & { onAccount?: boolean }): Promise<void> {
  if (!(p.amount > 0)) return;
  const cash = cashAccountFor(p.method);
  const posted = await postJournalEntry(tx, {
    orgId: p.orgId,
    userId: p.userId,
    date: p.date,
    description: p.description ?? "Supplier refund",
    reference: p.reference,
    lines: [
      { code: cash, debit: p.amount, memo: "Refund from supplier" },
      p.onAccount ? { code: "2000", credit: p.amount, memo: "Supplier credit refunded" } : { code: "5000", credit: p.amount, memo: "Cost of sales" },
    ],
  });
  if (posted) {
    await recordCashAccountMovement(tx, {
      orgId: p.orgId, code: cash, amount: p.amount, date: p.date,
      description: p.description ?? "Supplier refund", reference: p.reference,
    });
  }
}

export async function postSupplierPayment(tx: Tx, p: MoneyEvent): Promise<void> {
  if (!(p.amount > 0)) return;
  const cash = cashAccountFor(p.method);
  const posted = await postJournalEntry(tx, {
    orgId: p.orgId,
    userId: p.userId,
    date: p.date,
    description: p.description ?? "Supplier payment",
    reference: p.reference,
    lines: [
      { code: "5000", debit: p.amount, memo: "Cost of sales" },
      { code: cash, credit: p.amount, memo: "Cash paid to supplier" },
    ],
  });
  if (posted) {
    await recordCashAccountMovement(tx, {
      orgId: p.orgId, code: cash, amount: -p.amount, date: p.date,
      description: p.description ?? "Supplier payment", reference: p.reference,
    });
  }
}

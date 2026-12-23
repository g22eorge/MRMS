import { postJournalEntry, reversePosting } from "@/lib/accounting/post";
import { booksLockedThrough } from "@/lib/accounting/period-lock";
import { normalizeCurrency, toBaseAmount } from "@/lib/currency";
import { suggestStockValue } from "@/lib/finance/opening-balances";
import type { TxClient } from "@/lib/prisma";
import { BOOKED_BILL_STATUSES } from "@/lib/procurement/bill-status";
import { zonedInstant, zonedParts } from "@/lib/zoned-time";

/**
 * Stock and supplier bills in the books (ADR-014).
 *
 * From the day a business chooses (`Organization.stockBooksFrom`) the ledger
 * keeps what it bought as stock and what it owes as a debt:
 *
 *   bill posted       Dr 1200 Stock, Dr 2100 VAT, Cr 2000 Owed to suppliers
 *   supplier paid     Dr 2000, Cr cash (a rate difference goes to 1200)
 *   credit note       Dr 2000, Cr 1200 (goods sent back) or 5000, Cr 2100
 *   supplier refund   Dr cash, Cr 2000
 *   goods sold        Dr 5000, Cr 1200, by day (lib/accounting/cost-of-sales-books.ts)
 *
 * Before that day the books stay cash basis: a supplier payment is cost of
 * sales when paid (`postSupplierPayment`). One opening entry on the day brings
 * stock and money owed to what they were then.
 *
 * Which way an event posts is `onAccount`: from the start day, and for
 * anything recorded once the opening entry is done, whatever its date (its
 * debt was not in the opening entry, so it has to come through 2000).
 */

export const STOCK = "1200";
export const OWED_TO_SUPPLIERS = "2000";
const VAT = "2100";
const COST_OF_SALES = "5000";
const EQUITY = "3000";

type StockBooks = { from: Date | null; openedAt: Date | null; baseCurrency: string };

export async function loadStockBooks(tx: Pick<TxClient, "organization">, orgId: string): Promise<StockBooks> {
  const org = await tx.organization.findUnique({
    where: { id: orgId },
    select: { stockBooksFrom: true, stockBooksOpenedAt: true, baseCurrency: true },
  });
  return { from: org?.stockBooksFrom ?? null, openedAt: org?.stockBooksOpenedAt ?? null, baseCurrency: normalizeCurrency(org?.baseCurrency, "UGX") };
}

/** Whether an event dated `at` posts through stock and money owed. */
export function onAccount(books: StockBooks, at: Date): boolean {
  if (!books.from) return false;
  return at.getTime() >= books.from.getTime() || books.openedAt !== null;
}

/**
 * The date to post on: the event's own, or the first open day when the books
 * are closed on it, so a bill entered late can still be booked.
 */
export async function openPostingDate(tx: TxClient, orgId: string, at: Date): Promise<Date> {
  const locked = await booksLockedThrough(tx, orgId);
  return locked && at.getTime() <= locked.getTime() ? new Date(locked.getTime() + 1) : at;
}

export type Line = { code: string; debit?: number; credit?: number; memo?: string };

/** A signed amount as a debit or a credit line; nothing for zero. */
function signed(code: string, amount: number, memo: string): Line[] {
  if (Math.abs(amount) < 0.005) return [];
  return [amount > 0 ? { code, debit: amount, memo } : { code, credit: -amount, memo }];
}

/**
 * Post an event's entry, or replace it: when the reference already posted,
 * its live entries are reversed and the new one goes under `:amend:N`.
 */
export async function postOrReplace(
  tx: TxClient,
  input: { orgId: string; userId: string; reference: string; date: Date; description: string; lines: Line[] },
): Promise<void> {
  const { orgId, userId, reference } = input;
  const earlier = await tx.journalEntry.findMany({
    where: { orgId, OR: [{ reference }, { reference: { startsWith: `${reference}:amend:` } }] },
    select: { reference: true, date: true },
    orderBy: { createdAt: "asc" },
  });
  let ref = reference;
  if (earlier.length > 0) {
    const reversalDate = await openPostingDate(tx, orgId, earlier[earlier.length - 1].date);
    await reversePosting(tx, { orgId, userId, reference, date: reversalDate, description: `Reversal: ${input.description}` });
    const amendments = earlier.filter((e) => e.reference && !e.reference.endsWith(":reversal") && e.reference.startsWith(`${reference}:amend:`)).length;
    ref = `${reference}:amend:${amendments + 1}`;
  }
  if (input.lines.length === 0) return;
  await postJournalEntry(tx, { orgId, userId, date: input.date, description: input.description, reference: ref, lines: input.lines });
}

const toBase = (amount: number, row: { currency: string | null; exchangeRateToBase: number | null }, baseCurrency: string) =>
  toBaseAmount({ amount, currency: row.currency, baseCurrency, exchangeRateToBase: row.exchangeRateToBase });

const needsRate = (row: { currency: string | null; exchangeRateToBase: number | null }, baseCurrency: string) =>
  normalizeCurrency(row.currency, baseCurrency) !== baseCurrency && !(Number(row.exchangeRateToBase) > 0);

export const supplierBillReference = (billId: string) => `supplier-bill:${billId}`;
export const supplierCreditReference = (creditId: string) => `supplier-credit:${creditId}`;

/**
 * Book a supplier bill, or book it again after a change: Dr stock before tax,
 * Dr VAT, Cr money owed. A draft, a cancelled bill, a bill the stock books do
 * not cover, or one in another currency with no rate yet posts nothing (and a
 * cancelled one that had posted is reversed). Returns whether it posted.
 */
export async function bookSupplierBill(
  tx: TxClient,
  input: {
    orgId: string;
    userId: string;
    billId: string;
    /** The bill changed or was cancelled: replace what it posted. Otherwise a bill already booked is left alone. */
    replace?: boolean;
  },
): Promise<boolean> {
  const { orgId, userId, billId } = input;
  const bill = await tx.supplierBill.findFirst({
    where: { id: billId, orgId },
    select: {
      id: true, billNumber: true, status: true, issuedAt: true, currency: true, exchangeRateToBase: true,
      subtotal: true, taxAmount: true, totalAmount: true,
    },
  });
  if (!bill) return false;
  const reference = supplierBillReference(bill.id);
  const posted = await tx.journalEntry.findFirst({
    where: { orgId, OR: [{ reference }, { reference: { startsWith: `${reference}:amend:` } }] },
    select: { id: true },
  });
  if (posted && !input.replace) return true;
  const books = await loadStockBooks(tx, orgId);
  const description = `Supplier bill ${bill.billNumber}`;
  // A change to a bill dated before the start that never posted: it is in the
  // opening entry (or the cash-basis months), so posting it whole would count
  // it twice.
  if (input.replace && !posted && books.from && bill.issuedAt.getTime() < books.from.getTime()) return false;

  const booked = (BOOKED_BILL_STATUSES as readonly string[]).includes(bill.status);
  if (!booked || needsRate(bill, books.baseCurrency) || !onAccount(books, bill.issuedAt)) {
    // Cancelled (or no longer covered): take out what it posted, if anything.
    if (posted) await postOrReplace(tx, { orgId, userId, reference, date: new Date(), description, lines: [] });
    return false;
  }

  const stock = toBase(bill.subtotal, bill, books.baseCurrency);
  const tax = toBase(bill.taxAmount, bill, books.baseCurrency);
  const lines: Line[] = [
    ...signed(STOCK, stock, "Stock bought"),
    ...signed(VAT, tax, "VAT on purchases"),
    ...signed(OWED_TO_SUPPLIERS, -(stock + tax), "Owed to supplier"),
  ];
  const date = await openPostingDate(tx, orgId, bill.issuedAt);
  await postOrReplace(tx, { orgId, userId, reference, date, description, lines });
  return true;
}

/**
 * Book a supplier credit note: Dr money owed for the whole credit, Cr stock
 * for goods sent back, Cr cost of sales for any other reduction (a discount
 * on goods already sold or used), Cr VAT for its tax.
 */
export async function bookSupplierCredit(tx: TxClient, input: { orgId: string; userId: string; creditId: string }): Promise<boolean> {
  const { orgId, userId, creditId } = input;
  const credit = await tx.supplierCredit.findFirst({
    where: { id: creditId, orgId },
    select: {
      id: true, creditNumber: true, issuedAt: true, currency: true, exchangeRateToBase: true,
      subtotal: true, taxAmount: true, items: { select: { partId: true, lineTotal: true } },
    },
  });
  if (!credit) return false;
  const books = await loadStockBooks(tx, orgId);
  if (needsRate(credit, books.baseCurrency) || !onAccount(books, credit.issuedAt)) return false;

  const returnedNet = credit.items.filter((i) => i.partId).reduce((sum, i) => sum + i.lineTotal, 0);
  const returned = toBase(Math.min(returnedNet, credit.subtotal), credit, books.baseCurrency);
  const other = toBase(credit.subtotal, credit, books.baseCurrency) - returned;
  const tax = toBase(credit.taxAmount, credit, books.baseCurrency);
  const lines: Line[] = [
    ...signed(OWED_TO_SUPPLIERS, returned + other + tax, "Less owed to supplier"),
    ...signed(STOCK, -returned, "Goods sent back"),
    ...signed(COST_OF_SALES, -other, "Reduction from supplier"),
    ...signed(VAT, -tax, "VAT on purchases"),
  ];
  const date = await openPostingDate(tx, orgId, credit.issuedAt);
  await postOrReplace(tx, { orgId, userId, reference: supplierCreditReference(credit.id), date, description: `Supplier credit ${credit.creditNumber}`, lines });
  return true;
}

/**
 * The lines of a supplier payment on account: Dr money owed at the bill's
 * rate (what the debt was booked at), Cr cash what left the account. When the
 * two differ, the rate moved between bill and payment, and the difference
 * goes to stock, the cost of what was bought.
 */
export function supplierPaymentOnAccountLines(input: { owedBase: number; cashBase: number; cashCode: string }): Line[] {
  return [
    ...signed(OWED_TO_SUPPLIERS, input.owedBase, "Paid to supplier"),
    ...signed(STOCK, input.cashBase - input.owedBase, "Rate difference"),
    ...signed(input.cashCode, -input.cashBase, "Cash paid to supplier"),
  ];
}

/**
 * What money owed to suppliers and stock should stand at when the stock books
 * start: owed on bills dated before the day, less what was paid or credited
 * before it, less spare supplier credit then; and the value of stock on hand.
 */
export async function openingTargets(tx: TxClient, orgId: string, from: Date, baseCurrency: string) {
  const [bills, credits, stockValue] = await Promise.all([
    tx.supplierBill.findMany({
      where: { orgId, status: { in: BOOKED_BILL_STATUSES }, issuedAt: { lt: from } },
      select: {
        currency: true, exchangeRateToBase: true, totalAmount: true,
        payments: { where: { paidAt: { lt: from } }, select: { amount: true } },
        creditUses: { where: { usedAt: { lt: from } }, select: { amount: true } },
      },
    }),
    tx.supplierCredit.findMany({
      where: { orgId, issuedAt: { lt: from } },
      select: { currency: true, exchangeRateToBase: true, totalAmount: true, uses: { where: { usedAt: { lt: from } }, select: { amount: true } } },
    }),
    suggestStockValue(tx, orgId),
  ]);
  // Expenses still owed then, on cash basis until now (lib/finance/expense-books.ts).
  const expenses = await tx.expense.findMany({
    where: { orgId, voidedAt: null, bookedAt: null, createdAt: { lt: from } },
    select: {
      currency: true, exchangeRateToBase: true, amount: true, paidAt: true,
      payments: { select: { amount: true, paidAt: true } },
    },
  });
  let owed = 0;
  for (const e of expenses) {
    const paidOnRecord = e.payments.length === 0 && e.paidAt !== null && e.paidAt.getTime() < from.getTime();
    const settled = paidOnRecord ? e.amount : e.payments.filter((p) => p.paidAt.getTime() < from.getTime()).reduce((s, p) => s + p.amount, 0);
    owed += toBase(Math.max(0, e.amount - settled), e, baseCurrency);
  }
  for (const bill of bills) {
    const settled = bill.payments.reduce((s, p) => s + p.amount, 0) + bill.creditUses.reduce((s, u) => s + u.amount, 0);
    owed += toBase(Math.max(0, bill.totalAmount - settled), bill, baseCurrency);
  }
  for (const credit of credits) {
    const used = credit.uses.reduce((s, u) => s + u.amount, 0);
    owed -= toBase(Math.max(0, credit.totalAmount - used), credit, baseCurrency);
  }
  return { owed, stockValue };
}

export const STOCK_BOOKS_OPENING = "stockbooks:opening";

/**
 * The opening entry, once, on the start day: brings stock (1200) to the value
 * of stock on hand and money owed (2000) to what was owed, against owner's
 * equity, whatever the ledger held on those accounts before (a starting
 * position entered in Finance > Set up, for instance). Marks the business as
 * opened even when there is nothing to post. False when the day has not come.
 */
export async function openStockBooks(tx: TxClient, input: { orgId: string; userId: string; now?: Date }): Promise<boolean> {
  const { orgId, userId } = input;
  const now = input.now ?? new Date();
  await tx.$queryRaw`SELECT id FROM "Organization" WHERE id = ${orgId} FOR UPDATE`;
  const books = await loadStockBooks(tx, orgId);
  if (!books.from || books.openedAt || books.from.getTime() > now.getTime()) return false;

  const from = books.from;
  const { owed, stockValue } = await openingTargets(tx, orgId, from, books.baseCurrency);
  const balances = await tx.journalLine.groupBy({
    by: ["accountId"],
    where: { journalEntry: { orgId, status: { in: ["POSTED", "VOID"] }, date: { lt: from } }, account: { code: { in: [STOCK, OWED_TO_SUPPLIERS] } } },
    _sum: { debit: true, credit: true },
  });
  const accounts = await tx.chartOfAccount.findMany({ where: { orgId, code: { in: [STOCK, OWED_TO_SUPPLIERS] } }, select: { id: true, code: true } });
  const codeOf = new Map(accounts.map((a) => [a.id, a.code]));
  let stockHeld = 0;
  let owedHeld = 0;
  for (const b of balances) {
    const net = (b._sum.debit ?? 0) - (b._sum.credit ?? 0);
    if (codeOf.get(b.accountId) === STOCK) stockHeld += net;
    else owedHeld -= net;
  }

  const stockMove = stockValue - stockHeld;
  const owedMove = owed - owedHeld;
  const lines: Line[] = [
    ...signed(STOCK, stockMove, "Stock on hand"),
    ...signed(OWED_TO_SUPPLIERS, -owedMove, "Owed to suppliers"),
    ...signed(EQUITY, owedMove - stockMove, "Owner's equity"),
  ];
  if (lines.length > 0) {
    const date = await openPostingDate(tx, orgId, from);
    await postJournalEntry(tx, { orgId, userId, date, description: "Stock and money owed to suppliers, at the start", reference: STOCK_BOOKS_OPENING, lines });
  }
  await tx.organization.update({ where: { id: orgId }, data: { stockBooksOpenedAt: now } });
  return true;
}

/**
 * The days a business may start its stock books on: the first of each of the
 * next three months, in its own calendar. Never today or earlier: the opening
 * entry is worked out on the day, from stock and bills as they then stand.
 */
export function stockBooksStartChoices(now: Date, zone: string): { key: string; at: Date }[] {
  const { year, month } = zonedParts(now, zone);
  return [1, 2, 3].map((ahead) => {
    const m = month - 1 + ahead;
    const y = year + Math.floor(m / 12);
    const mm = (m % 12) + 1;
    return { key: `${y}-${String(mm).padStart(2, "0")}-01`, at: zonedInstant(y, mm, 1, 0, 0, 0, 0, zone) };
  });
}

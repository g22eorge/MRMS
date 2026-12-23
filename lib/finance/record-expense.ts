import { Prisma, type ExpenseCategory, type PaymentMethod } from "@prisma/client";

import { BooksClosedError } from "@/lib/accounting/period-lock";
import { branchForNewRecord } from "@/lib/branches/scope";
import { writeSystemAuditEvent } from "@/lib/commercial/audit";
import { bookExpense, postExpensePaidOnRecord, withholdingFor } from "@/lib/finance/expense-books";
import { nextExpenseNumber } from "@/lib/commercial/org-number";
import { findRecentDuplicate } from "@/lib/dedup";
import { prisma, type TxClient } from "@/lib/prisma";

/**
 * Records one expense, the one way care does: numbered, on a branch, and in
 * the books in the same transaction: booked as owed once the stock books have
 * started, and posted as paid when it was paid (lib/finance/expense-books.ts).
 * Shared by Finance > Expenses and the Claude connector. Callers check
 * permissions and validate the input first.
 */
export type RecordExpenseInput = {
  orgId: string;
  baseCurrency: string;
  /** Who records it: the expense's createdBy, and the branch it goes on. */
  actor: { id: string; role: string; branchId?: string | null };
  description: string;
  amount: number;
  currency: string;
  exchangeRateToBase: number | null;
  category: ExpenseCategory;
  method: PaymentMethod | null;
  /** VAT included in the amount, to claim back. */
  taxAmount?: number;
  /** Hold back 6% of the amount before VAT for URA. */
  withhold?: boolean;
  /** Who was paid, when not a supplier on file, and their TIN. */
  payee?: string | null;
  payeeTin?: string | null;
  supplierId: string | null;
  reference: string | null;
  notes: string | null;
  /** Null records it as owed. */
  paidAt: Date | null;
  dueAt: Date | null;
  /** A number the user typed; checked for existence by the caller. */
  manualNumber: string | null;
  /**
   * How far back an identical expense counts as the same one sent twice.
   * Ten seconds catches a double click; the Claude connector passes longer,
   * since a retried tool call can arrive minutes later.
   */
  duplicateWindowMs?: number;
};

/**
 * One expense and its entries, in the caller's transaction: booked as owed
 * once the stock books cover it, and posted as paid when it was paid. In home
 * currency at the expense's rate; with no rate nothing posts until one is set
 * (lib/currency/post-after-rate). Shared with Salaries (lib/payroll/pay.ts).
 */
export async function writeExpense(
  tx: TxClient,
  input: {
    orgId: string;
    branchId: string;
    userId: string;
    expenseNumber: string;
    description: string;
    amount: number;
    currency: string;
    category: ExpenseCategory;
    method: PaymentMethod | null;
    paidAt: Date | null;
    dueAt: Date | null;
    exchangeRateToBase?: number | null;
    taxAmount?: number;
    withholdingAmount?: number;
    payee?: string | null;
    payeeTin?: string | null;
    supplierId?: string | null;
    reference?: string | null;
    notes?: string | null;
    /** The day the cost falls on when it is recorded as owed; now unless given. */
    createdAt?: Date;
  },
): Promise<{ id: string }> {
  const { userId, method, branchId, ...data } = input;
  const created = await tx.expense.create({
    data: {
      ...data,
      branchId,
      method: method ?? undefined,
      // Paid on record: balance starts settled so part-pay math holds.
      ...(input.paidAt ? { paidAmount: input.amount } : {}),
      createdById: userId,
    },
    select: { id: true },
  });
  await bookExpense(tx, { orgId: input.orgId, userId, expenseId: created.id });
  if (input.paidAt) await postExpensePaidOnRecord(tx, { orgId: input.orgId, userId, expenseId: created.id });
  return created;
}

/** A reference that reads like a transaction id or receipt number, not a word. */
function isTransactionReference(reference: string | null): reference is string {
  return Boolean(reference && reference.trim().length >= 6 && /\d/.test(reference));
}

class DuplicateExpense extends Error {}

export type RecordExpenseResult =
  | { ok: true; id: string; expenseNumber: string }
  | { ok: false; error: string; duplicate?: boolean };

export async function recordExpense(input: RecordExpenseInput): Promise<RecordExpenseResult> {
  const { orgId, actor, description, category, currency, exchangeRateToBase, method, paidAt, dueAt, manualNumber } = input;
  const amountRaw = input.amount;
  const taxAmount = Math.round((input.taxAmount ?? 0) * 100) / 100;
  if (!Number.isFinite(taxAmount) || taxAmount < 0 || taxAmount >= amountRaw) {
    return { ok: false, error: "The VAT must be less than the amount." };
  }
  // Paid says how: a paid expense with no method was credited to no till,
  // phone or bank, and paying one later took it from the till.
  if (paidAt && !method) return { ok: false, error: "Say how it was paid." };
  const withholdingAmount = input.withhold ? withholdingFor(amountRaw, taxAmount) : 0;

  // Compact number Exp/TAG/YY/MM/NNN (e.g. Exp/EIS/26/09/042), auto-allocated
  // unless the user typed their own.
  let expense: { id: string } | null = null;
  let expenseNumber = manualNumber ?? "";
  for (let attempt = 0; attempt < 3 && !expense; attempt += 1) {
    if (!manualNumber) expenseNumber = await nextExpenseNumber(orgId, new Date());
    try {
      // The expense and, when it is recorded as already paid, its ledger
      // entry are written together: one cannot exist without the other.
      expense = await prisma.$transaction(async (tx) => {
        // One expense at a time per business, then the duplicate checks, all
        // in this transaction. The check used to run before it, unlocked, so
        // two identical submissions at once (a double click, a retried chat
        // call) both passed and the money was recorded and posted twice
        // (owner, 2026-12-20).
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`expense-record:${orgId}`}))`;
        const dupExpense = await findRecentDuplicate(
          tx.expense,
          { orgId, description, amount: amountRaw, category },
          { windowMs: input.duplicateWindowMs },
        );
        if (dupExpense) throw new DuplicateExpense("That expense was just recorded — not saving it twice.");
        // The same mobile money or bank transaction id is the same spend.
        if (isTransactionReference(input.reference)) {
          const sameRef = await tx.expense.findFirst({
            where: { orgId, reference: { equals: input.reference.trim(), mode: "insensitive" } },
            select: { expenseNumber: true },
          });
          if (sameRef) {
            throw new DuplicateExpense(`Reference ${input.reference.trim()} is already on expense ${sameRef.expenseNumber} — not saving it twice.`);
          }
        }
        const branchId = await branchForNewRecord(tx, orgId, actor);
        const created = await writeExpense(tx, {
          orgId,
          branchId,
          userId: actor.id,
          expenseNumber,
          description,
          amount: amountRaw,
          currency,
          exchangeRateToBase,
          category,
          method,
          taxAmount,
          withholdingAmount,
          payee: input.payee?.trim() || null,
          payeeTin: input.payeeTin?.trim() || null,
          supplierId: input.supplierId,
          reference: input.reference,
          notes: input.notes,
          paidAt,
          dueAt,
        });
        return created;
      });
    } catch (error) {
      if (error instanceof DuplicateExpense) return { ok: false, duplicate: true, error: error.message };
      if (error instanceof BooksClosedError) return { ok: false, error: error.message };
      const collision = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
      if (collision && manualNumber) {
        return { ok: false, error: `Expense number ${manualNumber} already exists — update it and try again.` };
      }
      if (collision && attempt < 2) continue;
      throw error;
    }
  }
  if (!expense) {
    return { ok: false, error: "Could not number the expense. Please try again." };
  }

  await writeSystemAuditEvent({
    orgId,
    entityType: "Expense",
    entityId: expense.id,
    action: "EXPENSE_CREATED",
    summary: `${expenseNumber} — ${description} — ${currency} ${amountRaw.toLocaleString()}${paidAt ? "" : " (recorded as owed)"}`,
    actorUserId: actor.id,
  });

  return { ok: true, id: expense.id, expenseNumber };
}

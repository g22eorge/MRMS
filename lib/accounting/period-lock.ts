import { formatEATDate } from "@/lib/date-eat";
import type { TxClient } from "@/lib/prisma";

/**
 * Closed books (owner, 2026-12-20). Once a business closes its books up to a
 * day, nothing may post, reverse or void a ledger entry dated on or before it:
 * a back-dated receipt, a redated payment, an old expense recorded by chat or
 * a correction would otherwise change months already reported and settled.
 * Corrections to a closed month land in an open one instead (a deletion's
 * reversal is dated today), or the books are reopened first.
 */
export class BooksClosedError extends Error {
  constructor(public readonly lockedThrough: Date) {
    super(`The books are closed up to ${formatEATDate(lockedThrough)}. Use a later date, or reopen the books in Finance > Set up.`);
    this.name = "BooksClosedError";
  }
}

/** The end of the last closed day, or null when nothing is closed. */
export async function booksLockedThrough(tx: Pick<TxClient, "organization">, orgId: string): Promise<Date | null> {
  const org = await tx.organization.findUnique({ where: { id: orgId }, select: { booksLockedThrough: true } });
  return org?.booksLockedThrough ?? null;
}

/** Throws BooksClosedError when `date` falls in the closed period. */
export async function assertBooksOpen(tx: Pick<TxClient, "organization">, orgId: string, date: Date): Promise<void> {
  const locked = await booksLockedThrough(tx, orgId);
  if (locked && date.getTime() <= locked.getTime()) throw new BooksClosedError(locked);
}

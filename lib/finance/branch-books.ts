/**
 * The books pages for someone limited to a branch (ADR-012; owner 2026-12-08,
 * review finding 98).
 *
 * The profit and loss and the VAT return are worked out from branch records,
 * so a branch-limited person sees their branch's. The trial balance and the
 * balance sheet come from the ledger, which is kept for the whole business,
 * so they are closed to them rather than shown whole.
 */
import { branchLimit } from "@/lib/branches/scope";

export const WHOLE_BUSINESS_STATEMENTS = ["trial-balance", "balance-sheet"] as const;

export function wholeBusinessBooksClosed(user: { role: string; branchId?: string | null }): boolean {
  return Boolean(branchLimit(user));
}

export const WHOLE_BUSINESS_BOOKS_CLOSED =
  "The trial balance and balance sheet cover the whole business, so they are open only to people who see every branch.";

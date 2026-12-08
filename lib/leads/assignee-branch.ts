/**
 * A lead given to someone limited to another branch moves to their branch,
 * so they can open it (owner 2026-12-08, review finding 87). Someone who sees
 * every branch (an administrator, or staff with no branch) takes the lead
 * where it is.
 */
import { branchLimit } from "@/lib/branches/scope";
import type { Db, TxClient } from "@/lib/prisma";

type Reader = Pick<Db | TxClient, "user" | "branch">;

/** The branch a lead must be on for this person to work it, or null for any. */
export async function assigneeBranch(db: Reader, orgId: string, assigneeId: string | null | undefined): Promise<string | null> {
  if (!assigneeId) return null;
  const assignee = await db.user.findFirst({ where: { id: assigneeId, orgId }, select: { role: true, branchId: true } });
  const limit = assignee ? branchLimit(assignee) : null;
  if (!limit) return null;
  const own = await db.branch.findFirst({ where: { id: limit, orgId }, select: { id: true } });
  return own?.id ?? null;
}

/** The note written to the lead's history when it changes branch. */
export async function branchMoveNote(db: Reader, orgId: string, branchId: string, assigneeId: string): Promise<string> {
  const [branch, assignee] = await Promise.all([
    db.branch.findFirst({ where: { id: branchId, orgId }, select: { name: true } }),
    db.user.findFirst({ where: { id: assigneeId, orgId }, select: { name: true } }),
  ]);
  return `Moved to ${branch?.name ?? "another branch"} because it was given to ${assignee?.name ?? "someone there"}`;
}

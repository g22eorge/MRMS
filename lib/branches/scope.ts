/**
 * Which branch a record belongs to, and which branch a person is limited to
 * (ADR-012).
 *
 * Every business has one main branch. A record made by someone who has a
 * branch takes that branch; made by anyone else it takes the main one. A
 * record made from another (an invoice from a job, a payment on an invoice)
 * takes its source's branch: pass that as `source`.
 *
 * `branchLimit` is the reading side: null means the person sees every branch.
 */
import type { Db, TxClient } from "@/lib/prisma";

type Reader = Db | TxClient;

/** The stable id of a business's main branch when this module creates it. */
export function mainBranchIdFor(orgId: string): string {
  return `main_${orgId}`;
}

/** The business's main branch, created if the business has none. */
export async function ensureMainBranch(db: Reader, orgId: string): Promise<string> {
  const main = await db.branch.findFirst({
    where: { orgId, isDefault: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  if (main) return main.id;

  const oldest = await db.branch.findFirst({ where: { orgId }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true } });
  if (oldest) {
    await db.branch.update({ where: { id: oldest.id }, data: { isDefault: true } });
    return oldest.id;
  }

  // A fixed id, so requests arriving together make one branch, not several.
  // One INSERT ... ON CONFLICT DO NOTHING: upsert reads then writes, and the
  // requests that lost the race failed on the duplicate id.
  const id = mainBranchIdFor(orgId);
  await db.branch.createMany({
    data: [{ id, orgId, name: "Main branch", isDefault: true }],
    skipDuplicates: true,
  });
  return id;
}

export type BranchActor = { branchId?: string | null } | null | undefined;

/**
 * The branch a new record goes on: its source's, else its maker's, else the
 * main branch. Never returns a branch of another business: a value that is
 * not one of this business's branches is ignored.
 */
export async function branchForNewRecord(
  db: Reader,
  orgId: string,
  actor: BranchActor,
  source?: string | null,
): Promise<string> {
  for (const candidate of [source, actor?.branchId]) {
    if (!candidate) continue;
    const own = await db.branch.findFirst({ where: { id: candidate, orgId }, select: { id: true } });
    if (own) return own.id;
  }
  return ensureMainBranch(db, orgId);
}

/**
 * The branch a signed-in person is limited to, or null when they see every
 * branch: administrators, and staff with no branch set.
 */
export function branchLimit(user: { role: string; branchId?: string | null }): string | null {
  if (user.role === "ADMIN") return null;
  return user.branchId ?? null;
}

/**
 * The branch condition for a list, total or record lookup (ADR-012). Spread it
 * into the `where` of any model that has a `branchId` column, beside `orgId`:
 *
 *   where: { orgId, ...branchWhere(user), status: "OPEN" }
 *
 * Someone limited to a branch gets `{ branchId }`. Everyone else gets `{}`,
 * unless `picked` is given: the branch an administrator (or anyone who sees
 * every branch) chose to look at. A picked branch never widens a limit, and a
 * branch of another business matches nothing because `orgId` is still there.
 */
export function branchWhere(
  user: { role: string; branchId?: string | null },
  picked?: string | null,
): { branchId?: string } {
  const limit = branchLimit(user) ?? (picked?.trim() || null);
  return limit ? { branchId: limit } : {};
}

/**
 * May this person open or change a record on this branch? A record with no
 * branch (none should exist after the backfill) is treated as the main
 * branch's and stays visible only to people who see every branch.
 */
export function canSeeBranch(user: { role: string; branchId?: string | null }, recordBranchId: string | null | undefined): boolean {
  const limit = branchLimit(user);
  return limit === null || recordBranchId === limit;
}

/**
 * The branch a form may put a record on. Someone limited to a branch gets
 * their own whatever the form sent; anyone else gets what they chose (the
 * caller still checks it belongs to the business).
 */
export function branchChoiceFor(user: { role: string; branchId?: string | null }, chosen: string | null | undefined): string | null {
  return branchLimit(user) ?? (chosen?.trim() || null);
}

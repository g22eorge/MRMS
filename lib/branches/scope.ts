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

  // A fixed id, so two requests arriving together make one branch, not two.
  const id = mainBranchIdFor(orgId);
  await db.branch.upsert({
    where: { id },
    update: {},
    create: { id, orgId, name: "Main branch", isDefault: true },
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

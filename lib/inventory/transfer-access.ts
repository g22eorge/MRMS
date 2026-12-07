/**
 * Which stock transfers a branch-limited person may see (ADR-012).
 *
 * A transfer belongs to the branch that sends it. The branch it goes to must
 * also see it, or nobody there could receive it. So a limited person sees a
 * transfer whose own branch is theirs, or whose destination is one of their
 * branch's locations. Approving, dispatching, cancelling and returning stay
 * with the sending branch (`branchWhere`); receiving is for either end.
 *
 * `picked` is the branch someone who sees every branch chose to look at on the
 * transfers list (?branch=<id>, checked by resolveBranchView): the same two
 * ends for that branch. It is a view filter only and never widens a limit: a
 * limited person always gets their own branch.
 */
import { branchLimit } from "@/lib/branches/scope";
import type { Db, TxClient } from "@/lib/prisma";

type Viewer = { role: string; branchId?: string | null };

export async function transferVisibleWhere(
  db: Db | TxClient,
  orgId: string,
  user: Viewer,
  picked?: string | null,
): Promise<{ OR?: Array<{ branchId: string } | { toLocationId: { in: string[] } }> }> {
  const limit = branchLimit(user) ?? (picked?.trim() || null);
  if (!limit) return {};
  const locations = await db.stockLocation.findMany({ where: { orgId, branchId: limit }, select: { id: true } });
  return { OR: [{ branchId: limit }, { toLocationId: { in: locations.map((l) => l.id) } }] };
}

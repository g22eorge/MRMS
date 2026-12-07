import type { Prisma } from "@prisma/client";

import { branchWhere } from "@/lib/branches/scope";

/**
 * Which leads a person may see or change, beside `orgId` (ADR-012).
 *
 * Two limits, both applied: their branch, when they have one and are not an
 * administrator, and, when `ownOnly`, the leads they made or were given. The
 * own-only rule is an OR, so a caller adding a search must put it under AND,
 * not a second top-level OR.
 */
export function leadScopeWhere(
  user: { id: string; role: string; branchId?: string | null },
  ownOnly: boolean,
): Prisma.LeadWhereInput {
  return {
    ...branchWhere(user),
    ...(ownOnly ? { OR: [{ assignedToId: user.id }, { createdById: user.id }] } : {}),
  };
}

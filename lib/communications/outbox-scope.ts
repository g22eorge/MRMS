/**
 * Which outbox messages a person may see or act on, beside `orgId`
 * (owner 2026-12-08, review finding 90; ADR-012).
 *
 * A message has no branch of its own: it belongs to the branch of the job,
 * invoice or repair request it was sent for. Someone limited to a branch sees
 * those on their branch; a message tied to none of them (statements, campaign
 * and staff messages) shows only to people who see every branch.
 */
import type { Prisma } from "@prisma/client";

import { branchLimit } from "@/lib/branches/scope";

export function outboxBranchWhere(user: { role: string; branchId?: string | null }): Prisma.OutboundMessageWhereInput {
  const limit = branchLimit(user);
  if (!limit) return {};
  return {
    OR: [
      { job: { branchId: limit } },
      { invoice: { branchId: limit } },
      { repairRequest: { branchId: limit } },
    ],
  };
}

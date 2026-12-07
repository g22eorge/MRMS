import { branchWhere } from "@/lib/branches/scope";
import type { Db } from "@/lib/prisma";

type BranchUser = { role: string; branchId?: string | null };

/**
 * Can this person reach this job at all: it is in their business and, for
 * someone limited to a branch, on their branch (ADR-012)? For server actions
 * and routes that hand a job id to a shared helper without loading the job
 * themselves. A job they may not reach is treated as one that does not exist.
 */
export async function jobIsVisibleTo(
  db: Pick<Db, "job">,
  user: BranchUser,
  orgId: string,
  jobId: string,
): Promise<boolean> {
  if (!jobId) return false;
  const job = await db.job.findFirst({
    where: { id: jobId, orgId, ...branchWhere(user) },
    select: { id: true },
  });
  return Boolean(job);
}

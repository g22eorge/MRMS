import { prisma, type TxClient } from "@/lib/prisma";

/**
 * The requests, with the link to a job taken off where that job has since been
 * deleted: deleting a job leaves its request "Converted", pointing at nothing.
 */
export async function withLiveJobs<T extends { linkedJobId: string | null }>(orgId: string, requests: T[], db: Pick<TxClient, "job"> = prisma): Promise<T[]> {
  const ids = requests.flatMap((request) => request.linkedJobId ?? []);
  if (ids.length === 0) return requests;
  const jobs = await db.job.findMany({ where: { orgId, id: { in: ids } }, select: { id: true } });
  const live = new Set(jobs.map((job) => job.id));
  return requests.map((request) => (request.linkedJobId && !live.has(request.linkedJobId) ? { ...request, linkedJobId: null } : request));
}

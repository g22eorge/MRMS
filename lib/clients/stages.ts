/** Reading when each client came in. What the dates mean is lib/clients/stage-rules.ts. */
import { OPEN_JOB_STATUSES } from "@/lib/ai/business-metrics";
import { clientStage, firstCameThisWeek, wentQuietThisWeek, type ClientStage, type ClientVisits } from "@/lib/clients/stage-rules";
import { prisma } from "@/lib/prisma";

export type StagedClient = ClientVisits & { clientId: string; stage: ClientStage };

/** Every client of the business who has ever had a job, a sale or an invoice. */
export async function stagedClients(orgId: string, now = new Date()): Promise<StagedClient[]> {
  const [jobs, open, sales, invoices] = await Promise.all([
    prisma.job.groupBy({ by: ["clientId"], where: { orgId }, _min: { receivedAt: true }, _max: { receivedAt: true }, _count: { _all: true } }),
    prisma.job.groupBy({ by: ["clientId"], where: { orgId, status: { in: [...OPEN_JOB_STATUSES] } } }),
    prisma.sale.groupBy({
      by: ["clientId"], where: { orgId, clientId: { not: null }, status: { notIn: ["VOID", "RETURNED"] } },
      _min: { createdAt: true }, _max: { createdAt: true }, _count: { _all: true },
    }),
    // A job's own invoice is the same visit as the job.
    prisma.invoice.groupBy({
      by: ["clientId"], where: { orgId, clientId: { not: null }, jobId: null, status: { in: ["ISSUED", "PAID"] } },
      _min: { issuedAt: true }, _max: { issuedAt: true }, _count: { _all: true },
    }),
  ]);

  const seen = new Map<string, ClientVisits>();
  const add = (clientId: string | null, first: Date | null, last: Date | null, visits: number) => {
    if (!clientId || !first || !last) return;
    const v = seen.get(clientId);
    seen.set(clientId, {
      first: v && v.first < first ? v.first : first,
      last: v && v.last > last ? v.last : last,
      visits: (v?.visits ?? 0) + visits,
      hasOpenJob: v?.hasOpenJob ?? false,
    });
  };
  for (const g of jobs) add(g.clientId, g._min.receivedAt, g._max.receivedAt, g._count._all);
  for (const g of sales) add(g.clientId, g._min.createdAt, g._max.createdAt, g._count._all);
  for (const g of invoices) add(g.clientId, g._min.issuedAt, g._max.issuedAt, g._count._all);
  for (const g of open) {
    const v = g.clientId ? seen.get(g.clientId) : undefined;
    if (v) v.hasOpenJob = true;
  }
  return [...seen].map(([clientId, v]) => ({ clientId, ...v, stage: clientStage(v, now) }));
}

export type ClientWeek = { newThisWeek: number; quietThisWeek: number };

export function clientWeek(clients: ClientVisits[], now: Date): ClientWeek {
  return {
    newThisWeek: clients.filter((c) => firstCameThisWeek(c, now)).length,
    quietThisWeek: clients.filter((c) => wentQuietThisWeek(c, now)).length,
  };
}

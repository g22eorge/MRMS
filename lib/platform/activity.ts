import { startOfMonthIn } from "@/lib/date-ranges";
import { prisma } from "@/lib/prisma";
import { DEFAULT_ZONE } from "@/lib/zoned-time";

/**
 * What each business made this month: jobs taken in, quotations, invoices and
 * sales together, so a business that does no repairs does not read as idle.
 * One month for all of them, on the platform's own clock.
 */
export async function activityThisMonth(now = new Date()): Promise<Map<string, number>> {
  const since = { gte: startOfMonthIn(now, DEFAULT_ZONE) };
  const counted = await Promise.all([
    prisma.job.groupBy({ by: ["orgId"], where: { receivedAt: since }, _count: { _all: true } }),
    prisma.quotation.groupBy({ by: ["orgId"], where: { createdAt: since }, _count: { _all: true } }),
    prisma.invoice.groupBy({ by: ["orgId"], where: { createdAt: since }, _count: { _all: true } }),
    prisma.sale.groupBy({ by: ["orgId"], where: { createdAt: since }, _count: { _all: true } }),
  ]);
  const total = new Map<string, number>();
  for (const { orgId, _count } of counted.flat()) total.set(orgId, (total.get(orgId) ?? 0) + _count._all);
  return total;
}

import { prisma } from "@/lib/prisma";

/**
 * Whether the business has recorded anything Ask Duukar can read yet. A new
 * business has no figures, and a page of zeros saying "nothing needs chasing"
 * told it nothing, so it is shown what to record first instead.
 */
export async function hasAnyRecords(orgId: string): Promise<boolean> {
  const where = { orgId };
  const select = { id: true } as const;
  const found = await Promise.all([
    prisma.job.findFirst({ where, select }),
    prisma.sale.findFirst({ where, select }),
    prisma.invoice.findFirst({ where, select }),
    prisma.expense.findFirst({ where, select }),
    prisma.part.findFirst({ where, select }),
  ]);
  return found.some(Boolean);
}

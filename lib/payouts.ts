import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

export type JobPayoutSnapshot = {
  id: string;
  externalTechFee: number | null;
  externalPaid: boolean;
  externalPaidAt: Date | null;
  externalPaymentRef: string | null;
};

export type TechnicianPayoutTotal = {
  jobId: string;
  paidAmount: number;
};

export async function getJobPayoutsByIds(jobIds: string[], orgId?: string) {
  if (jobIds.length === 0) {
    return new Map<string, JobPayoutSnapshot>();
  }

  const ids = [...new Set(jobIds)];
  const rows = await prisma.$queryRaw<Array<{
    id: string;
    externalTechFee: number | null;
    externalPaid: boolean | number | null;
    externalPaidAt: Date | string | null;
    externalPaymentRef: string | null;
  }>>(
    // Every identifier quoted. Postgres folds an unquoted one to lower case, so
    // `externalTechFee` became `externaltechfee` and the query died with 42703
    // against a table whose columns were created quoted and mixed-case. It read
    // as valid SQL and had been since the datasource changed.
    Prisma.sql`
      SELECT
        "id",
        "externalTechFee",
        "externalPaid",
        "externalPaidAt",
        "externalPaymentRef"
      FROM "Job"
      WHERE "id" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}`))})
      ${orgId ? Prisma.sql`AND "orgId" = ${orgId}` : Prisma.sql``}
    `,
  );

  const map = new Map<string, JobPayoutSnapshot>();
  for (const row of rows) {
    map.set(row.id, {
      id: row.id,
      externalTechFee: row.externalTechFee,
      externalPaid: Boolean(row.externalPaid),
      externalPaidAt: row.externalPaidAt ? new Date(row.externalPaidAt) : null,
      externalPaymentRef: row.externalPaymentRef,
    });
  }

  return map;
}

export async function getTechnicianPayoutTotalsByJobIds(jobIds: string[], orgId?: string) {
  if (jobIds.length === 0) {
    return new Map<string, TechnicianPayoutTotal>();
  }

  const ids = [...new Set(jobIds)];
  const rows = await prisma.technicianPayout
    .groupBy({
      by: ["jobId"],
      where: { jobId: { in: ids }, ...(orgId ? { orgId } : {}) },
      _sum: { amount: true },
    })
    .catch(() => []);

  const map = new Map<string, TechnicianPayoutTotal>();
  for (const row of rows) {
    map.set(row.jobId, {
      jobId: row.jobId,
      paidAmount: row._sum.amount ?? 0,
    });
  }

  return map;
}

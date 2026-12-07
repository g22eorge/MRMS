import { InvoiceType, type Prisma } from "@prisma/client";

import type { DateRange } from "@/lib/date-ranges";
import { COMPLETED_JOB_STATUSES } from "@/lib/job-status";
import { prisma, type Db } from "@/lib/prisma";

/**
 * The target measures that are counts of records (owner decision 2026-12-07),
 * each worked out from the records for a period, for each person and in all:
 *
 * - JOBS_COMPLETED: repairs finished (Completed or Delivered) in the period,
 *   by their finish date, for the person the job is assigned to.
 * - QUOTATIONS_SENT: quotations sent in the period, for their salesperson
 *   (their creator on quotations made before there was one).
 * - POS_SALES: till sales paid in the period, for whoever rang them up. A sale
 *   returned in full or voided is not a sale.
 * - SALES_COUNT: those till sales, plus invoices issued in the period that are
 *   not for a repair, for their salesperson. Drafts and voided invoices are
 *   not counted.
 *
 * A record with no person to credit is in the total and in no one's figure.
 */

export const COUNT_METRICS = ["JOBS_COMPLETED", "QUOTATIONS_SENT", "POS_SALES", "SALES_COUNT"] as const;
export type CountMetric = (typeof COUNT_METRICS)[number];

export function isCountMetric(metric: string): metric is CountMetric {
  return (COUNT_METRICS as readonly string[]).includes(metric);
}

export type CountByPerson = { people: Map<string, number>; total: number };

function tally(ids: (string | null | undefined)[]): CountByPerson {
  const people = new Map<string, number>();
  for (const id of ids) if (id) people.set(id, (people.get(id) ?? 0) + 1);
  return { people, total: ids.length };
}

/** Till sales that count as sales. */
const SALE_MADE = { status: { in: ["PAID", "PARTIALLY_RETURNED"] } } satisfies Prisma.SaleWhereInput;
/** Invoices that are a sale: issued, not voided, not for a repair. */
const INVOICE_SALE = {
  status: { in: ["ISSUED", "PAID"] },
  jobId: null,
  invoiceType: { not: InvoiceType.REPAIR },
} satisfies Prisma.InvoiceWhereInput;

/** `branchId` limits the count to one branch (ADR-012); leave it out for the whole business. */
export async function loadCountByPerson(params: {
  orgId: string;
  metric: CountMetric;
  range: DateRange;
  branchId?: string | null;
  db?: Db;
}): Promise<CountByPerson> {
  const { orgId, metric, range } = params;
  const db = params.db ?? prisma;
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const within = { gte: range.start, lte: range.end };

  switch (metric) {
    case "JOBS_COMPLETED": {
      const jobs = await db.job.findMany({
        where: { orgId, ...branch, status: { in: [...COMPLETED_JOB_STATUSES] }, completedAt: within },
        select: { assignedToId: true },
      });
      return tally(jobs.map((j) => j.assignedToId));
    }
    case "QUOTATIONS_SENT": {
      const quotes = await db.quotation.findMany({
        where: { orgId, ...branch, sentAt: within },
        select: { salesPersonId: true, createdById: true },
      });
      return tally(quotes.map((q) => q.salesPersonId ?? q.createdById));
    }
    case "POS_SALES":
    case "SALES_COUNT": {
      const [sales, invoices] = await Promise.all([
        db.sale.findMany({ where: { orgId, ...branch, ...SALE_MADE, paidAt: within }, select: { createdById: true } }),
        metric === "SALES_COUNT"
          ? db.invoice.findMany({ where: { orgId, ...branch, ...INVOICE_SALE, issuedAt: within }, select: { salesPersonId: true, createdById: true } })
          : Promise.resolve([]),
      ]);
      return tally([...sales.map((s) => s.createdById), ...invoices.map((i) => i.salesPersonId ?? i.createdById)]);
    }
  }
}

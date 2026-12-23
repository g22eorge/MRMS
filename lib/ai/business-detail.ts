import { OPEN_JOB_STATUSES, type BusinessDataPack } from "@/lib/ai/business-metrics";
import { redactPii } from "@/lib/ai-governance";
import { daysBetween, monthRangeFromDate, previousMonthRange } from "@/lib/date-ranges";
import { loadExpensePaymentEvents } from "@/lib/finance/period-figures";
import { listOverdueInvoices } from "@/lib/finance/reconciliation";
import { isJobOverdue } from "@/lib/jobs/overdue";
import { enumLabel } from "@/lib/labels";
import { prisma } from "@/lib/prisma";
import { shownDeviceName } from "@/lib/jobs/device-name";

const LISTED = 12;

/**
 * The records behind the totals, so an answer can say which job and which
 * invoice rather than only how many. Job and invoice numbers, devices and
 * amounts: never a client's, supplier's or staff member's name, a phone
 * number, or what anyone wrote in a note. Read only when a question is asked.
 */
export async function loadBusinessDetail(params: {
  orgId: string; baseCurrency: string; now: Date; branchId?: string | null; modules: Set<string>;
  /** Whether the person asking may see salaries; otherwise they count as other costs. */
  salaries: boolean;
}) {
  const { orgId, baseCurrency, now, branchId, modules } = params;
  const branch = branchId ? { branchId } : {};
  const month = monthRangeFromDate(now);
  const last = previousMonthRange(now);
  const lastToDate = { start: last.start, end: new Date(Math.min(last.start.getTime() + (now.getTime() - month.start.getTime()), last.end.getTime())) };

  const [jobs, invoices, spent, spentBefore] = await Promise.all([
    modules.has("JOBS")
      ? prisma.job.findMany({
          where: { orgId, ...branch, status: { in: [...OPEN_JOB_STATUSES] } },
          select: {
            jobNumber: true, brand: true, model: true, status: true, receivedAt: true, updatedAt: true,
            timelineMinMinutes: true, timelineMaxMinutes: true, assignedToId: true,
            // A one-time outside technician is kept apart from assignedTo. Only that there is one.
            oneTimeExternalAssignment: { select: { id: true } },
          },
          orderBy: { receivedAt: "asc" },
        })
      : [],
    modules.has("INVOICING") ? listOverdueInvoices({ orgId, baseCurrency, now, branchId }) : [],
    loadExpensePaymentEvents(orgId, baseCurrency, month, branchId),
    loadExpensePaymentEvents(orgId, baseCurrency, lastToDate, branchId),
  ]);

  const heldUp = jobs.flatMap((job) => {
    const quietDays = daysBetween(job.updatedAt, now);
    const why = [
      isJobOverdue(job, now) ? "overdue" : null,
      job.status === "WAITING_FOR_PARTS" ? "waiting for parts" : null,
      job.status === "AWAITING_APPROVAL" ? "waiting for the client's answer" : null,
      quietDays >= 3 ? `no update for ${quietDays} days` : null,
    ].filter((reason): reason is string => reason !== null);
    if (why.length === 0) return [];
    return [{
      job: job.jobNumber,
      device: redactPii(shownDeviceName(job.brand, job.model) || "Device").slice(0, 60),
      stage: enumLabel(job.status),
      daysSinceReceived: daysBetween(job.receivedAt, now),
      hasTechnician: job.assignedToId !== null || job.oneTimeExternalAssignment !== null,
      why,
    }];
  }).sort((a, b) => Number(b.why.includes("overdue")) - Number(a.why.includes("overdue")) || b.daysSinceReceived - a.daysSinceReceived);

  const byCategory = new Map<string, { thisMonth: number; sameDaysLastMonth: number }>();
  const add = (events: typeof spent, field: "thisMonth" | "sameDaysLastMonth") => {
    for (const event of events) {
      const name = enumLabel(event.category === "SALARIES" && !params.salaries ? "OTHER" : event.category);
      const row = byCategory.get(name) ?? { thisMonth: 0, sameDaysLastMonth: 0 };
      row[field] += event.amount;
      byCategory.set(name, row);
    }
  };
  add(spent, "thisMonth");
  add(spentBefore, "sameDaysLastMonth");

  return {
    heldUpJobsTotal: heldUp.length,
    heldUpJobs: heldUp.slice(0, LISTED),
    overdueInvoices: invoices.slice(0, LISTED),
    spendingByCategory: [...byCategory].map(([category, amounts]) => ({ category, ...amounts }))
      .sort((a, b) => b.thisMonth - a.thisMonth).slice(0, 8),
  };
}

export type BusinessDetail = Awaited<ReturnType<typeof loadBusinessDetail>>;

/** Figures and the records behind them: what a question is answered from. */
export type AnswerFacts = BusinessDataPack & { details: BusinessDetail };

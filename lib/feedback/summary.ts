/**
 * How clients have rated the service lately, and how long complaints take:
 * the figures on the Complaints page. Counted in the database, scoped to one
 * business, and to one branch when `branchId` is given (ADR-012): complaints
 * by their own branch, ratings by the branch of the job rated.
 */
import { prisma } from "@/lib/prisma";

export type ServiceFeedbackSummary = {
  days: number;
  ratings: number;
  average: number | null;
  low: number;
  resolved: number;
  averageDaysToResolve: number | null;
  reopened: number;
};

export function averageDays(spans: Array<{ createdAt: Date; resolvedAt: Date | null }>): number | null {
  const done = spans.filter((s): s is { createdAt: Date; resolvedAt: Date } => s.resolvedAt !== null);
  if (done.length === 0) return null;
  const total = done.reduce((sum, s) => sum + Math.max(0, s.resolvedAt.getTime() - s.createdAt.getTime()), 0);
  return Math.round((total / done.length / 86_400_000) * 10) / 10;
}

export async function serviceFeedbackSummary(orgId: string, days = 90, branchId?: string | null): Promise<ServiceFeedbackSummary> {
  const since = new Date(Date.now() - days * 86_400_000);
  const feedbackBranch = branchId ? { job: { branchId } } : {};
  const complaintBranch = branchId ? { branchId } : {};
  const [ratings, low, resolved, reopened] = await Promise.all([
    prisma.jobFeedback.aggregate({ where: { orgId, ...feedbackBranch, createdAt: { gte: since } }, _avg: { rating: true }, _count: { _all: true } }),
    prisma.jobFeedback.count({ where: { orgId, ...feedbackBranch, createdAt: { gte: since }, rating: { lte: 2 } } }),
    prisma.complaint.findMany({ where: { orgId, ...complaintBranch, resolvedAt: { gte: since } }, select: { createdAt: true, resolvedAt: true }, take: 2000 }),
    prisma.complaint.count({ where: { orgId, ...complaintBranch, ratedAt: { gte: since }, satisfactionRating: { lte: 2 } } }),
  ]);
  const average = ratings._avg.rating;
  return {
    days,
    ratings: ratings._count._all,
    average: average === null ? null : Math.round(Number(average) * 10) / 10,
    low,
    resolved: resolved.length,
    averageDaysToResolve: averageDays(resolved),
    reopened,
  };
}

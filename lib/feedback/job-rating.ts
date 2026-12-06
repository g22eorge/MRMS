/**
 * Saving a client's rating of a finished job. One rating per job: a second
 * visit to the link is told the first one stands. A 1 or 2 opens a complaint
 * linked to the job in the same step, so a rating can never be saved with its
 * complaint missing.
 */
import { Prisma } from "@prisma/client";

import { generateComplaintNumber } from "@/lib/complaints";
import { complaintOpened } from "@/lib/complaint-loop";
import { lowRatingDescription, ratingOpensComplaint } from "@/lib/feedback/rules";
import { feedbackKey } from "@/lib/feedback/token";
import { prisma } from "@/lib/prisma";
import { branchForNewRecord } from "@/lib/branches/scope";

export type JobRatingResult =
  | { ok: true; rating: number; complaintNumber: string | null }
  | { ok: false; reason: "already-rated" | "job-not-found" };

export function jobRatingUrl(appUrl: string | undefined, job: { id: string; jobNumber: string }): string {
  const base = (appUrl ?? "").replace(/\/$/, "");
  if (!base) return "";
  const ref = encodeURIComponent(job.jobNumber).replace(/%2F/gi, "/");
  return `${base}/feedback/rate?job=${ref}&k=${feedbackKey("job-rating", job.id)}`;
}

export async function submitJobRating(input: { jobId: string; rating: number; comment: string | null }): Promise<JobRatingResult> {
  const job = await prisma.job.findUnique({
    where: { id: input.jobId },
    select: { id: true, orgId: true, branchId: true, clientId: true, client: { select: { fullName: true, phone: true, email: true } } },
  });
  if (!job?.orgId) return { ok: false, reason: "job-not-found" };
  const orgId = job.orgId;
  // Checked before a complaint number is drawn, so a second visit to the link
  // does not use one up. The unique index below settles a true race.
  const existing = await prisma.jobFeedback.findUnique({ where: { jobId: job.id }, select: { id: true } });
  if (existing) return { ok: false, reason: "already-rated" };
  const comment = input.comment?.trim() || null;
  const opens = ratingOpensComplaint(input.rating);
  const complaintNumber = opens ? await generateComplaintNumber(orgId) : null;

  let complaintId: string | null = null;
  try {
    await prisma.$transaction(async (tx) => {
      if (complaintNumber) {
        const branchId = await branchForNewRecord(tx, orgId, null, job.branchId);
        const complaint = await tx.complaint.create({
          data: {
            orgId,
            branchId,
            complaintNumber,
            category: "SERVICE_QUALITY",
            channel: "WEB",
            jobId: job.id,
            clientId: job.clientId,
            clientName: job.client?.fullName ?? "Client",
            clientPhone: job.client?.phone ?? "",
            clientEmail: job.client?.email ?? null,
            description: lowRatingDescription(input.rating, comment),
          },
          select: { id: true },
        });
        complaintId = complaint.id;
      }
      await tx.jobFeedback.create({
        data: { orgId, jobId: job.id, rating: input.rating, comment, complaintId },
      });
    });
  } catch (error) {
    const target = error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" ? JSON.stringify(error.meta?.target ?? "") : "";
    if (target.includes("jobId")) return { ok: false, reason: "already-rated" };
    throw error;
  }

  if (complaintId) await complaintOpened(orgId, complaintId);
  return { ok: true, rating: input.rating, complaintNumber };
}

import { prisma } from "@/lib/prisma";

export async function writeJobStatusHistory({
  orgId,
  jobId,
  fromStatus,
  toStatus,
  changedById,
  reason,
  metadata,
}: {
  orgId: string;
  jobId: string;
  fromStatus?: string | null;
  toStatus: string;
  changedById?: string | null;
  reason?: string | null;
  metadata?: unknown;
}) {
  try {
    await prisma.jobStatusHistory.create({
      data: {
        orgId,
        jobId,
        fromStatus: fromStatus ?? null,
        toStatus,
        changedById: changedById ?? null,
        reason: reason ?? null,
        metadataJson: metadata === undefined ? null : JSON.stringify(metadata),
      },
    });
  } catch {
    // Workflow history is additive during commercial rollout; never block job updates.
  }
}

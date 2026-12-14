import { cancelPendingRequestMessages } from "@/lib/notifications/whatsapp-outbox";
import { prisma } from "@/lib/prisma";
import { withLiveJobs } from "@/lib/repair-requests/linked-jobs";
import { deleteRequestFiles } from "@/lib/repair-requests/photos";

/**
 * Deletes a request, unless the job it became still exists. One whose job was
 * deleted takes its waiting messages with it, as deleting the job does.
 */
export async function deleteRepairRequest(orgId: string, id: string): Promise<"DELETED" | "NOT_FOUND" | "HAS_JOB"> {
  const done = await prisma.$transaction(async (tx) => {
    // The same lock the converter takes, so a job made meanwhile is seen.
    await tx.$queryRaw`SELECT 1 FROM "RepairRequest" WHERE "id" = ${id} AND "orgId" = ${orgId} FOR UPDATE`;
    const found = await tx.repairRequest.findFirst({
      where: { id, orgId },
      select: { requestStatus: true, linkedJobId: true, phone: true, photos: { select: { storageKey: true, url: true } } },
    });
    if (!found) return "NOT_FOUND" as const;
    const [request] = await withLiveJobs(orgId, [found], tx);
    if (request.linkedJobId) return "HAS_JOB" as const;

    if (request.requestStatus === "CONVERTED_TO_JOB") {
      // Several devices sent together share one confirmation: it still goes out for the others.
      const others = await tx.repairRequest.findMany({ where: { orgId, phone: request.phone, id: { not: id } }, select: { requestNumber: true } });
      await cancelPendingRequestMessages(tx, orgId, id, others.map((other) => other.requestNumber), "Request deleted");
    }
    await tx.repairRequest.delete({ where: { id, orgId } });
    return request.photos.map((photo) => photo.storageKey || photo.url);
  });
  if (typeof done === "string") return done;
  await deleteRequestFiles(done);
  return "DELETED";
}

import type { UploadedImage } from "@/lib/blob-storage";
import { prisma, type TxClient } from "@/lib/prisma";
import { MAX_REQUEST_PHOTOS, REQUEST_PHOTO_DAYS } from "@/lib/repair-requests/photo-rules";
import { unusedFiles } from "@/lib/workspace/stored-files";

type TakenPhoto = { url: string; storageKey: string | null; mimeType: string | null; uploadedAt: Date };

/** What a list of requests carries of their photos: enough to show them. */
export const REQUEST_PHOTOS = { photos: { select: { id: true }, orderBy: { uploadedAt: "asc" } } } as const;

/** Whether a request still takes photos: not yet a job, and not full. */
export async function takesPhotos(requestId: string): Promise<boolean> {
  const request = await prisma.repairRequest.findUnique({
    where: { id: requestId },
    select: { requestStatus: true, _count: { select: { photos: true } } },
  });
  return request !== null && request.requestStatus !== "CONVERTED_TO_JOB" && request._count.photos < MAX_REQUEST_PHOTOS;
}

/** Keeps an uploaded photo on its request. False when the request filled up or became a job meanwhile. */
export async function addRequestPhoto(requestId: string, image: UploadedImage): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // The same lock the converter takes, so a photo is never added behind it.
    await tx.$queryRaw`SELECT 1 FROM "RepairRequest" WHERE "id" = ${requestId} FOR UPDATE`;
    const request = await tx.repairRequest.findUnique({
      where: { id: requestId },
      select: { orgId: true, requestStatus: true, _count: { select: { photos: true } } },
    });
    if (!request || request.requestStatus === "CONVERTED_TO_JOB" || request._count.photos >= MAX_REQUEST_PHOTOS) return false;
    await tx.repairRequestPhoto.create({
      data: { requestId, orgId: request.orgId, url: image.url, storageKey: image.key, mimeType: image.mimeType },
    });
    return true;
  });
}

/**
 * Hands a request's photos to the job it became; returns how many. Taking the
 * rows and reading them is one step, so the daily clean-up cannot delete the
 * file of a photo the job has just been given.
 */
export async function movePhotosToJob(tx: TxClient, orgId: string, requestId: string, jobId: string): Promise<number> {
  const photos = await tx.$queryRaw<TakenPhoto[]>`
    DELETE FROM "RepairRequestPhoto" WHERE "requestId" = ${requestId} AND "orgId" = ${orgId}
    RETURNING "url", "storageKey", "mimeType", "uploadedAt"
  `;
  if (photos.length === 0) return 0;
  await tx.photo.createMany({
    data: photos.map((photo) => ({ ...photo, jobId, orgId, label: "before", visibility: "CLIENT" as const })),
  });
  return photos.length;
}

/** Where a request's photos are stored, to delete once the request is gone. */
export async function requestPhotoFiles(orgId: string, requestId: string): Promise<string[]> {
  const photos = await prisma.repairRequestPhoto.findMany({ where: { orgId, requestId }, select: { storageKey: true, url: true } });
  return photos.map((photo) => photo.storageKey || photo.url);
}

/** Deletes files no record uses any more. One that stays is found later by the console's leftover files. */
export async function deleteRequestFiles(refs: string[]): Promise<string[]> {
  if (refs.length === 0) return [];
  const { deleteStoredFiles } = await import("@/lib/blob-storage");
  return unusedFiles(prisma, refs).then(deleteStoredFiles).then(
    (result) => result.left,
    (error) => {
      console.error("[request photos] files not deleted:", error);
      return refs;
    },
  );
}

/** Deletes photos older than {@link REQUEST_PHOTO_DAYS} whose request never became a job. */
export async function pruneRequestPhotos(now = new Date()): Promise<{ deleted: number; filesLeft: number }> {
  const before = new Date(now.getTime() - REQUEST_PHOTO_DAYS * 86_400_000);
  const photos = await prisma.$queryRaw<TakenPhoto[]>`
    DELETE FROM "RepairRequestPhoto" WHERE "uploadedAt" < ${before}
    RETURNING "url", "storageKey", "mimeType", "uploadedAt"
  `;
  const left = await deleteRequestFiles(photos.map((photo) => photo.storageKey || photo.url));
  return { deleted: photos.length, filesLeft: left.length };
}

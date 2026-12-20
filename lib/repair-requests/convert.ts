import { phoneLookupVariants } from "@/lib/phone";
import { tidyPersonName } from "@/lib/names/tidy";
import { Prisma } from "@prisma/client";

import { nextUniversalNumber } from "@/lib/commercial/org-number";
import { prisma } from "@/lib/prisma";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { jobHistoryWrite } from "@/lib/audit/record";
import { branchForNewRecord, type BranchActor } from "@/lib/branches/scope";
import { jobVatDefault } from "@/lib/commercial/vat";
import { normalizePhoneForStorage } from "@/lib/phone";
import { movePhotosToJob } from "@/lib/repair-requests/photos";
import { firstStageKeyFor } from "@/lib/trades/org-trade";

/**
 * Turning a public repair request into a job, once.
 *
 * - The request row is locked and re-read inside the transaction, so two staff
 *   pressing Convert at the same moment make one job; the second is told which.
 * - The request came from a public form. Its phone number picks the client,
 *   but what the form says never rewrites a client the shop already has: a
 *   stranger who knows a customer's number must not be able to rename them.
 *   When the names differ, the submitted one is kept on the job's history for
 *   staff to see. The client is found by the number as stored or in its
 *   canonical form, and the request only fills what the client record lacks.
 * - The only converter: the API route and the intake screen both use it.
 */
export type ConvertRepairRequestResult =
  | { status: "CONVERTED"; jobId: string; jobNumber: string; phone: string; customerName: string }
  | { status: "ALREADY_CONVERTED"; jobId: string | null }
  | { status: "NOT_FOUND" }
  | { status: "NO_JOB_NUMBER" };

export async function convertRepairRequest(input: {
  orgId: string;
  requestId: string;
  actorUserId: string;
  /** Whoever converts it: the job takes the request's branch, else theirs (ADR-012). */
  actor?: BranchActor;
}): Promise<ConvertRepairRequestResult> {
  const { orgId, requestId, actorUserId, actor } = input;

  // Looked at once before a job number is drawn, so a repeat press does not
  // use one up. The locked read below is the one that decides.
  const before = await prisma.repairRequest.findFirst({
    where: { id: requestId, orgId },
    select: { requestStatus: true, linkedJobId: true },
  });
  if (!before) return { status: "NOT_FOUND" };
  if (before.requestStatus === "CONVERTED_TO_JOB") return { status: "ALREADY_CONVERTED", jobId: before.linkedJobId ?? null };

  for (let attempt = 0; attempt < 5; attempt++) {
    const jobNumber = await nextUniversalNumber(orgId, "JOB", {
      taken: async (candidate) =>
        Boolean(await prisma.job.findFirst({ where: { jobNumber: candidate }, select: { id: true } })),
    });
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "RepairRequest" WHERE "id" = ${requestId} AND "orgId" = ${orgId} FOR UPDATE`;
        const req = await tx.repairRequest.findFirst({ where: { id: requestId, orgId } });
        if (!req) return { status: "NOT_FOUND" } as const;
        if (req.requestStatus === "CONVERTED_TO_JOB") {
          return { status: "ALREADY_CONVERTED", jobId: req.linkedJobId ?? null } as const;
        }

        const submittedName = tidyPersonName(sanitizeText(req.customerName));
        const submittedEmail = sanitizeOptionalText(req.email) ?? undefined;
        const requestPhone = sanitizeText(req.phone);
        const canonicalPhone = normalizePhoneForStorage(requestPhone);
        // "0772…" on the form and "+256772…" on file are the same person.
        const existing = await tx.client.findFirst({
          // Every spelling, 07... included, either way round (finding 80).
          where: { orgId, phone: { in: [...new Set([canonicalPhone, ...phoneLookupVariants(requestPhone)])] } },
          select: { id: true, fullName: true, email: true },
        });
        if (existing && ((!existing.fullName?.trim() && submittedName) || (!existing.email?.trim() && submittedEmail))) {
          await tx.client.updateMany({
            where: { id: existing.id, orgId },
            data: {
              ...(!existing.fullName?.trim() && submittedName ? { fullName: submittedName } : {}),
              ...(!existing.email?.trim() && submittedEmail ? { email: submittedEmail } : {}),
            },
          });
        }
        const client = existing
          ? { id: existing.id, fullName: existing.fullName?.trim() ? existing.fullName : submittedName }
          : await tx.client.create({
              data: { orgId, fullName: submittedName, phone: canonicalPhone, email: submittedEmail },
              select: { id: true, fullName: true },
            });
        const nameDiffers = Boolean(existing?.fullName?.trim()) && existing!.fullName.trim().toLowerCase() !== submittedName.trim().toLowerCase();

        const branchId = await branchForNewRecord(tx, orgId, actor, req.branchId);
        const job = await tx.job.create({
          data: {
            orgId,
            branchId,
            jobNumber,
            // The first stage of the business's trade; null for repair.
            stageKey: await firstStageKeyFor(orgId),
            clientId: client.id,
            createdById: actorUserId,
            deviceType: req.deviceType,
            brand: sanitizeText(req.brand),
            model: sanitizeText(req.model ?? ""),
            serialOrImei: sanitizeOptionalText(req.serialNumber) ?? undefined,
            issueDescription: sanitizeText(req.problemDescription),
            // VAT follows the business default (owner 2026-12-08).
            vatApplicable: await jobVatDefault(tx, orgId),
          },
          select: { id: true, jobNumber: true },
        });

        const clientPhotos = await movePhotosToJob(tx, orgId, requestId, job.id);

        await jobHistoryWrite(tx, {
            jobId: job.id,
            userId: actorUserId,
            action: "JOB_CREATED",
            detail: JSON.stringify({
              status: "RECEIVED",
              sourceRequest: req.requestNumber,
              ...(clientPhotos > 0 ? { clientPhotos } : {}),
              ...(nameDiffers ? { submittedName, note: "Name on the request differs from the client on file; client left unchanged." } : {}),
            }),
            orgId,
          });

        await tx.repairRequest.updateMany({
          where: { id: requestId, orgId },
          data: { requestStatus: "CONVERTED_TO_JOB", linkedJobId: job.id },
        });

        return { status: "CONVERTED", jobId: job.id, jobNumber: job.jobNumber, phone: canonicalPhone, customerName: client.fullName } as const;
      });
    } catch (err) {
      // A job number taken in the meantime, or the same new client created by
      // another request: start again with a fresh number and a fresh read.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
      throw err;
    }
  }
  return { status: "NO_JOB_NUMBER" };
}

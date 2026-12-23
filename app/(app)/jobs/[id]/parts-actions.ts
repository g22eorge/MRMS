"use server";

import { parseSerials } from "@/lib/inventory/serials";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { prisma } from "@/lib/prisma";
import { can } from "@/lib/permissions";
import { findRecentDuplicate } from "@/lib/dedup";
import { requireOrgSession } from "@/lib/org-context";
import { assertModule } from "@/lib/module-access";
import { branchWhere } from "@/lib/branches/scope";
import { jobIsVisibleTo } from "@/lib/jobs/branch-access";
import { assertOrgCanMutate } from "@/lib/org-write";
import { consumeJobPart, JobPartRefused, releaseJobPart, reservePartForJob } from "@/lib/inventory/job-parts";
import { StockRefused } from "@/lib/inventory/stock";

/**
 * Parts used on a repair job, from the job card. The rules (holding a part,
 * fitting it, returning it, and what each does to stock) live in
 * lib/inventory/job-parts.ts; these actions check who is asking and turn the
 * outcome into a message.
 */

type ActionResult = { success: true; message: string } | { success: false; error: string };

const reserveSchema = z.object({
  jobId: z.string().min(1),
  partId: z.string().min(1),
  locationId: z.string().min(1).optional(),
  quantity: z.coerce.number().positive("Enter a quantity greater than zero."),
});

const reservationSchema = z.object({
  jobId: z.string().min(1),
  reservationId: z.string().min(1),
});

/**
 * Who may move stock against a job.
 *
 * External technicians are deliberately excluded. They work on the device but
 * sit outside the business, and are already walled off from pricing and client
 * data elsewhere; letting them decrement our inventory would undo that.
 */
function canRecordParts(user: { role: string; permissions?: string[] | null }) {
  if (user.role === "TECHNICIAN_EXTERNAL") return false;
  return (
    can.manageInventory({ role: user.role, permissions: user.permissions } as never)
    || user.role === "TECHNICIAN_INTERNAL"
  );
}

/** Turns a refusal into something a technician can act on. */
function describe(error: unknown): string {
  if (error instanceof StockRefused) return error.message;
  if (error instanceof JobPartRefused) {
    switch (error.code) {
      case "INSUFFICIENT_STOCK":
        return "Not enough of that part in stock at this location.";
      case "JOB_NOT_FOUND":
        return "Job not found.";
      case "PART_NOT_FOUND":
        return "That part is not in your inventory.";
      case "LOCATION_NOT_FOUND":
        return "That stock location is not in your inventory.";
      case "RESERVATION_NOT_FOUND":
        return "That parts line is no longer on this job.";
      case "ALREADY_CONSUMED":
        return "That part is already marked as used.";
      case "ALREADY_RELEASED":
        return "That part was already returned to stock.";
      case "INVALID_QUANTITY":
        return "Enter a whole quantity greater than zero.";
    }
  }
  return "Could not update parts. Try again.";
}

async function partName(orgId: string, where: { partId: string } | { reservationId: string }): Promise<string> {
  if ("partId" in where) {
    return (await prisma.part.findFirst({ where: { id: where.partId, orgId }, select: { name: true } }))?.name ?? "Part";
  }
  const reservation = await prisma.partReservation.findFirst({
    where: { id: where.reservationId, job: { orgId } },
    select: { part: { select: { name: true } } },
  });
  return reservation?.part?.name ?? "Part";
}

/** The reservation's job is one this person may reach (ADR-012 branch limit). */
async function reservationIsVisibleTo(user: { role: string; branchId?: string | null }, orgId: string, reservationId: string): Promise<boolean> {
  const row = await prisma.partReservation.findFirst({
    where: { id: reservationId, job: { orgId, ...branchWhere(user) } },
    select: { id: true },
  });
  return Boolean(row);
}

export async function reserveJobPartAction(formData: FormData): Promise<ActionResult> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!canRecordParts(user)) return { success: false, error: "Not authorised to record parts." };

  const parsed = reserveSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid parts entry." };
  const { jobId, partId, locationId, quantity } = parsed.data;
  if (!(await jobIsVisibleTo(prisma, user, orgId, jobId))) return { success: false, error: "Job not found." };
  const name = await partName(orgId, { partId });

  // The same part added twice in seconds is a double submission, not a
  // technician fitting two of them a moment apart.
  const dup = await findRecentDuplicate(prisma.partReservation, {
    jobId, partId, quantity, status: "RESERVED", job: { orgId },
  }, { createdAtField: "reservedAt" }).catch(() => null);
  if (dup) {
    revalidatePath(`/jobs/${jobId}`);
    return { success: true, message: `${name} already added.` };
  }

  try {
    await reservePartForJob({ orgId, userId: user.id, jobId, partId, locationId, quantity });
  } catch (error) {
    return { success: false, error: describe(error) };
  }

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/inventory");
  return { success: true, message: `${quantity} × ${name} reserved for this job.` };
}

export async function consumeJobPartAction(formData: FormData): Promise<ActionResult> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!canRecordParts(user)) return { success: false, error: "Not authorised to record parts." };

  const parsed = reservationSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { success: false, error: "Invalid parts entry." };
  const { jobId, reservationId } = parsed.data;
  if (!(await reservationIsVisibleTo(user, orgId, reservationId))) return { success: false, error: "Job not found." };
  const name = await partName(orgId, { reservationId });

  try {
    await consumeJobPart({ orgId, userId: user.id, reservationId, serials: parseSerials(String(formData.get("serials") ?? "")) });
  } catch (error) {
    return { success: false, error: describe(error) };
  }

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/inventory");
  return { success: true, message: `${name} marked as fitted and removed from stock.` };
}

export async function releaseJobPartAction(formData: FormData): Promise<ActionResult> {
  const { user, org, orgId } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (!canRecordParts(user)) return { success: false, error: "Not authorised to record parts." };

  const parsed = reservationSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { success: false, error: "Invalid parts entry." };
  const { jobId, reservationId } = parsed.data;
  if (!(await reservationIsVisibleTo(user, orgId, reservationId))) return { success: false, error: "Job not found." };
  const name = await partName(orgId, { reservationId });

  try {
    await releaseJobPart({ orgId, reservationId });
  } catch (error) {
    return { success: false, error: describe(error) };
  }

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/inventory");
  return { success: true, message: `${name} returned to stock.` };
}

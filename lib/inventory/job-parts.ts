import type { JobStatus } from "@prisma/client";

import { prisma, type TxClient } from "@/lib/prisma";
import { FINISHED_JOB_STATUSES } from "@/lib/job-status";
import { ensureDefaultStockLocation } from "@/lib/inventory/locations";
import { moveStock } from "@/lib/inventory/stock";

/**
 * Parts on a repair job (issue #19). The one way a job uses stock, and the
 * only writer of PartReservation rows and the reserved counts:
 *
 *   reserve  the part is held for the job at a location. Reserved counts
 *            rise; stock on hand does not: it is still on the shelf.
 *   consume  the part is fitted. It leaves stock at the location it was
 *            held at (through the stock module) and the hold ends.
 *   release  it was not needed. Only the hold ends.
 *
 * A hold competes with other holds, not with sales: a sale may take held
 * stock (owner decision, 2026-12-03), and consuming is then refused until
 * stock is back. A job that finishes releases whatever it still holds.
 */

export type JobPartRefusal =
  | "JOB_NOT_FOUND"
  | "PART_NOT_FOUND"
  | "LOCATION_NOT_FOUND"
  | "INVALID_QUANTITY"
  | "INSUFFICIENT_STOCK"
  | "RESERVATION_NOT_FOUND"
  | "ALREADY_CONSUMED"
  | "ALREADY_RELEASED";

/** Thrown inside the transaction, so a refused step leaves nothing half-done. */
export class JobPartRefused extends Error {
  constructor(public readonly code: JobPartRefusal) {
    super(code);
    this.name = "JobPartRefused";
  }
}

type Actor = { orgId: string; userId: string };

/** Hold `quantity` of a part for a job. Returns the reservation id. */
export async function reservePartForJob(input: Actor & {
  jobId: string;
  partId: string;
  quantity: number;
  /** The organisation's default location when omitted. */
  locationId?: string | null;
}): Promise<string> {
  const { orgId, userId, jobId, partId, quantity } = input;
  if (!Number.isInteger(quantity) || quantity <= 0) throw new JobPartRefused("INVALID_QUANTITY");

  return prisma.$transaction(async (tx) => {
    const [job, part] = await Promise.all([
      tx.job.findFirst({ where: { id: jobId, orgId }, select: { id: true } }),
      tx.part.findFirst({ where: { id: partId, orgId }, select: { id: true, unitCost: true } }),
    ]);
    if (!job) throw new JobPartRefused("JOB_NOT_FOUND");
    if (!part) throw new JobPartRefused("PART_NOT_FOUND");

    let locationId: string;
    if (input.locationId) {
      const location = await tx.stockLocation.findFirst({ where: { id: input.locationId, orgId }, select: { id: true } });
      if (!location) throw new JobPartRefused("LOCATION_NOT_FOUND");
      locationId = location.id;
    } else {
      locationId = await ensureDefaultStockLocation(tx, orgId);
    }

    const here = await tx.partLocationStock.findUnique({
      where: { partId_locationId: { partId, locationId } },
      select: { qtyOnHand: true, qtyReserved: true },
    });
    if ((here?.qtyOnHand ?? 0) - (here?.qtyReserved ?? 0) < quantity) throw new JobPartRefused("INSUFFICIENT_STOCK");

    const reservation = await tx.partReservation.create({
      data: { jobId, partId, locationId, quantity, status: "RESERVED", reservedById: userId, unitCostSnapshot: part.unitCost ?? null },
      select: { id: true },
    });
    await holdCounts(tx, { orgId, partId, locationId }, quantity);
    return reservation.id;
  });
}

/** The part was fitted: it leaves stock and the hold ends. */
export async function consumeJobPart(input: Actor & { reservationId: string; /** The units fitted, for a part that keeps serial numbers. */ serials?: string[] }): Promise<void> {
  const { orgId, userId, reservationId } = input;
  await prisma.$transaction(async (tx) => {
    const reservation = await claim(tx, orgId, reservationId, "CONSUMED");
    const locationId = reservation.locationId ?? (await ensureDefaultStockLocation(tx, orgId));
    await holdCounts(tx, { orgId, partId: reservation.partId, locationId }, -reservation.quantity);
    // Refused (and everything above rolled back) if the stock is no longer there.
    await moveStock(tx, {
      orgId,
      partId: reservation.partId,
      change: -reservation.quantity,
      locationId,
      reason: "REPAIR_CONSUME",
      jobId: reservation.jobId,
      userId,
      serials: input.serials,
    });
  });
}

/** The part was not needed: the hold ends and stock on hand is untouched. */
export async function releaseJobPart(input: { orgId: string; reservationId: string }): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const reservation = await claim(tx, input.orgId, input.reservationId, "RELEASED");
    const locationId = reservation.locationId ?? (await ensureDefaultStockLocation(tx, input.orgId));
    await holdCounts(tx, { orgId: input.orgId, partId: reservation.partId, locationId }, -reservation.quantity);
  });
}

/**
 * A job that has finished releases the parts it still holds (owner decision,
 * 2026-12-03): parts not marked as fitted go back to available stock. Returns
 * how many holds were released.
 */
export async function releaseHeldPartsForFinishedJob(orgId: string, jobId: string, status: JobStatus): Promise<number> {
  if (!(FINISHED_JOB_STATUSES as readonly JobStatus[]).includes(status)) return 0;
  const held = await prisma.partReservation.findMany({
    where: { jobId, status: "RESERVED", job: { orgId } },
    select: { id: true },
  });
  let released = 0;
  for (const reservation of held) {
    try {
      await releaseJobPart({ orgId, reservationId: reservation.id });
      released += 1;
    } catch (error) {
      // Settled by someone else in the meantime: nothing left to release.
      if (!(error instanceof JobPartRefused)) throw error;
    }
  }
  return released;
}

/**
 * Take the reservation out of RESERVED with a conditional update, so of two
 * clicks only one goes on to change any count.
 */
async function claim(tx: TxClient, orgId: string, reservationId: string, to: "CONSUMED" | "RELEASED") {
  // PartReservation carries no orgId of its own: scope through the job.
  const reservation = await tx.partReservation.findFirst({
    where: { id: reservationId, job: { orgId } },
    select: { id: true, partId: true, jobId: true, quantity: true, status: true, locationId: true },
  });
  if (!reservation) throw new JobPartRefused("RESERVATION_NOT_FOUND");
  const settled = (status: string): JobPartRefusal => (status === "CONSUMED" ? "ALREADY_CONSUMED" : "ALREADY_RELEASED");
  if (reservation.status !== "RESERVED") throw new JobPartRefused(settled(reservation.status));

  const claimed = await tx.partReservation.updateMany({
    where: { id: reservationId, status: "RESERVED" },
    data: to === "CONSUMED" ? { status: "CONSUMED", consumedAt: new Date() } : { status: "RELEASED", releasedAt: new Date() },
  });
  if (claimed.count === 0) throw new JobPartRefused(settled(to));
  return reservation;
}

/** Raise or lower the reserved counts on the part and at the location. */
async function holdCounts(tx: TxClient, at: { orgId: string; partId: string; locationId: string }, change: number): Promise<void> {
  await tx.partLocationStock.upsert({
    where: { partId_locationId: { partId: at.partId, locationId: at.locationId } },
    create: { orgId: at.orgId, partId: at.partId, locationId: at.locationId, qtyOnHand: 0, qtyReserved: Math.max(0, change) },
    update: { qtyReserved: { increment: change } },
  });
  await tx.part.updateMany({ where: { id: at.partId, orgId: at.orgId }, data: { qtyReserved: { increment: change } } });
}

import type { Role } from "@prisma/client";

import { SALES_ROLES, can } from "@/lib/permissions";

/**
 * Who may look at a job's photos in the staff app: the office, sales and
 * managers (owner, 2026-12-14), and the technician the job is given to. The photo route and the job page both ask
 * here, so the page never shows a photo that will not open.
 */
export function maySeePhotos(user: { id: string; role: Role }, job: { assignedToId: string | null }): boolean {
  if (user.role === "TECHNICIAN_INTERNAL" || user.role === "TECHNICIAN_EXTERNAL") return job.assignedToId === user.id;
  return [...SALES_ROLES, "TECH_MANAGER", "FRONT_DESK"].includes(user.role);
}

/** "before": only "before" photos, by whoever is booking the device in. */
export type PhotosAllowed = "any" | "before" | "none";

/** How long after booking a device in its photos may still be added. */
const BOOKING_IN_MS = 60 * 60_000;

/**
 * Which photos a person may add to a job. The upload route and the job page
 * both ask here, so nobody is shown a button that then refuses them.
 *
 * `bookedInAt` is when the job was created, from its own history.
 */
export function photosAllowed(
  user: Parameters<typeof can.createJob>[0] & { id: string },
  job: { assignedToId: string | null; createdById: string | null },
  bookedInAt: Date | null,
  now: number = Date.now(),
): PhotosAllowed {
  if (user.role === "ADMIN" || user.role === "OPS") return "any";
  const isTechnician = user.role === "TECHNICIAN_INTERNAL" || user.role === "TECHNICIAN_EXTERNAL";
  if (isTechnician && job.assignedToId === user.id) return "any";
  const bookingItIn = job.createdById === user.id && bookedInAt !== null && now - bookedInAt.getTime() < BOOKING_IN_MS;
  return bookingItIn && can.createJob(user) ? "before" : "none";
}

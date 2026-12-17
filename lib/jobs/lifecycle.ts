import type { Role } from "@prisma/client";

import { canTransitionJobStatus, type JobStatus } from "@/lib/job-status";

/**
 * The job lifecycle: which status moves exist and who may make them.
 *
 * The server action enforces it, the job page offers its buttons from it and
 * the list's quick moves are checked against it, so a button is shown exactly
 * when the server will accept the move. Before this module the table was typed
 * out separately in the server action and on the job page.
 *
 * Every status in JobStatus is live (ADR-005). This module has no database
 * access and is safe to import from client components.
 */

type LifecycleUser = { role: Role; permissions?: string[] };

const TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  RECEIVED: ["DIAGNOSING"],
  DIAGNOSING: ["REFERRED", "IN_REPAIR"],
  REFERRED: ["PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL", "IN_EXTERNAL_REPAIR", "AWAITING_APPROVAL"],
  PENDING_EXTERNAL_ASSIGNMENT: ["ASSIGNED_ONE_TIME_EXTERNAL", "IN_EXTERNAL_REPAIR", "AWAITING_APPROVAL"],
  ASSIGNED_ONE_TIME_EXTERNAL: ["IN_EXTERNAL_REPAIR", "AWAITING_APPROVAL"],
  IN_EXTERNAL_REPAIR: ["RETURNED_FROM_EXTERNAL", "AWAITING_APPROVAL"],
  RETURNED_FROM_EXTERNAL: ["AWAITING_APPROVAL", "IN_REPAIR"],
  AWAITING_APPROVAL: ["IN_REPAIR", "CLOSED"],
  IN_REPAIR: ["WAITING_FOR_PARTS", "READY_FOR_PICKUP", "COMPLETED", "CLOSED"],
  WAITING_FOR_PARTS: ["IN_REPAIR", "CLOSED"],
  READY_FOR_PICKUP: ["DELIVERED", "COMPLETED", "CLOSED"],
  DELIVERED: ["COMPLETED"],
  COMPLETED: [],
  CLOSED: [],
};

/**
 * The counter hands a finished device back to its owner (owner's decision,
 * 2026-12-06): the front desk may record a ready job as delivered or
 * completed, and a delivered one as completed. Every other move stays with
 * whoever repairs or runs the workshop.
 */
const HANDOVER: Partial<Record<JobStatus, readonly JobStatus[]>> = {
  READY_FOR_PICKUP: ["DELIVERED", "COMPLETED"],
  DELIVERED: ["COMPLETED"],
};

function mayMove(from: JobStatus, to: JobStatus, user: LifecycleUser): boolean {
  if (canTransitionJobStatus(user, to)) return true;
  return user.role === "FRONT_DESK" && (HANDOVER[from] ?? []).includes(to);
}

/** The moves this user may make from `from`, in the table's order. */
export function nextJobStatuses(from: JobStatus, user: LifecycleUser): JobStatus[] {
  return (TRANSITIONS[from] ?? []).filter((to) => mayMove(from, to, user));
}

/**
 * Why a move is refused, or null when it is allowed. A move the table does not
 * have is INVALID_TRANSITION whatever the role; a valid move the role may not
 * make is FORBIDDEN.
 */
export function checkJobMove(
  from: JobStatus,
  to: JobStatus,
  user: LifecycleUser,
): "INVALID_TRANSITION" | "FORBIDDEN" | null {
  if (!(TRANSITIONS[from] ?? []).includes(to)) return "INVALID_TRANSITION";
  if (!mayMove(from, to, user)) return "FORBIDDEN";
  return null;
}

/**
 * Statuses at which an outside technician may still revise their own bill:
 * before the estimate goes to the client (owner, 2026-12-17, AL1b).
 */
export const TECH_BILL_OPEN_STATUSES = [
  "RECEIVED",
  "DIAGNOSING",
  "REFERRED",
  "PENDING_EXTERNAL_ASSIGNMENT",
  "ASSIGNED_ONE_TIME_EXTERNAL",
  "IN_EXTERNAL_REPAIR",
  "RETURNED_FROM_EXTERNAL",
] as const;

export function techBillOpen(status: string): boolean {
  return (TECH_BILL_OPEN_STATUSES as readonly string[]).includes(status);
}

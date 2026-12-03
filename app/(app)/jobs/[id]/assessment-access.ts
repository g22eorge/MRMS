import type { Role } from "@prisma/client";

import { can } from "@/lib/permissions";

export type AssessmentNeed = "assess" | "approve";

/**
 * Who may work on a job's assessment and warranty. External contractors submit
 * diagnosis through the status flow and never manage client-visible reports.
 * Assessing needs editDiagnosis or approveWork; an internal technician without
 * approveWork may only touch jobs assigned to them. Warranty needs approveWork.
 *
 * Front desk and finance also draft, publish and delete reports: they are the
 * ones who send them to customers (owner decision, 2026-12-03). They do not
 * set the warranty.
 */
const REPORT_DESK_ROLES: Role[] = ["FRONT_DESK", "INTAKE", "FINANCE"];

export function canManageJobAssessment(
  user: { id: string; role: Role; permissions?: string[] },
  job: { assignedToId: string | null },
  need: AssessmentNeed,
): boolean {
  if (user.role === "TECHNICIAN_EXTERNAL") return false;
  const approver = can.approveWork(user);
  if (need === "approve") return approver;
  if (approver) return true;
  if (REPORT_DESK_ROLES.includes(user.role)) return true;
  if (!can.editDiagnosis(user)) return false;
  if (user.role === "TECHNICIAN_INTERNAL") return job.assignedToId === user.id;
  return true;
}

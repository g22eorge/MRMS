import type { Role } from "@prisma/client";

import { can } from "@/lib/permissions";

export type AssessmentNeed = "assess" | "approve";

/**
 * Who may work on a job's assessment and warranty. External contractors submit
 * diagnosis through the status flow and never manage client-visible reports.
 * Assessing needs editDiagnosis or approveWork; an internal technician without
 * approveWork may only touch jobs assigned to them. Warranty needs approveWork.
 */
export function canManageJobAssessment(
  user: { id: string; role: Role; permissions?: string[] },
  job: { assignedToId: string | null },
  need: AssessmentNeed,
): boolean {
  if (user.role === "TECHNICIAN_EXTERNAL") return false;
  const approver = can.approveWork(user);
  if (need === "approve") return approver;
  if (approver) return true;
  if (!can.editDiagnosis(user)) return false;
  if (user.role === "TECHNICIAN_INTERNAL") return job.assignedToId === user.id;
  return true;
}

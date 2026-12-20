import { can } from "@/lib/permissions";

type PermissionUser = Parameters<typeof can.viewClientInfo>[0];

/**
 * What the jobs API gives staff other than outside technicians (owner,
 * 2026-12-20). Both /api/jobs and /api/jobs/[id] used to hand every internal
 * role the whole client row (address, tax number, notes) and every money
 * field, though the pages hide them from roles that may not see them. Each
 * part is now kept to the roles the pages show it to: client details to
 * viewClientInfo, the price to the client to viewApprovedCost, and what an
 * outside technician is paid to reviewExternalBills.
 */
export const STAFF_JOB_SELECT = {
  id: true,
  jobNumber: true,
  status: true,
  repairPath: true,
  deviceType: true,
  brand: true,
  model: true,
  serialOrImei: true,
  accessories: true,
  issueDescription: true,
  diagnosisNotes: true,
  externalDiagnosis: true,
  recommendedRepair: true,
  partsNeeded: true,
  externalTechBill: true,
  clientBill: true,
  clientApproved: true,
  approvalDate: true,
  quotedAt: true,
  repairTimeline: true,
  timelineMinMinutes: true,
  timelineMaxMinutes: true,
  timelineConfidence: true,
  timelineNote: true,
  technicianNotes: true,
  workDone: true,
  partsReplaced: true,
  receivedAt: true,
  completedAt: true,
  closedAt: true,
  updatedAt: true,
  deviceId: true,
  deliveredAt: true,
  deliveryMethod: true,
  deliveredTo: true,
  client: { select: { id: true, fullName: true, phone: true, email: true, organization: true } },
  createdBy: { select: { id: true, name: true } },
  assignedTo: { select: { id: true, name: true } },
  oneTimeExternalAssignment: { select: { technicianName: true } },
} as const;

/** The job with the parts this person may not see taken out. */
export function jobForViewer<T extends Record<string, unknown>>(job: T, user: PermissionUser): Partial<T> {
  const out: Record<string, unknown> = { ...job };
  if (!can.viewClientInfo(user)) {
    delete out.client;
    delete out.deliveredTo;
  }
  if (!can.viewApprovedCost(user)) delete out.clientBill;
  if (!can.reviewExternalBills(user)) delete out.externalTechBill;
  return out as Partial<T>;
}

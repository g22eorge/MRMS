/**
 * Work still open in someone's name, and passing it to a colleague.
 *
 * Archiving a user blocks their sign-in but used to leave their open jobs,
 * leads, visits and complaints assigned to them, where nobody would pick them
 * up. The archive step now asks who takes them over.
 */
import type { JobStatus, LeadStatus, FieldVisitStatus, ComplaintStatus } from "@prisma/client";

import { assigneeBranch } from "@/lib/leads/assignee-branch";

import type { Db, TxClient } from "@/lib/prisma";

export const OPEN_JOB: JobStatus[] = [
  "RECEIVED", "DIAGNOSING", "REFERRED", "PENDING_EXTERNAL_ASSIGNMENT", "ASSIGNED_ONE_TIME_EXTERNAL",
  "IN_EXTERNAL_REPAIR", "WAITING_FOR_PARTS", "RETURNED_FROM_EXTERNAL", "AWAITING_APPROVAL", "IN_REPAIR", "READY_FOR_PICKUP",
];
export const OPEN_LEAD: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL_SENT"];
export const OPEN_VISIT: FieldVisitStatus[] = ["SCHEDULED", "EN_ROUTE", "ARRIVED"];
export const OPEN_COMPLAINT: ComplaintStatus[] = ["RECEIVED", "ACKNOWLEDGED", "INVESTIGATING"];

export type OpenWork = { jobs: number; leads: number; visits: number; complaints: number };

export function openWorkTotal(work: OpenWork): number {
  return work.jobs + work.leads + work.visits + work.complaints;
}

/** "3 open jobs, 1 lead and 2 field visits" */
export function describeOpenWork(work: OpenWork): string {
  const parts = [
    [work.jobs, "open job", "open jobs"],
    [work.leads, "lead", "leads"],
    [work.visits, "field visit", "field visits"],
    [work.complaints, "complaint", "complaints"],
  ]
    .filter(([count]) => Number(count) > 0)
    .map(([count, one, many]) => `${count} ${count === 1 ? one : many}`);
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

export async function openWork(db: Db | TxClient, orgId: string, userId: string): Promise<OpenWork> {
  const [jobs, leads, visits, complaints] = await Promise.all([
    db.job.count({ where: { orgId, assignedToId: userId, status: { in: OPEN_JOB } } }),
    db.lead.count({ where: { orgId, assignedToId: userId, status: { in: OPEN_LEAD } } }),
    db.fieldVisit.count({ where: { orgId, assignedToId: userId, status: { in: OPEN_VISIT } } }),
    db.complaint.count({ where: { orgId, assignedToId: userId, status: { in: OPEN_COMPLAINT } } }),
  ]);
  return { jobs, leads, visits, complaints };
}

/**
 * Moves every open item from one user to another, inside the caller's
 * transaction. Finished work keeps the name of whoever did it.
 */
export async function handOverOpenWork(
  tx: TxClient,
  { orgId, fromId, toId, byId }: { orgId: string; fromId: string; toId: string; byId: string },
): Promise<OpenWork> {
  const jobIds = (await tx.job.findMany({ where: { orgId, assignedToId: fromId, status: { in: OPEN_JOB } }, select: { id: true } })).map((job) => job.id);
  if (jobIds.length > 0) {
    const now = new Date();
    await tx.job.updateMany({ where: { orgId, id: { in: jobIds } }, data: { assignedToId: toId } });
    await tx.jobAssignmentHistory.updateMany({ where: { orgId, jobId: { in: jobIds }, assignedToId: fromId, endedAt: null }, data: { endedAt: now } });
    await tx.jobAssignmentHistory.createMany({
      data: jobIds.map((jobId) => ({ orgId, jobId, assignedToId: toId, assignedById: byId, assignmentType: "PRIMARY", note: "Handed over when the previous person's account was archived" })),
    });
  }
  // Leads handed to someone limited to another branch move with them (finding 87).
  const leadBranch = await assigneeBranch(tx, orgId, toId);
  const [leads, visits, complaints] = await Promise.all([
    tx.lead.updateMany({
      where: { orgId, assignedToId: fromId, status: { in: OPEN_LEAD } },
      data: { assignedToId: toId, ...(leadBranch ? { branchId: leadBranch } : {}) },
    }),
    tx.fieldVisit.updateMany({ where: { orgId, assignedToId: fromId, status: { in: OPEN_VISIT } }, data: { assignedToId: toId } }),
    tx.complaint.updateMany({ where: { orgId, assignedToId: fromId, status: { in: OPEN_COMPLAINT } }, data: { assignedToId: toId } }),
  ]);
  return { jobs: jobIds.length, leads: leads.count, visits: visits.count, complaints: complaints.count };
}

"use server";

import { assertModule } from "@/lib/module-access";
import { revalidatePath } from "next/cache";

import { writeJobStatusHistory } from "@/lib/commercial/job-workflow";
import { requireOrgSession } from "@/lib/org-context";
import { assertOrgCanMutate } from "@/lib/org-write";
import { can } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { branchWhere } from "@/lib/branches/scope";
import { linkRef } from "@/lib/routing/short-ref";
import { toggleCheck } from "@/lib/trades/checklists";
import { tradeWorkspace } from "@/lib/trades/workspace";

/**
 * Tick or untick one item of the checklist at a job's stage (trade
 * workspaces). The tick is kept on the job and in its history.
 */
export async function setStageCheckAction(jobId: string, stageKey: string, item: string, checked: boolean): Promise<{ ok: boolean; error?: string }> {
  const { user, orgId, org } = await requireOrgSession();
  await assertModule(orgId, "JOBS");
  assertOrgCanMutate({ access: org.access, userRole: user.role, userAccessMode: user.accessMode, kind: "GENERAL" });
  if (user.role === "TECHNICIAN_EXTERNAL" || !(can.createJob(user) || can.editDiagnosis(user))) return { ok: false, error: "You cannot change this checklist." };

  const workspace = tradeWorkspace(org.tradeKey);
  const items = workspace?.checklists[stageKey] ?? [];
  if (!items.includes(item)) return { ok: false, error: "That item is not on this checklist." };

  const job = await prisma.job.findFirst({
    where: { id: jobId, orgId, ...branchWhere(user) },
    select: { id: true, jobNumber: true, status: true, stageChecks: true },
  });
  if (!job) return { ok: false, error: "Job not found." };

  const next = toggleCheck(job.stageChecks, stageKey, item, checked);
  await prisma.job.update({ where: { id: job.id, orgId }, data: { stageChecks: next } });
  await writeJobStatusHistory({
    orgId,
    jobId: job.id,
    fromStatus: job.status,
    toStatus: job.status,
    changedById: user.id,
    reason: `${checked ? "Ticked" : "Unticked"}: ${item}`,
    metadata: { checklist: stageKey, item, checked },
  });
  revalidatePath(`/jobs/${linkRef(job.jobNumber, job.id)}`);
  return { ok: true };
}

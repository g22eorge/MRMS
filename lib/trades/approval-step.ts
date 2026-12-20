/**
 * Whether a job waits on its client's approval at its stage (trade
 * workspaces), and where an approval takes it: the next stage, never a
 * finished one, since the client approves a proof or a quote, not a handover.
 *
 * Pure and client safe.
 */
import type { JobStatus } from "@prisma/client";

import { FINISHED_JOB_STATUSES } from "@/lib/job-status";
import { currentStage } from "./stage-moves";
import type { TradeStage } from "./templates";

const NOT_AFTER_APPROVAL: readonly string[] = [...FINISHED_JOB_STATUSES, "CLOSED", "READY_FOR_PICKUP"];

export function approvalStepFor(
  stages: readonly TradeStage[],
  clientApproves: readonly string[],
  job: { stageKey: string | null | undefined; status: JobStatus },
): { current: TradeStage; next: TradeStage } | null {
  if ((FINISHED_JOB_STATUSES as readonly string[]).includes(job.status) || job.status === "CLOSED") return null;
  const current = currentStage(stages, job);
  if (!current || !clientApproves.includes(current.key)) return null;
  const next = stages[stages.indexOf(current) + 1];
  if (!next || NOT_AFTER_APPROVAL.includes(next.phase)) return null;
  return { current, next };
}

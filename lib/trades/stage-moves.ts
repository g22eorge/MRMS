/**
 * How a job moves through a trade's stages (trade templates, step 3).
 *
 * Repair jobs keep the move table in lib/jobs/lifecycle.ts. A job in any other
 * trade moves by its stage list instead:
 *
 * - forward one stage, or back to any earlier stage;
 * - cancelled (CLOSED) from any open stage, as every job can be;
 * - each stage carries the status it sits on, so a move to a stage on another
 *   phase changes the status, with everything a status change already does
 *   (invoice on completion, approval recorded, collection reminders).
 *
 * Who may make a move follows the status it lands on, through the same
 * canTransitionJobStatus the repair table uses, so roles keep their rights.
 *
 * Pure: safe for client components, which use it to decide which buttons show.
 */
import type { Role } from "@prisma/client";

import { canTransitionJobStatus, FINISHED_JOB_STATUSES, type JobStatus } from "@/lib/job-status";
import type { TradeStage } from "./templates";

type MoveUser = { role: Role; permissions?: string[] };
type StageJob = { stageKey: string | null | undefined; status: JobStatus };

/**
 * Where a status sits among the phases, for a job saved without a stage (a job
 * from before its business had stages, or one moved by an older screen).
 */
const PHASE_OF_STATUS: Partial<Record<JobStatus, JobStatus>> = {
  PENDING_EXTERNAL_ASSIGNMENT: "REFERRED",
  ASSIGNED_ONE_TIME_EXTERNAL: "REFERRED",
  IN_EXTERNAL_REPAIR: "REFERRED",
  RETURNED_FROM_EXTERNAL: "IN_REPAIR",
  DELIVERED: "COMPLETED",
};

/** The phase a stored status sits in: the referred and returned statuses read as their group. */
export function phaseOfStatus(status: JobStatus): JobStatus {
  return PHASE_OF_STATUS[status] ?? status;
}

/** The job's stage: the one it names, else the first stage on its status. */
export function currentStage(stages: readonly TradeStage[], job: StageJob): TradeStage | undefined {
  const named = job.stageKey ? stages.find((s) => s.key === job.stageKey) : undefined;
  if (named) return named;
  const phase = PHASE_OF_STATUS[job.status] ?? job.status;
  return stages.find((s) => s.phase === phase);
}

function isFinished(status: JobStatus): boolean {
  return (FINISHED_JOB_STATUSES as readonly string[]).includes(status);
}

/** Whether this user may move a job from one status to another by a stage move. */
function mayLandOn(user: MoveUser, from: JobStatus, to: JobStatus): boolean {
  if (canTransitionJobStatus(user, to)) return true;
  // The front desk hands work back, as on the repair path.
  return user.role === "FRONT_DESK" && from === "READY_FOR_PICKUP" && to === "COMPLETED";
}

/** The stages this user may move the job to, the next one first. */
export function nextStages(stages: readonly TradeStage[], job: StageJob, user: MoveUser): TradeStage[] {
  if (isFinished(job.status)) return [];
  const here = currentStage(stages, job);
  if (!here) return stages.length > 0 && mayLandOn(user, job.status, stages[0].phase) ? [stages[0]] : [];
  const index = stages.indexOf(here);
  const forward = stages[index + 1];
  const back = stages.slice(0, index).reverse();
  return [forward, ...back].filter((s): s is TradeStage => Boolean(s)).filter((s) => mayLandOn(user, job.status, s.phase));
}

/** The forward move, for the main button: the next stage if this user may take it. */
export function primaryNextStage(stages: readonly TradeStage[], job: StageJob, user: MoveUser): TradeStage | null {
  const here = currentStage(stages, job);
  const forward = here ? stages[stages.indexOf(here) + 1] : stages[0];
  if (!forward || isFinished(job.status)) return null;
  return mayLandOn(user, job.status, forward.phase) ? forward : null;
}

export type StageMoveCheck =
  | { ok: true; stage: TradeStage; status: JobStatus; changesStatus: boolean }
  | { ok: false; error: "INVALID_TRANSITION" | "FORBIDDEN" };

/** Whether a move to `toKey` is allowed, and the status it lands on. */
export function checkStageMove(
  stages: readonly TradeStage[],
  job: StageJob,
  toKey: string,
  user: MoveUser,
): StageMoveCheck {
  const target = stages.find((s) => s.key === toKey);
  if (!target || isFinished(job.status)) return { ok: false, error: "INVALID_TRANSITION" };
  const here = currentStage(stages, job);
  if (here?.key === target.key) return { ok: false, error: "INVALID_TRANSITION" };
  const hereIndex = here ? stages.indexOf(here) : -1;
  const toIndex = stages.indexOf(target);
  if (toIndex > hereIndex + 1) return { ok: false, error: "INVALID_TRANSITION" };
  if (!mayLandOn(user, job.status, target.phase)) return { ok: false, error: "FORBIDDEN" };
  return { ok: true, stage: target, status: target.phase, changesStatus: target.phase !== job.status };
}

/** Whether a job in a staged trade may be cancelled (closed without finishing) by this user. */
export function mayCancel(job: StageJob, user: MoveUser): boolean {
  return !isFinished(job.status) && canTransitionJobStatus(user, "CLOSED");
}

/**
 * The stage a job lands on when something moves it by status rather than by
 * stage: a client's approval in the portal, an outside technician's move, a
 * field handover. The stage it is on when that status already fits; else the
 * first stage after it on that status; else the first stage on it anywhere.
 * Delivered is finished, so it lands on the finishing stage. Null when no
 * stage sits on that status (closing a job keeps its last stage).
 */
export function stageForStatus(stages: readonly TradeStage[], job: StageJob, to: JobStatus): TradeStage | null {
  const phase: JobStatus = to === "DELIVERED" ? "COMPLETED" : (PHASE_OF_STATUS[to] ?? to);
  const here = currentStage(stages, job);
  if (here && here.phase === phase) return here;
  const from = here ? stages.indexOf(here) + 1 : 0;
  return stages.slice(from).find((s) => s.phase === phase) ?? stages.find((s) => s.phase === phase) ?? null;
}

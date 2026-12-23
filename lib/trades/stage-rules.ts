/**
 * The rules every stage list keeps, whether it comes from a trade template or a
 * business's own edits. They keep the job engine safe: a job always has a first
 * stage to start in and a last one to finish in, and each stage sits on a phase
 * the system knows how to act on.
 */
import { MAX_STAGES, STAGE_PHASES, type StagePhase, type TradeStage } from "./templates";

export const STAGE_PROBLEMS = {
  empty: "A job needs at least a first stage and a last stage.",
  tooMany: `A job can have at most ${MAX_STAGES} stages.`,
  firstNotStart: "The first stage must be a Booked in stage.",
  lastNotEnd: "The last stage must be a Handed over stage.",
  startTwice: "Only the first stage can be a Booked in stage.",
  endTwice: "Only the last stage can be a Handed over stage.",
  badPhase: "Each stage needs one of the listed phases.",
  noName: "Each stage needs a name.",
  sameKey: "Two stages have the same code.",
  badKey: "A stage code uses only small letters, numbers and underscores.",
  approvalHere: "The client can approve only a stage in the Waiting for client OK group, with a working stage after it.",
} as const;

export type StageProblem = keyof typeof STAGE_PROBLEMS;

const KEY_PATTERN = /^[a-z0-9_]{1,40}$/;

/** What is wrong with a stage list, or an empty list when nothing is. */
export function stageListProblems(stages: readonly TradeStage[]): StageProblem[] {
  const problems = new Set<StageProblem>();
  if (stages.length < 2) problems.add("empty");
  if (stages.length > MAX_STAGES) problems.add("tooMany");
  const keys = new Set<string>();
  stages.forEach((stage, index) => {
    if (!(STAGE_PHASES as readonly string[]).includes(stage.phase)) problems.add("badPhase");
    if (!stage.label.trim() || !stage.clientLabel.trim()) problems.add("noName");
    if (!KEY_PATTERN.test(stage.key)) problems.add("badKey");
    if (keys.has(stage.key)) problems.add("sameKey");
    keys.add(stage.key);
    const first = index === 0;
    const last = index === stages.length - 1;
    if (first && stage.phase !== "RECEIVED") problems.add("firstNotStart");
    if (!first && stage.phase === "RECEIVED") problems.add("startTwice");
    if (last && stage.phase !== "COMPLETED") problems.add("lastNotEnd");
    if (!last && stage.phase === "COMPLETED") problems.add("endTwice");
    // The client's yes moves the job on to the next stage (lib/trades/approval-step),
    // so an approved stage waits on the client and leads into more work.
    if (stage.clientApproves) {
      const next = stages[index + 1];
      if (stage.phase !== "AWAITING_APPROVAL" || !next || next.phase === "COMPLETED" || next.phase === "READY_FOR_PICKUP") problems.add("approvalHere");
    }
  });
  return [...problems];
}

/** The stage a new job starts in. */
export function firstStage(stages: readonly TradeStage[]): TradeStage | undefined {
  return stages[0];
}

/** The stages that sit on one phase, in order. */
export function stagesOnPhase(stages: readonly TradeStage[], phase: StagePhase): TradeStage[] {
  return stages.filter((s) => s.phase === phase);
}

/**
 * The Jobs list's tabs for a business with trade stages: one tab per stage,
 * in the trade's own words, in place of repair's status tabs.
 *
 * A job is on a stage when it names it, or, naming none (or a stage since
 * removed), when it sits on the first stage of its status's phase: the same
 * rule as currentStage (lib/trades/stage-moves), so the count on a tab is
 * the number of jobs the tab opens. Pure.
 */
import type { Prisma } from "@prisma/client";
import type { JobStatus } from "@/lib/job-status";
import { currentStage, phaseOfStatus } from "./stage-moves";
import type { TradeStage } from "./templates";

/** Every stored status whose phase is this one. */
export function statusesOfPhase(phase: string, all: readonly JobStatus[]): JobStatus[] {
  return all.filter((s) => phaseOfStatus(s) === phase);
}

/** The jobs on one stage, or null when the key is not one of the stages. */
export function stageWhere(stages: readonly TradeStage[], key: string, allStatuses: readonly JobStatus[]): Prisma.JobWhereInput | null {
  const stage = stages.find((s) => s.key === key);
  if (!stage) return null;
  const firstOfPhase = stages.find((s) => s.phase === stage.phase)?.key === stage.key;
  const keys = stages.map((s) => s.key);
  // A cancelled job keeps the stage it stopped at, but sits on no stage tab.
  return {
    status: { not: "CLOSED" },
    OR: [
      { stageKey: stage.key },
      ...(firstOfPhase
        ? [{
            status: { in: statusesOfPhase(stage.phase, allStatuses) },
            OR: [{ stageKey: null }, { stageKey: { notIn: keys } }],
          }]
        : []),
    ],
  };
}

/** How many jobs sit on each stage, from counts by status and stage key. */
export function stageCounts(
  stages: readonly TradeStage[],
  rows: readonly { status: JobStatus; stageKey: string | null; n: number }[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows) {
    if (row.status === "CLOSED") continue;
    const stage = currentStage(stages, { status: row.status, stageKey: row.stageKey });
    if (stage) out.set(stage.key, (out.get(stage.key) ?? 0) + row.n);
  }
  return out;
}

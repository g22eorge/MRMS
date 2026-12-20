/**
 * What a client reads about their job, in the business's trade: the stage's
 * client label (Ready for your fitting) and the trade's words for the item
 * and the work. Repair keeps every word it had: "your repair", "your device"
 * and the portal status words.
 *
 * Pure: shared by messages, the portal and the public status page.
 */
import { portalStatusLabel } from "@/lib/portal/status-label";
import type { JobStatus } from "@/lib/job-status";
import { currentStage } from "./stage-moves";
import type { TradeStage, TradeTemplate } from "./templates";

export type ClientWords = {
  /** The thing the job is about: device, garment, vehicle. */
  item: string;
  items: string;
  /** What the client calls the work: "repair" for repair, "job" otherwise. */
  work: string;
};

export function clientWordsFor(template: Pick<TradeTemplate, "key" | "words">): ClientWords {
  if (template.key === "repair") return { item: "device", items: "devices", work: "repair" };
  return { item: template.words.item, items: template.words.items, work: "job" };
}

/**
 * The status a client reads: the job's stage in the trade's client words,
 * or the portal's status words for repair and for a cancelled job.
 */
export function clientStatusLabel(
  stages: readonly TradeStage[] | null,
  job: { status: JobStatus | string; stageKey?: string | null },
): string {
  if (!stages || stages.length === 0 || job.status === "CLOSED") return portalStatusLabel(job.status);
  const stage = currentStage(stages, { status: job.status as JobStatus, stageKey: job.stageKey ?? null });
  return stage?.clientLabel ?? portalStatusLabel(job.status);
}

/**
 * The steps a client sees on their status page: the trade's stages in its
 * client words, with neighbours that read the same said once (a tailor's
 * cutting and sewing are both "In progress"), and where the job is now.
 */
export function clientStageSteps(
  stages: readonly TradeStage[],
  job: { status: JobStatus | string; stageKey?: string | null },
): { steps: { key: string; label: string }[]; index: number } {
  const steps: { key: string; label: string }[] = [];
  const stepOf = new Map<string, number>();
  for (const stage of stages) {
    const last = steps[steps.length - 1];
    if (!last || last.label !== stage.clientLabel) steps.push({ key: stage.key, label: stage.clientLabel });
    stepOf.set(stage.key, steps.length - 1);
  }
  const here = currentStage(stages, { status: job.status as JobStatus, stageKey: job.stageKey ?? null });
  return { steps, index: here ? stepOf.get(here.key) ?? 0 : 0 };
}

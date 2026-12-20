/**
 * What Ask Duukar is told about a business's trade, so a tailor hears about
 * garments and fittings rather than devices and repairs. Nothing for repair:
 * the assistant's own instructions already speak of repair.
 *
 * Pure. It goes with the figures, not into the cached instructions, which
 * must read the same for every business.
 */
import type { TradeStage, TradeTemplate } from "./templates";

export function copilotTradeBrief(template: TradeTemplate, stages: readonly TradeStage[] | null): string {
  if (template.key === "repair") return "";
  const w = template.words;
  const lines = [
    `What this business does: ${template.name}. A job here is a ${w.item}, worked on by ${w.workers}.`,
    `Speak of jobs, ${w.items} and ${w.workers}, never of repairs, devices or technicians. The fields named repairs.* count these jobs.`,
  ];
  if (stages && stages.length > 0) {
    lines.push(`Its stages, in order: ${stages.map((s) => s.label).join(", ")}.`);
    lines.push("A job's status in the figures is the group its stage sits in, so name the stage where a record gives it.");
  }
  return lines.join("\n");
}

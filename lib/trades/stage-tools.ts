/**
 * The tools a stage carries (trade workspaces): its checklist and whether the
 * client approves it from their status link.
 *
 * A business sets both per stage in Settings > Job stages, so a stage it adds
 * can have them too. Where it has not, the trade's workspace decides, by the
 * stage's code (lib/trades/workspace), which keeps a business that never
 * edited its stages exactly as before.
 *
 * Pure and client safe.
 */
import type { TradeStage } from "./templates";
import type { TradeWorkspace } from "./workspace";

/** Most ticks a stage's checklist holds, and the longest one. */
export const MAX_CHECKLIST_ITEMS = 8;
export const MAX_CHECKLIST_ITEM_LENGTH = 60;

type WorkspaceTools = Pick<TradeWorkspace, "checklists" | "clientApproves"> | null | undefined;

/** A stored checklist (a JSON list of strings) as a clean list, or null when none was saved. */
export function readChecklist(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return cleanChecklist(value.filter((v): v is string => typeof v === "string"));
}

/** Items as typed: trimmed, empty and repeated ones dropped, kept within the limits. */
export function cleanChecklist(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const item = raw.trim().replace(/\s+/g, " ").slice(0, MAX_CHECKLIST_ITEM_LENGTH);
    if (!item || seen.has(item.toLowerCase())) continue;
    seen.add(item.toLowerCase());
    out.push(item);
    if (out.length === MAX_CHECKLIST_ITEMS) break;
  }
  return out;
}

/**
 * The checklist form field as items, split by semicolons or lines: commas stay
 * inside an item ("Permit in hand, if needed").
 */
export function checklistFromText(text: string): string[] {
  return cleanChecklist(text.split(/[;\n]/));
}

/** Items back into the form field. */
export function checklistToText(items: readonly string[]): string {
  return items.join("; ");
}

/** The ticks to complete at a stage. */
export function stageChecklist(stage: TradeStage | undefined, workspace: WorkspaceTools): readonly string[] {
  if (!stage) return [];
  return stage.checklist ?? workspace?.checklists[stage.key] ?? [];
}

/** Whether the client approves this stage from their status link. */
export function stageClientApproves(stage: TradeStage, workspace: WorkspaceTools): boolean {
  return stage.clientApproves ?? workspace?.clientApproves.includes(stage.key) ?? false;
}

/** The codes of the stages the client approves, for approvalStepFor (lib/trades/approval-step). */
export function approvingStageKeys(stages: readonly TradeStage[], workspace: WorkspaceTools): string[] {
  return stages.filter((s) => stageClientApproves(s, workspace)).map((s) => s.key);
}

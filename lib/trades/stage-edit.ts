/**
 * A business's own stage list, from the Settings form: rows in the order
 * given, removed rows dropped, and a code made for each new stage from its
 * name. The codes of existing stages never change, so a job on a stage keeps
 * it after the list is edited.
 *
 * Pure: the page and its tests share it.
 */
import { MAX_STAGES, STAGE_PHASES, type StagePhase, type TradeStage } from "./templates";
import { checklistFromText } from "./stage-tools";

export type StageFormRow = {
  /** Empty for a stage added on the form. */
  key: string;
  label: string;
  clientLabel: string;
  phase: string;
  /** Where the row goes; rows sort by it, then by their place on the form. */
  position: number;
  remove: boolean;
  /** The checklist box as typed, items split by commas or lines. Absent: none kept. */
  checklist?: string;
  /** Whether the client approves this stage from their status link. */
  clientApproves?: boolean;
};

function codeFrom(label: string): string {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
  return base || "stage";
}

export function stagesFromForm(rows: readonly StageFormRow[]): TradeStage[] {
  const kept = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => !row.remove && (row.key || row.label.trim()))
    .sort((a, b) => a.row.position - b.row.position || a.index - b.index)
    .slice(0, MAX_STAGES + 1); // one over, so the limit is reported rather than cut silently

  const used = new Set(kept.map(({ row }) => row.key).filter(Boolean));
  return kept.map(({ row }) => {
    let key = row.key;
    if (!key) {
      const base = codeFrom(row.label);
      key = base;
      for (let n = 2; used.has(key); n += 1) key = `${base}_${n}`;
      used.add(key);
    }
    const label = row.label.trim().slice(0, 40);
    const phase = (STAGE_PHASES as readonly string[]).includes(row.phase) ? (row.phase as StagePhase) : ("" as StagePhase);
    return {
      key,
      label,
      clientLabel: (row.clientLabel.trim() || label).slice(0, 60),
      phase,
      ...(row.checklist !== undefined ? { checklist: checklistFromText(row.checklist) } : {}),
      ...(row.clientApproves !== undefined ? { clientApproves: row.clientApproves } : {}),
    };
  });
}

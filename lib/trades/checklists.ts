/**
 * Stage checklists (trade workspaces): the ticks kept on a job, by stage
 * code, and how many of a stage's items are done.
 *
 * Pure: shared by the job page and its action.
 */

export type StageChecks = Record<string, string[]>;

/** The ticks kept on a job (a JSON column), read safely. */
export function readChecks(saved: unknown): StageChecks {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const out: StageChecks = {};
  for (const [stage, items] of Object.entries(saved as Record<string, unknown>)) {
    if (Array.isArray(items)) out[stage] = items.filter((i): i is string => typeof i === "string");
  }
  return out;
}

/** The ticks after one item is ticked or unticked; each item kept once. */
export function toggleCheck(saved: unknown, stageKey: string, item: string, checked: boolean): StageChecks {
  const checks = readChecks(saved);
  const now = new Set(checks[stageKey] ?? []);
  if (checked) now.add(item);
  else now.delete(item);
  return { ...checks, [stageKey]: [...now] };
}

/** How many of a stage's items are ticked. */
export function checklistProgress(saved: unknown, stageKey: string, items: readonly string[]): { done: number; total: number } {
  const ticked = new Set(readChecks(saved)[stageKey] ?? []);
  return { done: items.filter((i) => ticked.has(i)).length, total: items.length };
}

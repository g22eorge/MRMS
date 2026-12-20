/**
 * Costs a business pays on its client's behalf and passes on at cost (trade
 * workspaces): a clearing agent's duty, taxes and port charges. They are part
 * of the job's bill, printed as their own invoice lines with no VAT, so the
 * VAT falls on the business's own fee alone.
 *
 * Pure: shared by the job page, its action and the invoice lines.
 */
export type PassThroughCost = { label: string; amount: number };

export const MAX_PASS_THROUGH = 8;

/** Saved costs read back: named, positive, at most MAX_PASS_THROUGH. */
export function readPassThrough(saved: unknown): PassThroughCost[] {
  if (!Array.isArray(saved)) return [];
  const out: PassThroughCost[] = [];
  for (const raw of saved) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const label = typeof r.label === "string" ? r.label.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    const amount = typeof r.amount === "number" ? r.amount : Number(r.amount);
    if (label && Number.isFinite(amount) && amount > 0) out.push({ label, amount: Math.round(amount * 100) / 100 });
    if (out.length >= MAX_PASS_THROUGH) break;
  }
  return out;
}

export function passThroughTotal(costs: readonly PassThroughCost[]): number {
  return Math.round(costs.reduce((s, c) => s + c.amount, 0) * 100) / 100;
}

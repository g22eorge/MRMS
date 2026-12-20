/**
 * An insurer's approval kept on a job's booking answers (a garage's insurance
 * job), under a key no intake question uses.
 */
export const INSURER_APPROVAL = "_insurerApproval";

export type InsurerApproval = { insurer: string; reference: string; amount: number | null; at: string; by: string | null };

export function readInsurerApproval(answers: unknown): InsurerApproval | null {
  if (!answers || typeof answers !== "object") return null;
  const v = (answers as Record<string, unknown>)[INSURER_APPROVAL];
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.insurer !== "string" || typeof r.reference !== "string" || typeof r.at !== "string") return null;
  return {
    insurer: r.insurer,
    reference: r.reference,
    amount: typeof r.amount === "number" && Number.isFinite(r.amount) ? r.amount : null,
    at: r.at,
    by: typeof r.by === "string" ? r.by : null,
  };
}

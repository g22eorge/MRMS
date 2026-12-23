/**
 * A job's history with what the repair cost the business taken out, for a
 * person who may not see costs (ADR-016). What the client was billed stays.
 */
const COST_ACTION = /PAYOUT/;
const COST_KEY = /tech(nician)?[_ ]?(fee|bill|cost|paid|payout)|externalTech|externalPaid|payout|cost|margin/i;

export function historyWithoutCosts<T extends { action: string; detail: string | null }>(entries: T[]): T[] {
  return entries
    .filter((entry) => !COST_ACTION.test(entry.action))
    .map((entry) => {
      if (!entry.detail) return entry;
      let parsed: unknown;
      try {
        parsed = JSON.parse(entry.detail);
      } catch {
        // Free text cannot be taken apart, so one that speaks of a cost goes.
        return COST_KEY.test(entry.detail) ? { ...entry, detail: null } : entry;
      }
      return { ...entry, detail: JSON.stringify(strip(parsed)) };
    });
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.filter((item) => typeof item !== "string" || !COST_KEY.test(item)).map(strip);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !COST_KEY.test(key)).map(([key, inner]) => [key, strip(inner)]),
  );
}

import { formatMoney } from "@/lib/currency";

/** What a client owes against what they may owe (ADR-015). Client safe. */
export type CreditPosition = {
  clientName: string;
  limit: number;
  /** Owed before this document, in home currency. */
  owed: number;
  /** What this document would add. */
  adding: number;
  over: number;
};

/** A client's limit and what they owe now, before any new document. */
export type CreditStanding = Pick<CreditPosition, "clientName" | "limit" | "owed">;

/** Null when `adding` keeps the client within the limit. */
export function positionAfter(standing: CreditStanding, adding: number): CreditPosition | null {
  const over = standing.owed + adding - standing.limit;
  return adding > 0 && over > 0.005 ? { ...standing, adding, over } : null;
}

export function creditLimitMessage(position: CreditPosition, currency: string): string {
  const money = (n: number) => formatMoney(n, currency);
  return `${position.clientName} owes ${money(position.owed)} and may owe up to ${money(position.limit)}. This would go ${money(position.over)} over. An administrator can allow it.`;
}

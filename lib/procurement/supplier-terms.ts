/**
 * A supplier's payment terms and tax number (TIN).
 *
 * Terms are whole days, 0 to 365: a bill entered without a due date is due
 * that many days after the day it was issued. The TIN is kept as typed,
 * letters, digits and dashes only, so it prints the way the supplier wrote it.
 */

export const MAX_TERMS_DAYS = 365;

/** Days from a form box: null when blank, an error when not a whole number in range. */
export function readTermsDays(raw: unknown): { days: number | null; error?: string } {
  const text = String(raw ?? "").trim();
  if (!text) return { days: null };
  if (!/^\d+$/.test(text)) return { days: null, error: "Payment terms are a number of days." };
  const days = Number(text);
  if (days > MAX_TERMS_DAYS) return { days: null, error: `Payment terms can be at most ${MAX_TERMS_DAYS} days.` };
  return { days };
}

/** A TIN from a form box: null when blank, an error when it holds other characters. */
export function readTin(raw: unknown): { tin: string | null; error?: string } {
  const text = String(raw ?? "").replace(/\s+/g, "").toUpperCase();
  if (!text) return { tin: null };
  if (!/^[A-Z0-9-]{4,20}$/.test(text)) return { tin: null, error: "A TIN is 4 to 20 letters or digits." };
  return { tin: text };
}

/** The due date a bill takes from its supplier's terms: the issue day plus the terms. */
export function dueDateFromTerms(issuedAt: Date, termsDays: number | null | undefined): Date | null {
  if (termsDays === null || termsDays === undefined || !Number.isFinite(termsDays) || termsDays < 0) return null;
  return new Date(issuedAt.getTime() + termsDays * 24 * 60 * 60 * 1000);
}

/** "Due in 30 days", "Due on receipt", or null with no terms. */
export function termsLabel(termsDays: number | null | undefined): string | null {
  if (termsDays === null || termsDays === undefined) return null;
  if (termsDays === 0) return "Due on receipt";
  return `Due in ${termsDays} day${termsDays === 1 ? "" : "s"}`;
}

/** The day goods were bought, typed as YYYY-MM-DD. Empty is allowed; a day to come is not. */
export function parsePastDate(raw: unknown, now = new Date()): { date: Date | null; error?: string } {
  const value = String(raw ?? "").trim();
  if (!value) return { date: null };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: null, error: "The purchase date is not a date." };
  // A day's grace: today here may still be tomorrow in UTC.
  if (date.getTime() > now.getTime() + 86_400_000) return { date: null, error: "The purchase date cannot be in the future." };
  return { date };
}

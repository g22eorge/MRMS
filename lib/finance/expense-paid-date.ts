/**
 * The "Date paid" a new expense's form means, as a "YYYY-MM-DD" key, or null
 * when the expense is owed.
 *
 * Choosing how it was paid says it was paid, so a method with no date means
 * today. An expense saved that way used to be kept as money owed. No method
 * and no date is still an expense that is owed; a date always wins.
 */
export function expensePaidDateKey(input: {
  /** The payment method after validation; null when none was chosen. */
  method: string | null | undefined;
  /** The "Date paid" box as posted. */
  paidAtRaw: string | null | undefined;
  /** Today in the business's time zone. */
  todayKey: string;
}): string | null {
  const typed = (input.paidAtRaw ?? "").trim();
  if (typed) return typed;
  return input.method ? input.todayKey : null;
}

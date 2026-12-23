import { eatDateKey } from "@/lib/date-eat";
import { FIRST_PAY_MONTH } from "@/lib/payroll/calculate";

/** Pay months are written "2026-12". */

const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const currentPayMonth = (now: Date = new Date(), zone?: string | null) => eatDateKey(now, zone).slice(0, 7);

/** Whether pay can be recorded for this month: from the first rates kept to the month we are in. */
export function isPayMonth(value: string, current: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= FIRST_PAY_MONTH && value <= current;
}

/** "December 2026" */
export function payMonthName(month: string): string {
  const [year, m] = month.split("-");
  return `${NAMES[Number(m) - 1]} ${year}`;
}

export function shiftMonth(month: string, by: number): string {
  const [year, m] = month.split("-").map(Number);
  const at = year * 12 + (m - 1) + by;
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, "0")}`;
}

/** The latest months pay can be recorded for, newest first. */
export function recentPayMonths(current: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => shiftMonth(current, -i)).filter((m) => m >= FIRST_PAY_MONTH);
}

/** Whether someone on the pay list is expected to be paid for a month: there by then, and still signing in if they have an account. */
export function dueForMonth(
  person: { createdAt: Date; stoppedAt: Date | null; user: { isActive: boolean } | null },
  month: string,
  zone?: string | null,
): boolean {
  return !person.stoppedAt && currentPayMonth(person.createdAt, zone) <= month && (person.user?.isActive ?? true);
}

/** PAYE and NSSF are due by the 15th of the month after. Midday Kampala, like other due dates. */
export function payTaxesDueAt(month: string): Date {
  return new Date(`${shiftMonth(month, 1)}-15T12:00:00.000Z`);
}

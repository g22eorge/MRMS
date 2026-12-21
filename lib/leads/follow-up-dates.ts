/**
 * Follow-up dates set many at a time: read from an import file, or spread
 * over working days so a pile of new leads does not all fall due at once.
 *
 * A date is a day key ("2026-12-21"). It is saved as midday in Kampala
 * (09:00 UTC), the same as the row menu's "Follow up on", so it reads as
 * that day in every report.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** The stored moment for a day key: midday in Kampala. */
export function followUpMoment(dayKey: string): Date {
  return new Date(`${dayKey}T09:00:00.000Z`);
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function keyOf(year: number, month: number, day: number): string | null {
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * A date as people type it in a spreadsheet: 2026-12-21, 21/12/2026,
 * 21-12-26, 21 Dec 2026 or Dec 21, 2026. Numbers with slashes are read day
 * first, as Uganda writes them. Anything else is null.
 */
export function parseFollowUpDate(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!t) return null;
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return keyOf(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (m) return keyOf(+m[3], +m[2], +m[1]);
  const monthOf = (word: string) => MONTHS[word.slice(0, 4)] ?? MONTHS[word.slice(0, 3)] ?? 0;
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?[ -]([a-z]+)\.?[ -](\d{2}|\d{4})$/);
  if (m && monthOf(m[2])) return keyOf(+m[3], monthOf(m[2]), +m[1]);
  m = t.match(/^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)? (\d{2}|\d{4})$/);
  if (m && monthOf(m[1])) return keyOf(+m[3], monthOf(m[1]), +m[2]);
  return null;
}

/** Easter Sunday (Gregorian), as a day key. */
function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return keyOf(year, month, day)!;
}

const shift = (key: string, days: number) => new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * Uganda's public holidays with a fixed date, plus Good Friday and Easter
 * Monday. The two Eid holidays move with the moon and are announced each
 * year, so they are not here.
 */
export function ugandaHolidays(year: number): Set<string> {
  const fixed = ["01-01", "01-26", "02-16", "03-08", "05-01", "06-03", "06-09", "10-09", "12-25", "12-26"];
  const easter = easterSunday(year);
  return new Set([...fixed.map((md) => `${year}-${md}`), shift(easter, -2), shift(easter, 1)]);
}

/** Not a Sunday and not a public holiday. */
export function isWorkingDay(dayKey: string): boolean {
  const d = new Date(`${dayKey}T00:00:00Z`);
  if (d.getUTCDay() === 0) return false;
  return !ugandaHolidays(d.getUTCFullYear()).has(dayKey);
}

/** The first working day on or after the key. */
export function nextWorkingDay(dayKey: string): string {
  let key = dayKey;
  for (let i = 0; i < 30 && !isWorkingDay(key); i++) key = shift(key, 1);
  return key;
}

export const MAX_PER_DAY = 50;

/**
 * Give each id a day, in the order given: `perDay` on the first working day
 * from `start`, the next `perDay` on the working day after, and so on.
 */
export function spreadFollowUps(ids: string[], start: string, perDay: number): Array<{ id: string; day: string }> {
  const each = Math.max(1, Math.min(MAX_PER_DAY, Math.floor(perDay)));
  const out: Array<{ id: string; day: string }> = [];
  let day = nextWorkingDay(start);
  ids.forEach((id, i) => {
    if (i > 0 && i % each === 0) day = nextWorkingDay(shift(day, 1));
    out.push({ id, day });
  });
  return out;
}

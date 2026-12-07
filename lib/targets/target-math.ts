/**
 * The arithmetic of targets: share of a target reached, the target for a
 * month or a whole year, and stepping the Targets page from one period to the
 * next. Pure, so each rule can be tested without a database.
 */

/**
 * What was done as a whole percentage of the target, never capped: a target
 * beaten by a third is 133, not 100. Null when there is no target to measure
 * against. A progress bar may stop at full; the number must not.
 */
export function percentOfTarget(actual: number, target: number): number | null {
  if (!(target > 0)) return null;
  return Math.round((actual / target) * 100);
}

/** The width of a progress bar for a percentage: 0 to 100. */
export function barWidthPct(pct: number | null): number {
  return Math.max(0, Math.min(pct ?? 0, 100));
}

// ── Revenue targets for a report period ─────────────────────────────────────

/** The fields of a stored SalesTarget this module reads. */
export type StoredTarget = {
  userId: string | null;
  departmentId?: string | null;
  branchId?: string | null;
  metric: string;
  /** "2026-11" or "2026" on older rows; MONTHLY, ANNUAL... on rows the Targets page writes. */
  period: string;
  /** "2026-11", "2026-Q4" or "2026" on rows the Targets page writes. */
  periodLabel: string | null;
  targetRevenue: number;
  targetValue: number;
};

const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR_KEY = /^\d{4}$/;

/**
 * The stored period keys a report period can match: a month matches itself, a
 * year matches itself and its twelve months. Empty for anything else.
 */
export function targetPeriodKeys(label: string): string[] {
  if (MONTH_KEY.test(label)) return [label];
  if (YEAR_KEY.test(label)) {
    return [label, ...Array.from({ length: 12 }, (_, i) => `${label}-${String(i + 1).padStart(2, "0")}`)];
  }
  return [];
}

/** The month or year a stored revenue target is for, and its amount; null if it is neither. */
function revenueTargetOf(row: StoredTarget): { key: string; amount: number } | null {
  if (MONTH_KEY.test(row.period) || YEAR_KEY.test(row.period)) {
    const amount = row.targetRevenue > 0 ? row.targetRevenue : row.metric === "REVENUE" ? row.targetValue : 0;
    return { key: row.period, amount };
  }
  if (row.metric !== "REVENUE" || !row.periodLabel) return null;
  if (row.period === "MONTHLY" && MONTH_KEY.test(row.periodLabel)) return { key: row.periodLabel, amount: row.targetValue };
  if ((row.period === "ANNUAL" || row.period === "YEARLY") && YEAR_KEY.test(row.periodLabel)) {
    return { key: row.periodLabel, amount: row.targetValue };
  }
  return null;
}

/**
 * The target for a year: the target set for the year itself when there is
 * one, otherwise that year's monthly targets added up. The two are not added
 * together, since a yearly target and twelve monthly ones describe the same
 * money twice.
 */
export function yearTarget(yearly: number, monthly: number[]): number {
  if (yearly > 0) return yearly;
  return monthly.reduce((sum, amount) => sum + amount, 0);
}

/**
 * The revenue target of the whole team and of each person for a report
 * period: "2026-11" for a month, "2026" for a year. Department and branch
 * targets belong to neither and are left out.
 */
export function revenueTargetsForPeriod(rows: StoredTarget[], label: string): { team: number; byUser: Map<string, number> } {
  const isYear = YEAR_KEY.test(label);
  const keys = new Set(targetPeriodKeys(label));
  // Per owner ("" is the team): the yearly amount and the monthly amounts.
  const owners = new Map<string, { own: number; months: number[] }>();
  for (const row of rows) {
    const target = revenueTargetOf(row);
    if (!target || !keys.has(target.key) || !(target.amount > 0)) continue;
    if (!row.userId && (row.departmentId || row.branchId)) continue;
    const owner = owners.get(row.userId ?? "") ?? { own: 0, months: [] };
    if (target.key === label) owner.own += target.amount;
    else owner.months.push(target.amount);
    owners.set(row.userId ?? "", owner);
  }
  const byUser = new Map<string, number>();
  let team = 0;
  for (const [userId, owner] of owners) {
    const amount = isYear ? yearTarget(owner.own, owner.months) : owner.own;
    if (userId === "") team = amount;
    else if (amount > 0) byUser.set(userId, amount);
  }
  return { team, byUser };
}

// ── Periods the Targets page can show ───────────────────────────────────────

/** The periods the Targets page has a tab for. Others may be stored but are not offered. */
export const SHOWN_TARGET_PERIODS = ["MONTHLY", "QUARTERLY", "ANNUAL"] as const;
export type ShownTargetPeriod = (typeof SHOWN_TARGET_PERIODS)[number];

const LABEL_SHAPE: Record<ShownTargetPeriod, RegExp> = {
  MONTHLY: MONTH_KEY,
  QUARTERLY: /^\d{4}-Q[1-4]$/,
  ANNUAL: YEAR_KEY,
};

/** Whether `label` is a period of this kind: "2026-11", "2026-Q4" or "2026". */
export function isTargetPeriodLabel(period: ShownTargetPeriod, label: string | null | undefined): label is string {
  return typeof label === "string" && LABEL_SHAPE[period].test(label);
}

/** The label of the period containing a calendar date (month is 1-12). */
export function targetPeriodLabel(period: ShownTargetPeriod, date: { year: number; month: number }): string {
  if (period === "QUARTERLY") return `${date.year}-Q${Math.ceil(date.month / 3)}`;
  if (period === "ANNUAL") return String(date.year);
  return `${date.year}-${String(date.month).padStart(2, "0")}`;
}

/** The label `steps` periods after `label` (before, when negative). An unreadable label is returned as it is. */
export function shiftTargetPeriodLabel(period: ShownTargetPeriod, label: string, steps: number): string {
  if (!isTargetPeriodLabel(period, label)) return label;
  const year = Number(label.slice(0, 4));
  if (period === "ANNUAL") return String(year + steps);
  // Count months or quarters from year 0, so stepping past December or Q4 carries.
  const perYear = period === "MONTHLY" ? 12 : 4;
  const index = period === "MONTHLY" ? Number(label.slice(5)) - 1 : Number(label.slice(6)) - 1;
  const total = year * perYear + index + steps;
  const nextYear = Math.floor(total / perYear);
  const nextIndex = total - nextYear * perYear;
  return period === "MONTHLY" ? `${nextYear}-${String(nextIndex + 1).padStart(2, "0")}` : `${nextYear}-Q${nextIndex + 1}`;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "December 2026" for "2026-12", "Quarter 4, 2026" for "2026-Q4"; anything else as it is stored. */
export function plainTargetPeriod(label: string): string {
  const month = /^(\d{4})-(\d{2})$/.exec(label);
  if (month && MONTH_NAMES[Number(month[2]) - 1]) return `${MONTH_NAMES[Number(month[2]) - 1]} ${month[1]}`;
  const quarter = /^(\d{4})-Q([1-4])$/.exec(label);
  if (quarter) return `Quarter ${quarter[2]}, ${quarter[1]}`;
  return label;
}

// ── What a target can measure ───────────────────────────────────────────────

/**
 * The measures a new target can be set on: each is worked out from the
 * records (lib/targets/actuals.ts). Customer rating and hours to reply are no
 * longer offered (owner 2026-12-07): nothing records them, so they read 0%
 * for ever.
 */
export const OFFERED_TARGET_METRICS = [
  "REVENUE",
  "JOBS_COMPLETED",
  "LEADS_CONVERTED",
  "QUOTATIONS_SENT",
  "POS_SALES",
  "SALES_COUNT",
] as const;
export type OfferedTargetMetric = (typeof OFFERED_TARGET_METRICS)[number];

/** Who a new target can be for. Departments cannot be created, so are not offered. */
export const OFFERED_TARGET_OWNERS = ["USER", "BRANCH"] as const;
export type OfferedTargetOwner = (typeof OFFERED_TARGET_OWNERS)[number];

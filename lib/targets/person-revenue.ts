import type { DateRange } from "@/lib/date-ranges";
import { loadMoneyReceivedByStaff } from "@/lib/finance/staff-revenue";
import type { Db } from "@/lib/prisma";
import { DEFAULT_ZONE, zonedInstant } from "@/lib/zoned-time";

/**
 * Revenue credited to each person for a period: what their revenue target is
 * measured against, on the Targets pages, the dashboard and Reports. It is
 * money received, by the one rule in lib/finance/staff-revenue.ts (owner
 * decision 2026-12-07): repairs when the client pays, till sales when paid,
 * other invoices for their salesperson, refunds taken off. Home currency.
 */

export type PersonRevenue = { name: string; repair: number; pos: number; invoice: number; total: number };

export type RevenueByPerson = {
  people: Map<string, PersonRevenue>;
  /** Everything in the period, including money that names nobody. */
  total: number;
};

export async function loadRevenueByPerson(params: {
  orgId: string;
  baseCurrency: string;
  range: DateRange;
  branchId?: string;
  db?: Db;
}): Promise<RevenueByPerson> {
  const money = await loadMoneyReceivedByStaff(params);
  const people = new Map<string, PersonRevenue>();
  for (const row of money.staff) {
    people.set(row.userId, { name: row.name, repair: row.repairs, pos: row.pos, invoice: row.otherInvoices, total: row.total });
  }
  return { people, total: money.total };
}

/**
 * The dates a Targets page period covers: "2026-11", "2026-Q4" or "2026", in
 * the business's time zone. Null for a label of any other shape.
 */
export function targetPeriodRange(label: string, zone: string = DEFAULT_ZONE): DateRange | null {
  const span = (year: number, firstMonth: number, months: number): DateRange => ({
    start: zonedInstant(year, firstMonth, 1, 0, 0, 0, 0, zone),
    end: new Date(zonedInstant(year, firstMonth + months, 1, 0, 0, 0, 0, zone).getTime() - 1),
  });
  const month = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(label);
  if (month) return span(Number(month[1]), Number(month[2]), 1);
  const quarter = /^(\d{4})-Q([1-4])$/.exec(label);
  if (quarter) return span(Number(quarter[1]), (Number(quarter[2]) - 1) * 3 + 1, 3);
  const year = /^(\d{4})$/.exec(label);
  if (year) return span(Number(year[1]), 1, 12);
  return null;
}

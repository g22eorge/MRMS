import { PaymentKind } from "@prisma/client";

import { getClientBill } from "@/lib/billing";
import { roundMoney, toBaseAmount } from "@/lib/currency";
import type { DateRange } from "@/lib/date-ranges";
import { prisma, type Db } from "@/lib/prisma";
import { DEFAULT_ZONE, zonedInstant } from "@/lib/zoned-time";

/**
 * Revenue credited to each person for a period: what their revenue target is
 * measured against, on the Targets page and in Reports.
 *
 * - A repair counts for whoever booked the job, when it is completed, at its
 *   bill (as Reports has always counted it).
 * - A POS sale counts for whoever rang it up, when it is paid.
 * - An invoice counts for its salesperson (its creator on invoices raised
 *   before there was one), as money is received on it: part payments in the
 *   month they arrive, refunds taken off. A repair job's invoice is left out,
 *   since the job itself already counts.
 *
 * Amounts are in the business's home currency.
 */

export type PersonRevenue = { name: string; repair: number; pos: number; invoice: number; total: number };

export type RevenueByPerson = {
  people: Map<string, PersonRevenue>;
  /** Everything in the period, including records that name nobody. */
  total: number;
};

export async function loadRevenueByPerson(params: {
  orgId: string;
  baseCurrency: string;
  range: DateRange;
  branchId?: string;
  db?: Db;
}): Promise<RevenueByPerson> {
  const { orgId, baseCurrency, range } = params;
  const db = params.db ?? prisma;
  const branch = params.branchId ? { branchId: params.branchId } : {};
  const within = { gte: range.start, lte: range.end };

  const [jobs, sales, payments] = await Promise.all([
    db.job.findMany({
      where: { orgId, ...branch, status: "COMPLETED", completedAt: within },
      select: { clientBill: true, createdById: true },
    }),
    db.sale.findMany({
      where: { orgId, ...branch, status: "PAID", paidAt: within },
      select: { totalAmount: true, currency: true, exchangeRateToBase: true, createdById: true },
    }),
    db.payment.findMany({
      where: { orgId, receivedAt: within, invoiceId: { not: null }, invoice: { jobId: null, ...branch } },
      select: {
        amount: true, kind: true, currency: true, exchangeRateToBase: true,
        invoice: { select: { salesPersonId: true, createdById: true } },
      },
    }),
  ]);

  const amounts = new Map<string, { repair: number; pos: number; invoice: number }>();
  let total = 0;
  const add = (userId: string | null | undefined, key: "repair" | "pos" | "invoice", amount: number) => {
    total += amount;
    if (!userId) return;
    const row = amounts.get(userId) ?? { repair: 0, pos: 0, invoice: 0 };
    row[key] += amount;
    amounts.set(userId, row);
  };

  for (const job of jobs) add(job.createdById, "repair", getClientBill(job) ?? 0);
  for (const sale of sales) {
    add(sale.createdById, "pos", toBaseAmount({ amount: sale.totalAmount, currency: sale.currency, baseCurrency, exchangeRateToBase: sale.exchangeRateToBase }));
  }
  for (const p of payments) {
    const base = toBaseAmount({ amount: p.amount, currency: p.currency, baseCurrency, exchangeRateToBase: p.exchangeRateToBase });
    const seller = p.invoice?.salesPersonId ?? p.invoice?.createdById;
    add(seller, "invoice", p.kind === PaymentKind.REFUND ? -base : base);
  }

  const users = amounts.size
    ? await db.user.findMany({ where: { orgId, id: { in: [...amounts.keys()] } }, select: { id: true, name: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.name]));

  const people = new Map<string, PersonRevenue>();
  for (const [userId, row] of amounts) {
    const repair = roundMoney(row.repair, baseCurrency);
    const pos = roundMoney(row.pos, baseCurrency);
    const invoice = roundMoney(row.invoice, baseCurrency);
    people.set(userId, { name: names.get(userId) ?? "Former staff", repair, pos, invoice, total: roundMoney(repair + pos + invoice, baseCurrency) });
  }
  return { people, total: roundMoney(total, baseCurrency) };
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

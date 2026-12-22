import { postJournalEntry } from "@/lib/accounting/post";
import { booksLockedThrough } from "@/lib/accounting/period-lock";
import { loadStockBooks, openStockBooks, STOCK } from "@/lib/accounting/stock-books";
import { currencyDecimals, roundMoney } from "@/lib/currency";
import { eatDateKey, eatDayStart } from "@/lib/date-eat";
import { loadCostOfGoodsEvents } from "@/lib/finance/period-figures";
import { prisma } from "@/lib/prisma";
import { zoneOrDefault } from "@/lib/zoned-time";

/**
 * Cost of sales in the books, by day (ADR-014).
 *
 * Once the stock books have started, each day's cost of goods sold is one
 * entry, `cogs:<YYYY-MM-DD>`: Dr 5000 Cost of sales, Cr 1200 Stock. The figure
 * comes from `loadCostOfGoodsEvents`, the same events as the profit headline,
 * so the ledger and the headline count the same cost on the same day.
 *
 * Run daily (/api/cron/books). Each run looks at every day since the start
 * (up to a year back) up to yesterday, and when a day's figure has moved (a
 * payment recorded late, goods returned) posts the difference under
 * `cogs:<day>:adj:<n>`. A day in closed books is left as it is.
 */

const COST_OF_SALES = "5000";
const LOOK_BACK_DAYS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

export const costOfSalesReference = (dayKey: string) => `cogs:${dayKey}`;

/** Who the system's own entries are written by: the business's first administrator. */
async function systemAuthor(orgId: string): Promise<string | null> {
  const admin = await prisma.user.findFirst({
    where: { orgId, role: "ADMIN" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return admin?.id ?? null;
}

/** The day keys from `fromKey` to `toKey`, inclusive, in the business's calendar. */
function dayKeys(fromKey: string, toKey: string, zone: string): string[] {
  const keys: string[] = [];
  let at = eatDayStart(fromKey, zone);
  const end = eatDayStart(toKey, zone);
  if (!at || !end) return keys;
  while (at.getTime() <= end.getTime()) {
    const key = eatDateKey(at, zone);
    if (keys[keys.length - 1] !== key) keys.push(key);
    // Midday of the next day, then back to its start: safe across a clock change.
    at = eatDayStart(eatDateKey(new Date(at.getTime() + DAY_MS + 12 * 60 * 60 * 1000), zone), zone)!;
  }
  return keys;
}

export type CostOfSalesRun = { opened: boolean; days: number; posted: number; skippedClosed: number };

/** Bring one business's cost of sales entries up to date. Safe to run again. */
export async function syncCostOfSalesBooks(orgId: string, now: Date = new Date()): Promise<CostOfSalesRun> {
  const run: CostOfSalesRun = { opened: false, days: 0, posted: 0, skippedClosed: 0 };
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { timezone: true } });
  const books = await loadStockBooks(prisma, orgId);
  if (!books.from || books.from.getTime() > now.getTime()) return run;
  const userId = await systemAuthor(orgId);
  if (!userId) return run;
  const zone = zoneOrDefault(org?.timezone);

  if (!books.openedAt) {
    run.opened = await prisma.$transaction((tx) => openStockBooks(tx, { orgId, userId, now }));
  }

  const todayKey = eatDateKey(now, zone);
  const yesterdayKey = eatDateKey(new Date(eatDayStart(todayKey, zone)!.getTime() - DAY_MS / 2), zone);
  const startKey = eatDateKey(books.from, zone);
  const earliestKey = eatDateKey(new Date(now.getTime() - LOOK_BACK_DAYS * DAY_MS), zone);
  const fromKey = startKey > earliestKey ? startKey : earliestKey;
  if (fromKey > yesterdayKey) return run;

  const rangeStart = eatDayStart(fromKey, zone)!;
  const rangeEnd = new Date(eatDayStart(todayKey, zone)!.getTime() - 1);
  // Events before the start belong to the cash-basis months.
  const from = rangeStart.getTime() < books.from.getTime() ? books.from : rangeStart;

  const [events, entries, locked] = await Promise.all([
    loadCostOfGoodsEvents(orgId, { start: from, end: rangeEnd }),
    prisma.journalEntry.findMany({
      where: { orgId, reference: { startsWith: "cogs:" }, date: { gte: rangeStart, lte: rangeEnd } },
      select: { reference: true, lines: { where: { account: { code: COST_OF_SALES } }, select: { debit: true, credit: true } } },
    }),
    booksLockedThrough(prisma, orgId),
  ]);

  const target = new Map<string, number>();
  for (const event of events) {
    const key = eatDateKey(event.at, zone);
    target.set(key, (target.get(key) ?? 0) + event.cost);
  }
  // What each day already holds, reversals included.
  const held = new Map<string, number>();
  const adjustments = new Map<string, number>();
  for (const entry of entries) {
    const key = entry.reference?.slice("cogs:".length, "cogs:".length + 10);
    if (!key) continue;
    const net = entry.lines.reduce((s, l) => s + l.debit - l.credit, 0);
    held.set(key, (held.get(key) ?? 0) + net);
    if (entry.reference?.includes(":adj:")) adjustments.set(key, (adjustments.get(key) ?? 0) + 1);
  }

  const tolerance = 10 ** -currencyDecimals(books.baseCurrency) / 2;
  for (const key of dayKeys(fromKey, yesterdayKey, zone)) {
    run.days += 1;
    const difference = roundMoney((target.get(key) ?? 0) - (held.get(key) ?? 0), books.baseCurrency);
    if (Math.abs(difference) <= tolerance) continue;
    const date = new Date(eatDayStart(key, zone)!.getTime() + 12 * 60 * 60 * 1000);
    if (locked && date.getTime() <= locked.getTime()) {
      run.skippedClosed += 1;
      continue;
    }
    const base = costOfSalesReference(key);
    const reference = held.has(key) ? `${base}:adj:${(adjustments.get(key) ?? 0) + 1}` : base;
    const lines = difference > 0
      ? [{ code: COST_OF_SALES, debit: difference, memo: "Cost of goods sold" }, { code: STOCK, credit: difference, memo: "Stock sold" }]
      : [{ code: STOCK, debit: -difference, memo: "Stock back from returns" }, { code: COST_OF_SALES, credit: -difference, memo: "Cost of goods returned" }];
    const entry = await prisma.$transaction((tx) =>
      postJournalEntry(tx, { orgId, userId, date, description: `Cost of goods sold on ${key}`, reference, lines }),
    );
    if (entry) run.posted += 1;
  }
  return run;
}

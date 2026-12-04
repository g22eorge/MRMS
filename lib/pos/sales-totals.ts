import { rowToBase } from "@/lib/currency";

/**
 * The figures above the POS list. They count sales by the day the sale was
 * made, the same way the list's Today and This month filters do, so a card and
 * the rows it filters to always agree. Money received is a separate figure: a
 * payment taken today for last week's sale is not one of today's sales.
 */
export type PosSaleRow = {
  createdAt: Date;
  status: string;
  totalAmount: number;
  currency?: string | null;
  exchangeRateToBase?: number | null;
};

export function posSalesTotals(sales: PosSaleRow[], range: { todayStart: Date; monthStart: Date }, baseCurrency: string) {
  let today = 0;
  let month = 0;
  let monthCount = 0;
  for (const sale of sales) {
    if (sale.status === "VOID" || sale.createdAt < range.monthStart) continue;
    const value = rowToBase({ amount: sale.totalAmount, currency: sale.currency, exchangeRateToBase: sale.exchangeRateToBase }, baseCurrency);
    month += value;
    if (value > 0) monthCount += 1;
    if (sale.createdAt >= range.todayStart) today += value;
  }
  return { today, month, monthCount, average: monthCount > 0 ? month / monthCount : 0 };
}

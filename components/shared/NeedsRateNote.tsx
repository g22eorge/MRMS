import { needsExchangeRate } from "@/lib/currency";

/**
 * A small line under an amount that is in another currency with no exchange
 * rate. Such a record counts as zero in every total until it is given one
 * (Settings, Currencies).
 */
export function NeedsRateNote({
  row,
  baseCurrency,
}: {
  row: { currency?: string | null; exchangeRateToBase?: number | null };
  baseCurrency: string;
}) {
  if (!needsExchangeRate(row, baseCurrency)) return null;
  return <span className="block whitespace-nowrap text-[0.6875rem] font-medium text-amber-700 dark:text-amber-400">Needs a rate</span>;
}

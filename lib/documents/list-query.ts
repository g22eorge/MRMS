/**
 * Links for a document list's tabs and dropdowns. Every link keeps the other
 * choices (search, tab, date range, branch) and leaves out the defaults, so
 * a list reads `?status=x` rather than `?status=x&period=all&q=`.
 *
 * Built through URLSearchParams, never string joining: a search for
 * "Sam & Co" put a bare & in the link, which dropped the rest of it.
 */
import { DOCUMENT_PERIOD_OPTIONS_SHORT, type DocumentPeriodKey } from "@/lib/documents/period-filters";

export type ListQuery = Record<string, string | null | undefined>;

export function listHref(basePath: string, current: ListQuery, change: ListQuery = {}): string {
  const merged = { ...current, ...change };
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(merged)) {
    if (value && value !== "all") params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

/** The date-range dropdown every document list offers. */
export function periodFilter(
  basePath: string,
  current: ListQuery,
  active: string,
  choices: { key: DocumentPeriodKey; label: string }[] = DOCUMENT_PERIOD_OPTIONS_SHORT,
) {
  return {
    label: "Date",
    active,
    options: choices.map((o) => ({
      key: o.key,
      label: o.label,
      href: listHref(basePath, current, { period: o.key }),
    })),
  };
}

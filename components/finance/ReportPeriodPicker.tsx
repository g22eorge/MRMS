import { StatusSelect } from "@/components/shared/StatusFilter";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/**
 * A report's month and year, as dropdowns that apply on choosing, like the
 * dropdowns above every list. The address keeps the report's other choices
 * (`keep`: period mode, branch).
 */
export function ReportPeriodPicker({
  path,
  month,
  year,
  years,
  keep = {},
}: {
  path: string;
  month: number;
  year: number;
  /** Years offered, newest first or oldest first as the report likes. */
  years: number[];
  keep?: Record<string, string | null | undefined>;
}) {
  const href = (change: { month?: number; year?: number }) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(keep)) if (v) p.set(k, v);
    p.set("month", String(change.month ?? month));
    p.set("year", String(change.year ?? year));
    return `${path}?${p.toString()}`;
  };
  const selectClass = "!h-9 text-[0.8125rem] font-medium max-sm:!h-10";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StatusSelect
        label="Month"
        active={String(month)}
        options={MONTH_NAMES.map((name, i) => ({ key: String(i + 1), label: name, href: href({ month: i + 1 }) }))}
        className={selectClass}
      />
      <StatusSelect
        label="Year"
        active={String(year)}
        options={years.map((y) => ({ key: String(y), label: String(y), href: href({ year: y }) }))}
        className={selectClass}
      />
    </div>
  );
}

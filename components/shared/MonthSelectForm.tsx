"use client";

import { useMemo, useRef } from "react";

type MonthOption = {
  value: string;
  label: string;
};

export function MonthSelectForm({
  name = "month",
  value,
  options,
  hiddenFields,
  className,
  selectClassName,
}: {
  name?: string;
  value: string;
  options: MonthOption[];
  hiddenFields?: Record<string, string>;
  className?: string;
  selectClassName?: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);

  const currentIndex = useMemo(
    () => options.findIndex((option) => option.value === value),
    [options, value],
  );
  // How far back the list goes, as a tooltip: a line of text under the select
  // made this control taller than the buttons beside it, and the list itself
  // already shows the range.
  const oldest = options.length > 1 ? options[options.length - 1] : null;

  function submitMonth(nextValue: string) {
    if (!selectRef.current) return;
    selectRef.current.value = nextValue;
    formRef.current?.requestSubmit();
  }

  return (
    <form ref={formRef} className={className}>
      {hiddenFields
        ? Object.entries(hiddenFields).map(([fieldName, fieldValue]) => (
            <input key={fieldName} type="hidden" name={fieldName} value={fieldValue} />
          ))
        : null}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (currentIndex < 0 || currentIndex >= options.length - 1) return;
            submitMonth(options[currentIndex + 1].value);
          }}
          disabled={currentIndex < 0 || currentIndex >= options.length - 1}
          className="btn-premium-secondary inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg !p-0 text-xs disabled:opacity-40 max-sm:h-10 max-sm:w-10"
          aria-label="Previous month"
          title="Previous month"
        >
          ←
        </button>
        <select
          ref={selectRef}
          name={name}
          aria-label={name === "year" ? "Year" : "Month"}
          title={oldest ? `You can look back to ${oldest.label}` : undefined}
          defaultValue={value}
          onChange={() => formRef.current?.requestSubmit()}
          className={selectClassName ?? "h-9 min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 text-[0.8125rem] max-sm:h-10 max-sm:flex-1 font-medium text-[var(--ink)] outline-none focus:border-[var(--accent)]/50"}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            if (currentIndex <= 0) return;
            submitMonth(options[currentIndex - 1].value);
          }}
          disabled={currentIndex <= 0}
          className="btn-premium-secondary inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg !p-0 text-xs disabled:opacity-40 max-sm:h-10 max-sm:w-10"
          aria-label="Next month"
          title="Next month"
        >
          →
        </button>
      </div>
      <noscript>
        <button className="btn-premium-secondary ml-2 rounded-lg px-3 py-1 text-sm">Go</button>
      </noscript>
    </form>
  );
}

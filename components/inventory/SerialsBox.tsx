"use client";

import { useEffect, useId, useState } from "react";

import { ScanButton } from "@/components/inventory/ScanButton";
import { cleanSerial, parseSerials } from "@/lib/inventory/serial-text";

/**
 * Serial numbers for the units on one line: scanned or typed, one a line. With
 * `from`, the ones in stock there are offered to tap.
 */
export function SerialsBox({
  name,
  units,
  from,
  value,
  onChange,
  label = "Serial numbers",
  labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]",
  inputClass,
}: {
  name?: string;
  /** How many units the line has. */
  units: number;
  from?: { partId: string; locationId?: string | null };
  /** What was chosen before, for a line being edited. */
  value?: string[];
  onChange?: (serials: string[]) => void;
  label?: string;
  labelClass?: string;
  inputClass: string;
}) {
  const id = useId();
  const [text, setText] = useState((value ?? []).join("\n"));
  const [loaded, setLoaded] = useState<{ key: string; serials: string[] } | null>(null);
  const partId = from?.partId ?? "";
  const locationId = from?.locationId ?? "";
  const key = `${partId}:${locationId}`;

  useEffect(() => {
    if (!partId) return;
    let live = true;
    fetch(`/api/inventory/serials?${new URLSearchParams({ partId, locationId })}`)
      .then((res) => (res.ok ? res.json() : { serials: [] }))
      .then((data: { serials: string[] }) => live && setLoaded({ key, serials: data.serials }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [partId, locationId, key]);

  const chosen = parseSerials(text);
  const offered = (loaded?.key === key ? loaded.serials : []).filter((s) => !chosen.includes(s));
  const set = (next: string) => {
    setText(next);
    onChange?.(parseSerials(next));
  };
  const add = (serial: string) => set([...chosen, cleanSerial(serial)].join("\n"));

  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className={labelClass}>{label}</label>
        <span className={`text-[0.75rem] tabular-nums ${chosen.length > units ? "font-medium text-[var(--dc-crit)]" : "text-[var(--ink-muted)]"}`} aria-live="polite">
          {chosen.length} of {units}
        </span>
      </div>
      <div className="flex items-stretch gap-1.5">
        <textarea
          id={id}
          name={name}
          value={text}
          onChange={(event) => set(event.target.value)}
          rows={Math.min(6, Math.max(2, Math.ceil(units)))}
          autoComplete="off"
          spellCheck={false}
          className={`mono !h-auto min-w-0 flex-1 resize-y !py-1.5 ${inputClass}`}
        />
        <ScanButton onCode={add} />
      </div>
      {offered.length && chosen.length < units ? (
        <div className="mt-1.5 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto" role="group" aria-label="In stock">
          {offered.slice(0, 60).map((serial) => (
            <button
              key={serial}
              type="button"
              onClick={() => add(serial)}
              className="mono rounded-md border border-[var(--line)] bg-[var(--panel-strong)] !px-2 !py-1 !text-[0.75rem] text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
            >
              {serial}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

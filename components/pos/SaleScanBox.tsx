"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { ScanButton } from "@/components/inventory/ScanButton";
import { formatMoney } from "@/lib/currency";
import type { FoundItem } from "@/lib/inventory/find-items";

/**
 * The fast way onto a sale: scan a barcode or serial number, or type part of a
 * name and tap the item. Each scan adds one and leaves the box ready for the
 * next.
 */
export function SaleScanBox({ saleId, currency, action, fieldClass, autoFocus }: {
  saleId: string;
  currency: string;
  action: (formData: FormData) => Promise<void>;
  fieldClass: string;
  autoFocus: boolean;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ query: string; items: FoundItem[] } | null>(null);
  const [pending, startTransition] = useTransition();
  const box = useRef<HTMLInputElement>(null);
  const query = text.trim();

  useEffect(() => {
    if (query.length < 2) return;
    const wait = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/inventory/find?${new URLSearchParams({ saleId, q: query })}`, { signal: wait.signal })
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("search failed"))))
        .then((data: { items: FoundItem[] }) => setFound({ query, items: data.items }))
        .catch(() => undefined);
    }, 200);
    return () => {
      clearTimeout(timer);
      wait.abort();
    };
  }, [query, saleId]);

  function add(fields: { code?: string; partId?: string }) {
    const data = new FormData();
    data.set("saleId", saleId);
    if (fields.partId) data.set("partId", fields.partId);
    if (fields.code) data.set("code", fields.code);
    setText("");
    setFound(null);
    startTransition(async () => {
      await action(data);
      box.current?.focus();
    });
  }

  const items = found && found.query === query ? found.items : null;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (query) add({ code: query });
      }}
      className="border-b border-[var(--line)] p-3"
    >
      <label htmlFor="sale-scan" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Scan or find an item</label>
      <div className="flex items-stretch gap-1.5">
        <input
          ref={box}
          id="sale-scan"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Barcode, serial number or name"
          autoComplete="off"
          autoFocus={autoFocus}
          enterKeyHint="done"
          aria-busy={pending || undefined}
          className={`${fieldClass} flex-1`}
        />
        <ScanButton onCode={(code) => add({ code })} />
      </div>
      {items ? (
        <ul className="mt-2 max-h-72 divide-y divide-[var(--line)] overflow-y-auto rounded-lg border border-[var(--line)]">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => add({ partId: item.id })}
                className="flex w-full items-baseline justify-between gap-3 !px-3 !py-2 text-left transition hover:bg-[var(--panel-strong)]"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[0.8125rem] font-semibold text-[var(--ink)]">{item.name}</span>
                  <span className="block text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{item.here > 0 ? `${item.here} in stock` : "None in stock"}</span>
                </span>
                <span className="shrink-0 text-[0.8125rem] tabular-nums text-[var(--ink)]">{item.price != null ? formatMoney(item.price, currency) : "No price"}</span>
              </button>
            </li>
          ))}
          {items.length === 0 ? <li className="px-3 py-2 text-[0.8125rem] text-[var(--ink-muted)]">Nothing matches.</li> : null}
        </ul>
      ) : null}
    </form>
  );
}

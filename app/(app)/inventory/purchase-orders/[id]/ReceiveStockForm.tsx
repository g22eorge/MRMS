"use client";

import { useState, useTransition } from "react";
import { SerialsBox } from "@/components/inventory/SerialsBox";
import { DataTable } from "@/components/ui/DataTable";
import { receiveStockAction } from "../actions";

type Item = {
  id: string; description: string; qtyOrdered: number; qtyReceived: number;
  trackSerials?: boolean;
  /** Stock units in one of what is ordered: 12 for a box of 12. */
  unitsEach?: number;
};
type Location = { id: string; name: string; code: string | null };

export function ReceiveStockForm({ poId, items, locations }: { poId: string; items: Item[]; locations: Location[] }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [locationId, setLocationId] = useState(locations[0]?.id ?? "");
  // Pre-fill each line to its full ordered quantity so the common case —
  // "everything arrived" — is a single confirm. Short lines get adjusted down.
  const [quantities, setQuantities] = useState<Record<string, number>>(
    Object.fromEntries(items.map((i) => [i.id, i.qtyOrdered])),
  );

  const [serials, setSerials] = useState<Record<string, string[]>>({});
  const arriving = (item: Item) => Math.max(0, (quantities[item.id] ?? item.qtyOrdered) - item.qtyReceived) * (item.unitsEach ?? 1);
  const withSerials = items.filter((item) => item.trackSerials && arriving(item) > 0);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const fd = new FormData();
    fd.set("poId", poId);
    fd.set("locationId", locationId);
    for (const [id, qty] of Object.entries(quantities)) {
      fd.set(`qtyReceived_${id}`, String(qty));
    }
    for (const item of withSerials) fd.set(`serials_${item.id}`, (serials[item.id] ?? []).join("\n"));
    startTransition(async () => {
      const result = await receiveStockAction(fd);
      if (result.error) { setError(result.error); return; }
      setSaved(true);
      setSerials({});
    });
  }

  const arrivedInput = (item: Item) => (
    <input
      type="number"
      aria-label={`Arrived in all, ${item.description}`}
      min={0}
      max={item.qtyOrdered}
      value={quantities[item.id] ?? item.qtyOrdered}
      onChange={(e) =>
        setQuantities((prev) => ({
          ...prev,
          [item.id]: Math.min(item.qtyOrdered, parseInt(e.target.value, 10) || 0),
        }))
      }
      className="w-24 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-2 py-1 text-right tabular-nums text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15"
    />
  );

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
      <div className="border-b border-[var(--line)] px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)]">Receive stock</div>
      <form onSubmit={handleSubmit}>
        <div className="space-y-2 p-4">
          <div className="sm:max-w-xs">
            <label htmlFor="po-receive-location" className="mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]">Where it is going</label>
            <select
              id="po-receive-location"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              required
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15"
            >
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}{location.code ? ` (${location.code})` : ""}
                </option>
              ))}
            </select>
          </div>
          <p className="text-[0.75rem] text-[var(--ink-muted)]">Each box starts at the full amount ordered. Lower any that came short.</p>
        </div>
        <div className="border-t border-[var(--line)]">
          <DataTable
            frameless
            dense
            rows={items}
            getRowKey={(item) => item.id}
            empty="Nothing on this order to receive."
            columns={[
              {
                key: "item",
                header: "Item",
                className: "font-medium text-[var(--ink)]",
                cell: (item) => item.description,
              },
              {
                key: "ordered",
                header: "Ordered",
                align: "right",
                headerClassName: "w-24",
                className: "tabular-nums text-[var(--ink-muted)]",
                cell: (item) => item.qtyOrdered,
              },
              {
                key: "current",
                header: "Arrived before",
                align: "right",
                headerClassName: "w-32",
                className: "tabular-nums text-[var(--ink-muted)]",
                cell: (item) => item.qtyReceived,
              },
              {
                key: "new",
                header: "Arrived in all",
                align: "right",
                headerClassName: "w-32",
                cell: (item) => arrivedInput(item),
              },
            ]}
            renderMobileCard={(item) => (
              <div className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--ink)] [overflow-wrap:anywhere]">{item.description}</p>
                  <p className="mt-0.5 text-[0.75rem] tabular-nums text-[var(--ink-muted)]">{item.qtyOrdered} ordered, {item.qtyReceived} arrived before</p>
                </div>
                {arrivedInput(item)}
              </div>
            )}
          />
        </div>

        {withSerials.length ? (
          <div className="grid gap-4 border-t border-[var(--line)] p-4 sm:grid-cols-2">
            {withSerials.map((item) => (
              <SerialsBox
                key={`${item.id}-${item.qtyReceived}`}
                units={arriving(item)}
                label={`Serial numbers, ${item.description}`}
                value={serials[item.id]}
                onChange={(next) => setSerials((prev) => ({ ...prev, [item.id]: next }))}
                inputClass="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15"
              />
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--line)] px-4 py-3">
          <button
            type="submit"
            disabled={pending || !locationId}
            className="btn-premium rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            {pending ? "Receiving..." : "Receive stock"}
          </button>
          {error && <p className="text-xs font-semibold text-red-600 dark:text-red-400">{error}</p>}
          {saved && <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Stock received.</p>}
        </div>
      </form>
    </div>
  );
}

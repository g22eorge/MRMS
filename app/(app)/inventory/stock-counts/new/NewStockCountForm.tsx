"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { LineItemsPanel, PartSelect, lineItemInputClass } from "@/components/forms";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { useLineItemsState } from "@/hooks/useLineItemsState";
import { createStockCountAction } from "../actions";
import { quickCreateStockLocationAction } from "@/app/(app)/inventory/locations/actions";
import { eatDateKey } from "@/lib/date-eat";

type Location = { id: string; name: string; code: string | null };
type Part = { id: string; sku: string; name: string; qty: number };
type LineData = { partId: string; countedQty: number; note: string };

export function NewStockCountForm({ locations, parts, systemByLocation }: {
  locations: Location[];
  parts: Part[];
  /** Per location, the quantity the system expects of each part there. */
  systemByLocation: Record<string, Record<string, number>>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [locationList, setLocationList] = useState(locations);
  const [locationId, setLocationId] = useState(locations.length === 1 ? locations[0].id : "");
  const [addingLocation, setAddingLocation] = useState(false);
  const [newLocationName, setNewLocationName] = useState("");

  function handleAddLocation() {
    const name = newLocationName.trim();
    if (name.length < 2) { setError("Type a name for the location, at least 2 letters"); return; }
    setError(null);
    startTransition(async () => {
      const res = await quickCreateStockLocationAction(name);
      if (res.error || !res.id) { setError(res.error ?? "Could not add the location"); return; }
      const created = { id: res.id, name: res.name ?? name, code: null };
      setLocationList((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setLocationId(created.id);
      setNewLocationName("");
      setAddingLocation(false);
    });
  }

  const { lines, addLine, removeLine, updateLine, replaceLines, appendToFormData } = useLineItemsState<LineData>(() => ({
    partId: "",
    countedQty: 0,
    note: "",
  }));

  // The figure the server measures the count against (it recomputes it on
  // save): the stock at the chosen location. A location added on this page
  // holds nothing yet.
  function systemQtyAt(atLocationId: string, partId: string): number {
    if (!partId || !atLocationId) return 0;
    return systemByLocation[atLocationId]?.[partId] ?? 0;
  }
  const systemQty = (partId: string) => systemQtyAt(locationId, partId);

  // A counted figure still at its pre-filled value follows the location; one
  // the user typed is kept.
  function changeLocation(next: string) {
    for (const line of lines) {
      if (line.partId && line.countedQty === systemQty(line.partId)) {
        updateLine(line.key, { countedQty: systemQtyAt(next, line.partId) });
      }
    }
    setLocationId(next);
  }

  // One line for every item the location holds, each starting at what the
  // system expects; lines already filled in are kept as they are.
  function countEverything() {
    const kept = lines.filter((line) => line.partId).map(({ key: _key, ...line }) => line);
    const have = new Set(kept.map((line) => line.partId));
    const held = parts
      .filter((part) => !have.has(part.id) && systemQty(part.id) > 0)
      .map((part) => ({ partId: part.id, countedQty: systemQty(part.id), note: "" }));
    if (kept.length + held.length > 0) replaceLines([...kept, ...held]);
  }

  function selectPart(key: number, partId: string) {
    updateLine(key, { partId, countedQty: systemQty(partId) });
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    appendToFormData(fd, "items", ({ partId, countedQty, note }) => ({
      partId,
      systemQty: systemQty(partId),
      countedQty,
      note,
    }));
    startTransition(async () => {
      const result = await createStockCountAction(fd);
      if (result.error) { setError(result.error); return; }
      router.push(`/inventory/stock-counts/${result.id}`);
    });
  }

  const field =
    "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
  const label = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label htmlFor="count-location" className={label}>Location<span className="text-red-600 dark:text-red-400" aria-hidden="true"> *</span></label>
              <button type="button" onClick={() => { setAddingLocation((v) => !v); setError(null); }} className="text-[0.75rem] font-semibold text-[var(--accent)] hover:underline">
                {addingLocation ? "Cancel" : "Add a location"}
              </button>
            </div>
            <select id="count-location" name="locationId" required value={locationId} onChange={(e) => changeLocation(e.target.value)} className={field}>
              <option value="">{locationList.length ? "Choose a location" : "No locations yet. Add one"}</option>
              {locationList.map((location) => <option key={location.id} value={location.id}>{location.name}{location.code ? ` (${location.code})` : ""}</option>)}
            </select>
            {addingLocation ? (
              <div className="mt-2">
                <label htmlFor="count-new-location" className={label}>Name of the new location</label>
                <div className="flex gap-2">
                  <input id="count-new-location" value={newLocationName} onChange={(e) => setNewLocationName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddLocation(); } }} autoFocus className={field} />
                  <Button variant="secondary" size="sm" onClick={handleAddLocation} disabled={pending || newLocationName.trim().length < 2}>Add</Button>
                </div>
              </div>
            ) : null}
          </div>
          <div>
            <label htmlFor="count-date" className={label}>Date counted</label>
            <input id="count-date" name="countedAt" type="date" defaultValue={eatDateKey()} className={field} />
          </div>
        </div>
        <details className="rounded-lg border border-[var(--line)]">
          <summary className="cursor-pointer px-3 py-2 text-[0.8125rem] font-semibold text-[var(--ink)]">More: a note about this count</summary>
          <div className="border-t border-[var(--line)] p-3">
            <label htmlFor="count-note" className={label}>Note</label>
            <textarea id="count-note" name="note" rows={2} className={field} />
          </div>
        </details>
      </div>

      <LineItemsPanel
        title="What did you count?"
        addLabel="Add another item"
        onAddLine={addLine}
        extraAction={
          <button
            type="button"
            onClick={countEverything}
            disabled={!locationId}
            className="rounded-md border border-[var(--line)] px-3 py-1 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)] disabled:opacity-50"
          >
            Count everything here
          </button>
        }
      >
        <DataTable
          frameless
          dense
          rows={lines}
          getRowKey={(line) => String(line.key)}
          empty="No items yet."
          columns={[
            {
              key: "item",
              header: "Item",
              cell: (line, index) => <PartSelect ariaLabel={`Item for line ${index + 1}`} value={line.partId} parts={parts.map((p) => ({ ...p, unitCost: null }))} onChange={(partId) => selectPart(line.key, partId)} allowCustom={false} customLabel="Choose an item" />,
            },
            {
              key: "system",
              header: "Expected",
              align: "right",
              className: "tabular-nums text-[var(--ink-muted)]",
              cell: (line) => systemQty(line.partId),
            },
            {
              key: "counted",
              header: "Counted",
              align: "right",
              cell: (line, index) => <input type="number" aria-label={`How many you counted, line ${index + 1}`} min={0} value={line.countedQty} onChange={(e) => updateLine(line.key, { countedQty: parseInt(e.target.value, 10) || 0 })} className={`${lineItemInputClass} w-24 text-right`} />,
            },
            {
              key: "variance",
              header: "Difference",
              align: "right",
              className: "font-semibold tabular-nums text-[var(--ink)]",
              cell: (line) => {
                const difference = line.countedQty - systemQty(line.partId);
                return difference > 0 ? `+${difference}` : difference;
              },
            },
            {
              key: "note",
              header: "Note",
              cell: (line, index) => <input aria-label={`Note for line ${index + 1}`} value={line.note} onChange={(e) => updateLine(line.key, { note: e.target.value })} className={lineItemInputClass} />,
            },
          ]}
          actions={(line) =>
            lines.length > 1 ? (
              <button type="button" onClick={() => removeLine(line.key)} title="Remove line" aria-label="Remove line"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-400/20 text-[var(--ink-muted)]/40 transition hover:border-red-400/40 hover:text-red-500">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M18 6 6 18M6 6l12 12"/></svg>
              </button>
            ) : null
          }
        />
      </LineItemsPanel>
      {error ? (
        <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-700 dark:text-red-400">{error}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending} className="px-4 font-bold">
          {pending ? "Saving..." : "Save count"}
        </Button>
        <Link href="/inventory/stock-counts" className="btn-premium-secondary rounded-lg px-4 py-1.5 text-xs font-semibold">Cancel</Link>
      </div>
    </form>
  );
}

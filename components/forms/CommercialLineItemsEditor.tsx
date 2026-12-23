"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { CommercialLineItemData } from "@/lib/forms/line-items";
import { commercialLineTotal } from "@/lib/forms/line-items";
import type { LineWithKey } from "@/hooks/useLineItemsState";

import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { LineItemsPanel, type PartSelectOption } from "./LineItemsPanel";

type CommercialLineItemsEditorProps = {
  items: LineWithKey<CommercialLineItemData>[];
  parts: PartSelectOption[];
  canOverrideDiscount: boolean;
  formatAmount: (value: number) => string;
  onAddLine: () => void;
  onRemoveLine: (key: number) => void;
  onUpdateLine: (key: number, patch: Partial<CommercialLineItemData>) => void;
  onSelectPart: (key: number, partId: string, part?: PartSelectOption) => void;
  onCreatePart?: (data: { sku: string; name: string; unitCost?: number | null; qtyOnHand?: number }) => Promise<PartSelectOption>;
  /** Ask whether a line typed by hand is a service (invoices, which take goods from stock). */
  askService?: boolean;
  /** Offered when nothing in stock matches: where to record the purchase. */
  purchaseHref?: string | null;
  onOpenPurchase?: () => void;
  /** The lowest price a line may have, where it is not simply the item's price. */
  lowestPriceFor?: (item: LineWithKey<CommercialLineItemData>) => number | null;
  minLines?: number;
  className?: string;
};

export function CommercialLineItemsEditor({
  items,
  parts,
  canOverrideDiscount,
  formatAmount,
  onAddLine,
  onRemoveLine,
  onUpdateLine,
  onSelectPart,
  onCreatePart,
  askService = false,
  purchaseHref,
  onOpenPurchase,
  lowestPriceFor,
  minLines = 1,
  className,
}: CommercialLineItemsEditorProps) {
  type Item = LineWithKey<CommercialLineItemData>;

  const [creatingLineKey, setCreatingLineKey] = useState<number | null>(null);
  const [openComboKey, setOpenComboKey] = useState<number | null>(null);

  // The suggestion list is anchored to the input's viewport rect and rendered
  // through a portal. It cannot be a plain absolutely-positioned child:
  // DataTable wraps rows in `overflow-hidden` and the desktop table in
  // `overflow-x-auto`, and inside a dialog the panel adds `overflow-hidden`
  // plus a `max-h-[80vh]` scroller. Every one of those clips an absolute
  // descendant, so the matches rendered correctly and were simply cut off —
  // which reads as "inventory search returns nothing".
  const [comboRect, setComboRect] = useState<{ top: number; left: number; width: number } | null>(null);
  // Anchor to the input that was actually focused, never to a ref keyed by row.
  // DataTable renders every row twice — a mobile card and a desktop table, one
  // of them display:none — so a key-based map is a race that the *hidden* input
  // wins below the lg breakpoint. That put the list at left:0 with an 11px
  // width, which is what "inventory search does nothing" looked like on a
  // narrow window.
  const anchorEl = useRef<HTMLInputElement | null>(null);

  const positionCombo = useCallback(() => {
    const el = anchorEl.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setComboRect({ top: r.bottom, left: r.left, width: r.width });
  }, []);

  useEffect(() => {
    // No need to clear the rect on close: the list only renders while a combo
    // is open, and the next open repositions before it paints.
    if (openComboKey === null) return;
    const update = () => positionCombo();
    update();
    // Capture phase so inner scrollers (the table, the dialog body) are caught,
    // not just the window.
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [openComboKey, positionCombo]);

  // Inline create form component
  function CreatePartInlineForm({ onCancel }: { onCancel: () => void }) {
    const [sku, setSku] = useState("");
    const [name, setName] = useState("");
    const [unitCost, setUnitCost] = useState<string>("");
    const [inStock, setInStock] = useState<string>("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function handleSubmit(e: FormEvent) {
      e.preventDefault();
      setLoading(true);
      setError(null);
      try {
        const newPart = await onCreatePart?.({
          sku,
          name,
          unitCost: unitCost ? Number(unitCost) : null,
          ...(inStock ? { qtyOnHand: Number(inStock) } : {}),
        });
        if (newPart) {
          onSelectPart(creatingLineKey!, newPart.id, newPart);
          setCreatingLineKey(null);
        }
      } catch (err) {
        // Narrowed rather than asserted. `err: any` also let an empty message
        // through: `?? ` only catches null and undefined, so a thrown Error with
        // no message showed the user a blank error box.
        setError(err instanceof Error && err.message ? err.message : "Failed to create part");
      } finally {
        setLoading(false);
      }
    }

    return (
      <div className="space-y-2 p-2">
        <form onSubmit={handleSubmit} className="space-y-2">
          <input aria-label="SKU"
            name="sku"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            placeholder="SKU"
            required
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-sm outline-none focus:border-[var(--accent)]/50"
          />
          <input
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Part name"
            required
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-sm outline-none focus:border-[var(--accent)]/50"
          />
          <input
            name="unitCost"
            type="number"
            step="any"
            value={unitCost}
            onChange={(e) => setUnitCost(e.target.value)}
            placeholder="Unit cost"
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-sm outline-none focus:border-[var(--accent)]/50"
          />
          {askService ? (
            <input
              aria-label="How many you have"
              type="number"
              min={1}
              required
              value={inStock}
              onChange={(e) => setInStock(e.target.value)}
              placeholder="How many you have"
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-sm outline-none focus:border-[var(--accent)]/50"
            />
          ) : null}
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={loading} className="btn-premium rounded-lg px-3 py-1 text-xs">Create</button>
            <button type="button" onClick={onCancel} className="rounded-lg border border-[var(--line)] px-3 py-1 text-xs text-[var(--ink-muted)] hover:bg-[var(--panel-strong)]">Cancel</button>
          </div>
        </form>
      </div>
    );
  }

  const columns: DataTableColumn<Item>[] = [
    {
      key: "description",
      header: "Item",
      className: "align-top",
      cell: (item, index) => {
        if (item.key === creatingLineKey) {
          return <CreatePartInlineForm onCancel={() => setCreatingLineKey(null)} />;
        }
        const q = item.description.trim().toLowerCase();
        const matches = (q ? parts.filter((p) => `${p.sku} ${p.name}`.toLowerCase().includes(q)) : parts).slice(0, 6);
        const open = openComboKey === item.key;
        return (
          <div className="relative">
            <input aria-label="Product or service"
              value={item.description}
              onChange={(event) => onUpdateLine(item.key, { description: event.target.value, partId: "" })}
              onFocus={(event) => {
                anchorEl.current = event.currentTarget;
                setOpenComboKey(item.key);
              }}
              onBlur={(event) => {
                const input = event.currentTarget;
                // Late enough for a click on the list to land. Focus back in the
                // box by then (a quick click away and back) keeps it open.
                window.setTimeout(() => {
                  if (document.activeElement === input) return;
                  setOpenComboKey((k) => (k === item.key ? null : k));
                }, 120);
              }}
              placeholder={askService ? "Stock item or service" : "From stock, or type your own"}
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-sm outline-none focus:border-[var(--accent)]/50"
            />
            {open && comboRect && (matches.length > 0 || ((onCreatePart || askService) && q)) ? createPortal(
              <div
                style={{ position: "fixed", top: comboRect.top + 4, left: comboRect.left, width: comboRect.width }}
                // Above the dialog's z-50 so it is not painted behind the panel.
                className="z-[60] max-h-56 overflow-y-auto rounded-lg border border-[var(--line)] bg-[var(--panel)] p-1 shadow-lg"
              >
                {matches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => { onSelectPart(item.key, p.id); setOpenComboKey(null); }}
                    className="block w-full truncate rounded-md px-2.5 py-1.5 text-left text-[0.8125rem] hover:bg-[var(--panel-strong)]"
                  >
                    <span className="font-semibold text-[var(--ink)]">{p.name}</span>
                    <span className="text-[var(--ink-muted)]"> · {p.sku}{p.qtyOnHand != null ? ` (${p.qtyOnHand})` : ""}</span>
                  </button>
                ))}
                {q && matches.length === 0 ? (
                  <div className="px-2.5 py-1.5 text-[0.75rem] text-[var(--ink-muted)]">{askService ? "Not in stock." : "Not in stock. It stays as you typed it."}</div>
                ) : null}
                {purchaseHref && q ? (
                  <a
                    href={purchaseHref}
                    target="_blank"
                    rel="noreferrer"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => { onOpenPurchase?.(); setOpenComboKey(null); }}
                    className="mt-1 block w-full truncate rounded-md border border-dashed border-[var(--accent)]/45 px-2.5 py-1.5 text-left text-[0.8125rem] font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/10"
                  >
                    Record the purchase
                  </a>
                ) : null}
                {onCreatePart && q ? (
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => { setCreatingLineKey(item.key); setOpenComboKey(null); }}
                    className="mt-1 block w-full truncate rounded-md border border-dashed border-[var(--accent)]/45 px-2.5 py-1.5 text-left text-[0.8125rem] font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/10"
                  >
                    + Create &ldquo;{item.description.trim()}&rdquo; as a new inventory part
                  </button>
                ) : null}
              </div>,
              document.body,
            ) : null}
            {askService && q && !item.partId ? (
              <label className="mt-0.5 inline-flex min-h-8 items-center gap-1.5 pr-3 text-[0.75rem] text-[var(--ink)]">
                <input
                  type="checkbox"
                  aria-label={`Service, line ${index + 1}`}
                  checked={item.isService === true}
                  onChange={(event) => onUpdateLine(item.key, { isService: event.target.checked })}
                />
                Service
              </label>
            ) : null}
            {askService && item.partId ? <p className="mt-0.5 text-[0.75rem] text-[var(--ink-muted)]">Stock item</p> : null}
          </div>
        );
      },
    },
    {
      key: "qty",
      header: "How many",
      align: "right",
      headerClassName: "w-20",
      className: "w-20 align-top",
      cell: (item, index) => (
        <input
          type="number"
          aria-label={`Quantity for line ${index + 1}`}
          min={1}
          value={item.quantity}
          onChange={(event) => onUpdateLine(item.key, { quantity: Number(event.target.value) })}
          className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-right text-sm outline-none focus:border-[var(--accent)]/50"
        />
      ),
    },
    {
      key: "price",
      header: "Price each",
      align: "right",
      headerClassName: "w-36",
      className: "w-36 align-top",
      cell: (item, index) => {
        // A stocked product's selling price is the minimum for the line: it can
        // be negotiated up, never below. Mirrors the server rule so staff see it
        // before submitting. Custom lines (no partId) have no floor.
        const floor = lowestPriceFor ? lowestPriceFor(item) : item.partId ? parts.find((p) => p.id === item.partId)?.sellingPrice ?? null : null;
        const below = floor != null && item.unitPrice < floor;
        return (
          <div>
            <input
              type="number"
              aria-label={`Price for line ${index + 1}`}
              min={floor ?? 0}
              step="any"
              value={item.unitPrice}
              aria-invalid={below || undefined}
              onChange={(event) => onUpdateLine(item.key, { unitPrice: Number(event.target.value) })}
              className={`w-full rounded-lg border bg-[var(--panel)] px-2 py-1.5 text-right text-sm outline-none ${below ? "border-red-500/60 focus:border-red-500/70" : "border-[var(--line)] focus:border-[var(--accent)]/50"}`}
            />
            {floor != null ? (
              <p className={`mt-0.5 text-right text-[0.6875rem] tabular-nums ${below ? "text-red-500" : "text-[var(--ink-muted)]/80"}`}>
                {below ? `Below min ${formatAmount(floor)}` : `min ${formatAmount(floor)}`}
              </p>
            ) : null}
          </div>
        );
      },
    },
    ...(canOverrideDiscount
      ? [{
          key: "discount",
          header: "Discount %",
          align: "right" as const,
          headerClassName: "w-20",
          className: "w-20 align-top",
          cell: (item: Item, index: number) => (
            <input
              type="number"
              aria-label={`Discount percent for line ${index + 1}`}
              min={0}
              max={100}
              step="any"
              value={item.discount}
              onChange={(event) => onUpdateLine(item.key, { discount: Number(event.target.value) })}
              className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2 py-1.5 text-right text-sm outline-none focus:border-[var(--accent)]/50"
            />
          ),
        }]
      : []),
    {
      key: "total",
      header: "Total",
      align: "right",
      headerClassName: "w-36",
      className: "w-36 whitespace-nowrap align-top font-semibold tabular-nums text-[var(--ink)]",
      cell: (item) => formatAmount(commercialLineTotal(item, canOverrideDiscount)),
    },
  ];

  return (
    <LineItemsPanel
      title="Items"
      subtitle={askService ? "Pick goods from stock. Tick Service for work." : undefined}
      addLabel="Add another item"
      onAddLine={onAddLine}
      className={`rounded-lg bg-[var(--panel-strong)] ${className ?? ""}`}
      dense
    >
      <DataTable
        frameless
        dense
        rows={items}
        getRowKey={(item) => String(item.key)}
        empty="No line items yet."
        columns={columns}
        actions={(item) => (
          <button
            type="button"
            onClick={() => onRemoveLine(item.key)}
            disabled={items.length <= minLines}
            className="rounded-md px-2 py-1 text-[var(--ink-muted)] hover:bg-red-500/10 hover:text-red-500 disabled:opacity-30"
            aria-label="Remove line"
          >
            x
          </button>
        )}
      />
    </LineItemsPanel>
  );
}

"use client";

import { useState } from "react";

import { formatMoney } from "@/lib/currency";

type PickerPart = {
  id: string;
  name: string;
  qtyOnHand: number;
  sellingPrice: number | null;
};

/**
 * Product / description / qty / price fields for the POS add-item bar.
 *
 * Picking a product fills the price with its selling price, which is the
 * MINIMUM for that line: staff can raise it (negotiated upsell) but not lower
 * it. The same rule is enforced in addItemAction on the server, so this is for
 * immediate feedback, not the actual guard.
 */
export function PosAddItemFields({ parts, currency, fieldClass }: { parts: PickerPart[]; currency: string; fieldClass: string }) {
  const [partId, setPartId] = useState("");
  const [price, setPrice] = useState("");

  const part = parts.find((p) => p.id === partId) ?? null;
  const floor = part?.sellingPrice ?? null;
  const priceNum = price.trim() === "" ? null : Number(price);
  const belowFloor = floor != null && priceNum != null && Number.isFinite(priceNum) && priceNum < floor;

  const name = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";

  return (
    <>
      {/* A stock item brings its own name, so the second box is only there
          for something typed by hand. */}
      <label className={`block min-w-0 ${part ? "md:col-span-2" : ""}`}>
        <span className={name}>Item</span>
        <select
          name="partId"
          value={partId}
          className={fieldClass}
          onChange={(e) => {
            const next = e.target.value;
            setPartId(next);
            const chosen = parts.find((p) => p.id === next);
            // Selling price becomes the starting (and minimum) price for the line.
            setPrice(chosen?.sellingPrice != null ? String(chosen.sellingPrice) : "");
          }}
        >
          <option value="">Something not in stock</option>
          {parts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.qtyOnHand} in stock)
            </option>
          ))}
        </select>
      </label>

      {part ? null : (
        <label className="block min-w-0">
          <span className={name}>What is being sold</span>
          <input name="description" className={fieldClass} />
        </label>
      )}
      <label className="block min-w-0">
        <span className={name}>How many</span>
        <input name="quantity" defaultValue={1} inputMode="numeric" className={fieldClass} required />
      </label>

      <label className="block min-w-0">
        <span className={name}>Price each</span>
        <input
          name="unitPrice"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          inputMode="decimal"
          aria-invalid={belowFloor || undefined}
          className={`${fieldClass} ${belowFloor ? "border-red-500/60 focus:border-red-500/70 focus:ring-red-500/15" : ""}`}
        />
        {floor != null ? (
          <span className={`mt-0.5 block text-[0.6875rem] tabular-nums ${belowFloor ? "text-red-500" : "text-[var(--ink-muted)]/80"}`}>
            {belowFloor ? `Below the lowest price, ${formatMoney(floor, currency)}` : `Lowest price ${formatMoney(floor, currency)}`}
          </span>
        ) : null}
      </label>
    </>
  );
}

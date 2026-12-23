"use client";

import { useState } from "react";

import { SerialsBox } from "@/components/inventory/SerialsBox";
import { formatMoney } from "@/lib/currency";
import { unitPriceFor } from "@/lib/inventory/item-price";

type PickerPart = {
  id: string;
  name: string;
  /** In stock where this till sells from. */
  here: number;
  sellingPrice: number | null;
  wholesalePrice: number | null;
  wholesaleMinQty: number | null;
  packName: string | null;
  packSize: number | null;
  trackSerials: boolean;
};

/**
 * Product / description / qty / price fields for the POS add-item bar.
 *
 * Picking a product fills the price with the one that applies (wholesale for a
 * wholesale client, or from the item's wholesale quantity), which is the
 * MINIMUM for that line: staff can raise it (negotiated upsell) but not lower
 * it. The same rule is enforced in addToSale on the server, so this is for
 * immediate feedback, not the actual guard.
 */
export function PosAddItemFields({ parts, currency, fieldClass, wholesaleClient, onSale, locationId, ownPricesOnly = false }: {
  parts: PickerPart[];
  currency: string;
  fieldClass: string;
  wholesaleClient: boolean;
  /** Units of each item already on this sale, which count towards the wholesale quantity. */
  onSale: Record<string, number>;
  locationId: string | null;
  /** They sell stock items at the item's own price. */
  ownPricesOnly?: boolean;
}) {
  const [partId, setPartId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [pack, setPack] = useState(false);
  // Null: the price follows the item, the quantity and the client.
  const [typed, setTyped] = useState<string | null>(null);

  const part = parts.find((p) => p.id === partId) ?? null;
  const packSize = pack && part?.packSize ? part.packSize : 1;
  const units = (Number(quantity) > 0 ? Number(quantity) : 0) * packSize;
  const unit = part ? unitPriceFor(part, { wholesaleClient, units: units + (onSale[part.id] ?? 0) }) : null;
  const floor = unit == null ? null : unit * packSize;
  const price = typed ?? (floor != null ? String(floor) : "");
  const priceNum = price.trim() === "" ? null : Number(price);
  const belowFloor = floor != null && priceNum != null && Number.isFinite(priceNum) && priceNum < floor;

  const name = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";

  return (
    <>
      {/* A stock item brings its own name, so the second box is only there
          for something typed by hand, or when it is also sold by the pack. */}
      <label className={`block min-w-0 ${part && !part.packSize ? "md:col-span-2" : ""}`}>
        <span className={name}>Item</span>
        <select
          name="partId"
          value={partId}
          className={fieldClass}
          onChange={(e) => {
            setPartId(e.target.value);
            setPack(false);
            setTyped(null);
          }}
        >
          <option value="">Something not in stock</option>
          {parts.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.here} in stock)
            </option>
          ))}
        </select>
      </label>

      {part ? (
        part.packSize ? (
          <label className="block min-w-0">
            <span className={name}>Sold by</span>
            <select name="pack" value={pack ? "1" : "0"} className={fieldClass} onChange={(e) => { setPack(e.target.value === "1"); setTyped(null); }}>
              <option value="0">One</option>
              <option value="1">{part.packName || "Pack"} of {part.packSize}</option>
            </select>
          </label>
        ) : null
      ) : (
        <label className="block min-w-0">
          <span className={name}>What is being sold</span>
          <input name="description" className={fieldClass} />
        </label>
      )}
      <label className="block min-w-0">
        <span className={name}>How many</span>
        <input name="quantity" value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="numeric" className={fieldClass} required />
      </label>

      <label className="block min-w-0">
        <span className={name}>{pack ? `Price of one ${(part?.packName || "pack").toLowerCase()}` : "Price each"}</span>
        <input
          name="unitPrice"
          readOnly={ownPricesOnly && floor != null}
          value={price}
          onChange={(e) => setTyped(e.target.value)}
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
      {part?.trackSerials ? (
        <div className="md:order-last md:col-span-full">
          <SerialsBox key={part.id} name="serials" units={Math.max(1, units)} from={{ partId: part.id, locationId }} inputClass={fieldClass} />
        </div>
      ) : null}
    </>
  );
}

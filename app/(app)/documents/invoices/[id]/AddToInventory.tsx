"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { resolveSupplier, SupplierField, type SupplierOption } from "@/app/(app)/inventory/purchase-orders/SupplierField";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Modal, ModalHeader } from "@/components/ui/Modal";
import { itemNameKey } from "@/lib/inventory/item-name";
import { addToInventoryAction } from "./match-actions";
import { ErrorLine, fieldClass, labelClass, trigger, type StockOption } from "./MatchToStock";

/** Record the purchase of goods this invoice sold, when nobody did at the time. */
export function AddToInventory({
  invoiceId,
  lineId,
  description,
  quantity,
  options,
  suggestedPartId,
  suppliers,
  currency,
}: {
  invoiceId: string;
  /** Null for an invoice saved with a total and no lines. */
  lineId: string | null;
  description: string;
  quantity: number;
  options: StockOption[];
  /** The item the line already names. */
  suggestedPartId?: string | null;
  suppliers: SupplierOption[];
  /** The home currency: costs are kept in it. */
  currency: string;
}) {
  const suggested = options.find((o) => o.id === suggestedPartId);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(suggested?.name ?? description.trim().replace(/\s+/g, " "));
  const [supplierId, setSupplierId] = useState("");
  const [supplierDraft, setSupplierDraft] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [boughtOn, setBoughtOn] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => { setOpen(false); setError(null); };

  const key = itemNameKey(name);
  const existing = suggested && itemNameKey(suggested.name) === key ? suggested : options.find((o) => itemNameKey(o.name) === key);
  const ids = `add-${lineId ?? "invoice"}`;

  const save = () => start(async () => {
    setError(null);
    const supplier = await resolveSupplier(supplierId, supplierDraft, suppliers);
    if (supplier.error) { setError(supplier.error); return; }
    const result = await addToInventoryAction({
      invoiceId, lineId, partId: existing?.id ?? null, name, supplierId: supplier.id,
      unitCost: unitCost.trim() ? Number(unitCost) : null, boughtOn: boughtOn || null,
    });
    if (!result.ok) { setError(result.error); return; }
    close();
    if (result.outcome === "BILLED") toast.success("Added to inventory. The supplier bill is ready to pay.");
    else if (result.outcome === "NEEDS_DETAILS") toast.success("Added to inventory. Find it under Needs cost in Purchase orders.");
    else toast.warning("Added to inventory, but the bill was not created. Add it in Supplier bills.");
  });

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={trigger}>Add to inventory</button>
      <Modal open={open} onClose={close} size="md" ariaLabel="Add to inventory">
        <ModalHeader title="Add to inventory" subtitle={`${quantity} × ${description}`} onClose={close} />
        <form onSubmit={(event) => { event.preventDefault(); save(); }} className="space-y-3 p-4">
          <div>
            <label htmlFor={`${ids}-name`} className={labelClass}>Item name</label>
            <input id={`${ids}-name`} required maxLength={200} value={name} onChange={(event) => { setName(event.target.value); setError(null); }} className={fieldClass} />
            <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">{existing ? `Already a stock item: ${existing.sku}` : "New stock item"}</p>
          </div>
          <SupplierField id={`${ids}-supplier`} suppliers={suppliers} value={supplierId} onChange={setSupplierId} onError={setError} onDraftChange={setSupplierDraft} emptyLabel="Not known yet" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`${ids}-cost`} className={labelClass}>Cost each ({currency})</label>
              <input id={`${ids}-cost`} type="number" inputMode="decimal" min={0} step={0.01} placeholder="Not known yet" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} className={`${fieldClass} tabular-nums`} />
            </div>
            <div>
              <label htmlFor={`${ids}-date`} className={labelClass}>Bought on</label>
              <input id={`${ids}-date`} type="date" value={boughtOn} onChange={(event) => setBoughtOn(event.target.value)} className={fieldClass} />
            </div>
          </div>
          <p className="text-[0.75rem] text-amber-700 dark:text-amber-400">Cost already in Expenses? Do not add it here, or it counts twice.</p>
          <ErrorLine text={error} />
          <div className="flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button type="button" onClick={close} className={buttonClasses("ghost", "sm", { className: "px-4" })}>Cancel</button>
            <Button type="submit" variant="primary" size="sm" className="px-5 font-bold" disabled={!key || pending}>{pending ? "Saving…" : "Save"}</Button>
          </div>
        </form>
      </Modal>
    </>
  );
}

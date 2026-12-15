"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";

import { addPurchaseDetailsAction } from "../actions";
import { resolveSupplier, SupplierField, type SupplierOption } from "../SupplierField";

const fieldClass = "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";

/** Supplier, date and costs for goods already received. With both known, the bill is made. */
export function PurchaseDetailsForm({
  poId,
  suppliers,
  supplierId: savedSupplier,
  boughtOn: savedDate,
  currency,
  items,
}: {
  poId: string;
  suppliers: SupplierOption[];
  /** Empty when it is not known yet. */
  supplierId: string;
  boughtOn: string;
  currency: string;
  items: Array<{ id: string; description: string; quantity: number; unitCost: number }>;
}) {
  const [supplierId, setSupplierId] = useState(savedSupplier);
  const [supplierDraft, setSupplierDraft] = useState("");
  const [boughtOn, setBoughtOn] = useState(savedDate);
  const [costs, setCosts] = useState<Record<string, string>>(() => Object.fromEntries(items.map((i) => [i.id, i.unitCost > 0 ? String(i.unitCost) : ""])));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const complete = Boolean(supplierId || supplierDraft.trim().length >= 2) && items.every((i) => Number(costs[i.id]) > 0);

  const save = () => start(async () => {
    setError(null);
    const supplier = await resolveSupplier(supplierId, supplierDraft, suppliers);
    if (supplier.error) { setError(supplier.error); return; }
    const result = await addPurchaseDetailsAction({
      poId, supplierId: supplier.id, boughtOn: boughtOn || null,
      costs: items.filter((i) => costs[i.id]?.trim()).map((i) => ({ itemId: i.id, unitCost: Number(costs[i.id]) })),
    });
    if (result.error) { setError(result.error); return; }
    if (result.outcome === "BILLED") toast.success("Saved. The supplier bill is ready to pay.");
    else if (result.outcome === "NOT_BILLED") toast.warning("Saved, but the bill was not created. Add it in Supplier bills.");
    else toast.success("Saved");
  });

  return (
    <form onSubmit={(event) => { event.preventDefault(); save(); }} className="space-y-3 p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <SupplierField id="details-supplier" suppliers={suppliers} value={supplierId} onChange={setSupplierId} onError={setError} onDraftChange={setSupplierDraft} emptyLabel="Not known yet" />
        <div>
          <label htmlFor="details-date" className={labelClass}>Bought on</label>
          <input id="details-date" type="date" value={boughtOn} onChange={(event) => setBoughtOn(event.target.value)} className={fieldClass} />
        </div>
        {items.map((item) => (
          <div key={item.id}>
            <label htmlFor={`cost-${item.id}`} className={labelClass}>Cost each ({currency}): {item.quantity} × {item.description}</label>
            <input id={`cost-${item.id}`} type="number" inputMode="decimal" min={0} step={0.01} placeholder="Not known yet" value={costs[item.id] ?? ""} onChange={(event) => setCosts((prev) => ({ ...prev, [item.id]: event.target.value }))} className={`${fieldClass} tabular-nums`} />
          </div>
        ))}
      </div>
      {complete ? <p className="text-[0.75rem] text-amber-700 dark:text-amber-400">Cost already in Expenses? Do not add it here, or it counts twice.</p> : null}
      {error ? <p role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-700 dark:text-red-400">{error}</p> : null}
      <button type="submit" disabled={pending} className="btn-premium rounded-lg px-4 py-1.5 text-xs font-bold disabled:opacity-50">
        {pending ? "Saving..." : complete ? "Save and make the bill" : "Save"}
      </button>
    </form>
  );
}

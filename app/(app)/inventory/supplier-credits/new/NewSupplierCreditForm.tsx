"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { LineItemsPanel, lineItemInputClass } from "@/components/forms";
import { SerialsBox } from "@/components/inventory/SerialsBox";
import { DataTable } from "@/components/ui/DataTable";
import { useLineItemsState } from "@/hooks/useLineItemsState";
import { SUPPORTED_CURRENCIES, formatMoney } from "@/lib/currency";
import { eatDateKey } from "@/lib/date-eat";

import { createSupplierCreditAction } from "../actions";

type LineData = { description: string; quantity: number; unitCost: number; grnItemId: string; serials: string[] };
type Received = {
  id: string; description: string; unitCost: number; left: number;
  /** For an item that keeps serial numbers: where to choose them from. */
  serials: { partId: string; locationId: string | null; unitsEach: number } | null;
};

export function NewSupplierCreditForm({
  bill,
  suppliers,
  defaultSupplierId,
  baseCurrency,
  currencies,
}: {
  bill: { id: string; currency: string; supplierName: string; received: Received[] } | null;
  suppliers: Array<{ id: string; name: string }>;
  defaultSupplierId?: string;
  baseCurrency: string;
  currencies?: readonly string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState(bill?.currency ?? baseCurrency);
  const { lines, addLine, removeLine, updateLine, appendToFormData } = useLineItemsState<LineData>(
    () => ({ description: "", quantity: 1, unitCost: 0, grnItemId: "", serials: [] }),
  );
  const received = new Map((bill?.received ?? []).map((item) => [item.id, item]));
  const goingBack = lines.flatMap((line) => {
    const from = received.get(line.grnItemId)?.serials;
    return from ? [{ line, from }] : [];
  });
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);

  const label = "block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const field =
    "mt-1 w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    appendToFormData(fd, "items", ({ description, quantity, unitCost, grnItemId, serials }) => ({ description, quantity, unitCost, grnItemId: grnItemId || null, serials }));
    startTransition(async () => {
      const result = await createSupplierCreditAction(fd);
      if (result.error || !result.id) {
        setError(result.error ?? "The credit note was not saved.");
        return;
      }
      router.push(`/inventory/supplier-credits/${result.id}`);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {bill ? <input type="hidden" name="billId" value={bill.id} /> : null}
      <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
        <div className="grid gap-4 sm:grid-cols-3">
          {bill ? (
            <div className={label}>
              Supplier
              <p className="mt-1 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)]">{bill.supplierName}</p>
            </div>
          ) : (
            <label className={label}>
              Supplier <span className="text-red-600 dark:text-red-400">*</span>
              <select name="supplierId" required defaultValue={defaultSupplierId ?? ""} className={field}>
                <option value="">Choose a supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          <label className={label}>
            Date on the credit note
            <input name="issuedAt" type="date" defaultValue={eatDateKey()} className={field} />
          </label>
          <label className={label}>
            Supplier&apos;s credit note number
            <input name="supplierRef" className={field} />
          </label>
          {bill ? null : (
            <label className={label}>
              Currency
              <select name="currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className={field}>
                {(currencies?.length ? currencies : SUPPORTED_CURRENCIES).map((c) => (
                  <option key={c} value={c}>{c}{c === baseCurrency ? " (your books)" : ""}</option>
                ))}
              </select>
            </label>
          )}
          {!bill && currency !== baseCurrency ? (
            <label className={label}>
              Rate ({baseCurrency} for 1 {currency})
              <input name="exchangeRate" inputMode="decimal" className={field} />
            </label>
          ) : null}
          <label className={label}>
            Tax amount
            <input name="taxAmount" type="number" min={0} step={0.01} defaultValue={0} className={`${field} text-right`} />
          </label>
          <label className={`${label} sm:col-span-3`}>
            Reason
            <input name="reason" placeholder="Faulty, wrong item, price corrected" className={field} />
          </label>
        </div>
      </div>

      <LineItemsPanel title="What is credited" addLabel="Add another line" onAddLine={addLine}>
        <DataTable
          frameless
          dense
          rows={lines}
          getRowKey={(line) => String(line.key)}
          empty="No lines yet."
          columns={[
            ...(bill?.received.length
              ? [{
                  key: "back",
                  header: "Goods going back",
                  headerClassName: "w-56",
                  className: "w-56",
                  cell: (line: (typeof lines)[number], index: number) => (
                    <select
                      aria-label={`Goods going back for line ${index + 1}`}
                      value={line.grnItemId}
                      onChange={(e) => {
                        const item = received.get(e.target.value);
                        updateLine(line.key, item
                          ? { grnItemId: item.id, description: line.description || item.description, unitCost: line.unitCost || item.unitCost, quantity: Math.min(line.quantity, item.left), serials: [] }
                          : { grnItemId: "", serials: [] });
                      }}
                      className={lineItemInputClass}
                    >
                      <option value="">Nothing goes back</option>
                      {bill.received.map((item) => <option key={item.id} value={item.id}>{item.description} ({item.left} left)</option>)}
                    </select>
                  ),
                }]
              : []),
            {
              key: "description",
              header: "Item *",
              cell: (line, index) => <input aria-label={`Item for line ${index + 1}`} value={line.description} onChange={(e) => updateLine(line.key, { description: e.target.value })} required className={lineItemInputClass} />,
            },
            {
              key: "qty",
              header: "How many",
              align: "right",
              headerClassName: "w-24",
              className: "w-24",
              cell: (line, index) => (
                <input type="number" aria-label={`How many for line ${index + 1}`} min={1} max={line.grnItemId ? received.get(line.grnItemId)?.left : undefined} value={line.quantity}
                  onChange={(e) => updateLine(line.key, { quantity: parseInt(e.target.value, 10) || 1 })} className={`${lineItemInputClass} text-right`} />
              ),
            },
            {
              key: "unitCost",
              header: "Cost each",
              align: "right",
              headerClassName: "w-32",
              className: "w-32",
              cell: (line, index) => <input type="number" aria-label={`Cost each for line ${index + 1}`} min={0} step={0.01} value={line.unitCost} onChange={(e) => updateLine(line.key, { unitCost: parseFloat(e.target.value) || 0 })} className={`${lineItemInputClass} text-right`} />,
            },
            {
              key: "total",
              header: "Total",
              align: "right",
              headerClassName: "w-32",
              className: "w-32 whitespace-nowrap text-[0.75rem] tabular-nums text-[var(--ink-muted)]",
              cell: (line) => formatMoney(line.quantity * line.unitCost, currency),
            },
          ]}
          actions={(line) =>
            lines.length > 1 ? (
              <button type="button" onClick={() => removeLine(line.key)} title="Remove this line" aria-label="Remove this line"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-400/20 text-[var(--ink-muted)]/40 transition hover:border-red-400/40 hover:text-red-500">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M18 6 6 18M6 6l12 12"/></svg>
              </button>
            ) : null
          }
          tableFooter={
            <tr className="bg-[var(--accent)]/5">
              <td colSpan={bill?.received.length ? 4 : 3} className="px-3 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink-muted)]">Total before tax</td>
              <td className="whitespace-nowrap px-3 py-2 text-right font-bold text-[var(--ink)] tabular-nums">{formatMoney(subtotal, currency)}</td>
              <td />
            </tr>
          }
        />
        {goingBack.length ? (
          <div className="grid gap-4 border-t border-[var(--line)] p-4 sm:grid-cols-2">
            {goingBack.map(({ line, from }) => (
              <SerialsBox
                key={`${line.key}-${line.grnItemId}`}
                units={line.quantity * from.unitsEach}
                from={from}
                label={`Serial numbers, ${line.description}`}
                onChange={(serials) => updateLine(line.key, { serials })}
                inputClass={lineItemInputClass}
              />
            ))}
          </div>
        ) : null}
      </LineItemsPanel>

      {error ? (
        <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-700 dark:text-red-400">{error}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="btn-premium rounded-lg px-5 py-2 text-[0.8125rem] font-semibold disabled:opacity-50">{pending ? "Saving..." : "Save credit note"}</button>
        <Link href={bill ? `/inventory/supplier-bills/${bill.id}` : "/inventory/supplier-credits"} className="btn-premium-secondary rounded-lg px-4 py-1.5 text-xs font-semibold">Cancel</Link>
      </div>
    </form>
  );
}

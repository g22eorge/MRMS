"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { LineItemsPanel, lineItemInputClass } from "@/components/forms";
import { DataTable } from "@/components/ui/DataTable";
import { useLineItemsState } from "@/hooks/useLineItemsState";
import { SUPPORTED_CURRENCIES, formatMoney } from "@/lib/currency";

import { updateSupplierBillAction } from "../../actions";

type LineData = { description: string; quantity: number; unitCost: number };

export function EditSupplierBillForm({
  bill,
  baseCurrency,
  currencies,
}: {
  bill: {
    id: string;
    billHref: string;
    supplierName: string;
    supplierRef: string;
    currency: string;
    exchangeRate: string;
    taxAmount: number;
    issuedOn: string;
    dueOn: string;
    notes: string;
    items: LineData[];
  };
  baseCurrency: string;
  currencies?: readonly string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [billCurrency, setBillCurrency] = useState(bill.currency);
  const { lines, addLine, removeLine, updateLine, replaceLines, appendToFormData } = useLineItemsState<LineData>(
    () => ({ description: "", quantity: 1, unitCost: 0 }),
  );
  // The bill's own lines, once, when the form opens.
  useEffect(() => {
    if (bill.items.length) replaceLines(bill.items);
  }, [bill.items, replaceLines]);
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);

  const label = "block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const field =
    "mt-1 w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    appendToFormData(fd, "items", ({ description, quantity, unitCost }) => ({ description, quantity, unitCost }));
    startTransition(async () => {
      const result = await updateSupplierBillAction(fd);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.push(bill.billHref);
    });
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <input type="hidden" name="id" value={bill.id} />
      <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className={label}>
            Supplier
            <p className="mt-1 py-1.5 text-[0.8125rem] font-semibold text-[var(--ink)]">{bill.supplierName}</p>
          </div>
          <label className={label}>
            Date on the bill
            <input name="issuedAt" type="date" required defaultValue={bill.issuedOn} className={field} />
          </label>
          <label className={label}>
            Pay by
            <input name="dueAt" type="date" defaultValue={bill.dueOn} className={field} />
          </label>
          <label className={label}>
            Supplier&apos;s invoice number
            <input name="supplierRef" defaultValue={bill.supplierRef} className={field} />
          </label>
          <label className={label}>
            Tax amount
            <input name="taxAmount" type="number" min={0} step={0.01} defaultValue={bill.taxAmount} className={`${field} text-right`} />
          </label>
          <label className={label}>
            Currency
            <select name="currency" value={billCurrency} onChange={(e) => setBillCurrency(e.target.value)} className={field}>
              {(currencies?.length ? currencies : SUPPORTED_CURRENCIES).map((c) => (
                <option key={c} value={c}>{c}{c === baseCurrency ? " (your books)" : ""}</option>
              ))}
            </select>
          </label>
          {billCurrency !== baseCurrency ? (
            <label className={label}>
              Rate you expect ({baseCurrency} for 1 {billCurrency})
              <input name="exchangeRate" inputMode="decimal" defaultValue={bill.exchangeRate} className={field} />
            </label>
          ) : null}
          <label className={`${label} sm:col-span-3`}>
            Notes
            <textarea name="notes" rows={2} defaultValue={bill.notes} className={field} />
          </label>
        </div>
      </div>

      <LineItemsPanel title="Items on the bill" addLabel="Add another item" onAddLine={addLine}>
        <DataTable
          frameless
          dense
          rows={lines}
          getRowKey={(line) => String(line.key)}
          empty="No items yet."
          columns={[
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
              cell: (line, index) => <input type="number" aria-label={`How many for line ${index + 1}`} min={1} value={line.quantity} onChange={(e) => updateLine(line.key, { quantity: parseInt(e.target.value, 10) || 1 })} className={`${lineItemInputClass} text-right`} />,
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
              cell: (line) => formatMoney(line.quantity * line.unitCost, billCurrency),
            },
          ]}
          actions={(line) =>
            lines.length > 1 ? (
              <button type="button" onClick={() => removeLine(line.key)} title="Remove this item" aria-label="Remove this item"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-400/20 text-[var(--ink-muted)]/40 transition hover:border-red-400/40 hover:text-red-500">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M18 6 6 18M6 6l12 12"/></svg>
              </button>
            ) : null
          }
          tableFooter={
            <tr className="bg-[var(--accent)]/5">
              <td colSpan={3} className="px-3 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink-muted)]">Total before tax</td>
              <td className="whitespace-nowrap px-3 py-2 text-right font-bold text-[var(--ink)] tabular-nums">{formatMoney(subtotal, billCurrency)}</td>
              <td />
            </tr>
          }
        />
      </LineItemsPanel>

      {error ? (
        <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-700 dark:text-red-400">{error}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="btn-premium rounded-lg px-5 py-2 text-[0.8125rem] font-semibold disabled:opacity-50">{pending ? "Saving..." : "Save changes"}</button>
        <Link href={bill.billHref} className="btn-premium-secondary rounded-lg px-4 py-1.5 text-xs font-semibold">Cancel</Link>
      </div>
    </form>
  );
}

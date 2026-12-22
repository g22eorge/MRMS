"use client";

import Link from "next/link";
import { SUPPORTED_CURRENCIES, formatMoney } from "@/lib/currency";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, useTransition } from "react";

import { LineItemsPanel, lineItemInputClass } from "@/components/forms";
import { DataTable } from "@/components/ui/DataTable";
import { useLineItemsState } from "@/hooks/useLineItemsState";

import { createSupplierBillAction } from "../actions";
import { quickCreateSupplierAction } from "@/app/(app)/inventory/purchase-orders/actions";

type Supplier = { id: string; name: string; paymentTermsDays?: number | null };
import { eatDateKey } from "@/lib/date-eat";
import { dueDateFromTerms } from "@/lib/procurement/supplier-terms";
import { docNo } from "@/lib/document-number-display";
type PurchaseOrder = {
  id: string;
  supplierId: string;
  reference: string | null;
  items: Array<{ description: string; qtyOrdered: number; unitCost: number }>;
};
type GoodsReceived = {
  id: string;
  supplierId: string;
  poId: string | null;
  grnNumber: string;
  items: Array<{ description: string; quantity: number; unitCost: number }>;
};
type LineData = { description: string; quantity: number; unitCost: number };

function mapSourceLine(line: { description: string; quantity: number; unitCost: number }): LineData {
  return {
    description: line.description,
    quantity: Math.max(1, Math.floor(Number(line.quantity) || 1)),
    unitCost: Math.max(0, Number(line.unitCost) || 0),
  };
}

export function NewSupplierBillForm({
  suppliers,
  purchaseOrders,
  goodsReceived,
  defaultSupplierId,
  defaultPoId,
  defaultGrnId,
  baseCurrency,
  currencies,
}: {
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  goodsReceived: GoodsReceived[];
  defaultSupplierId?: string;
  defaultPoId?: string;
  defaultGrnId?: string;
  baseCurrency: string;
  /** Currencies the business has switched on, home currency included. */
  currencies?: readonly string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(Boolean(defaultPoId || defaultGrnId));
  // The bill's own currency, so the rate field can appear only when it differs
  // from the currency the books are kept in.
  const [billCurrency, setBillCurrency] = useState(baseCurrency);
  const defaultGrn = goodsReceived.find((item) => item.id === (defaultGrnId ?? ""));
  const defaultPo = purchaseOrders.find((item) => item.id === (defaultPoId ?? defaultGrn?.poId ?? ""));
  const initialSupplierId = defaultSupplierId ?? defaultGrn?.supplierId ?? defaultPo?.supplierId ?? "";
  const initialPoId = defaultPoId ?? defaultGrn?.poId ?? "";
  const [supplierId, setSupplierId] = useState(initialSupplierId);
  const [supplierList, setSupplierList] = useState(suppliers);
  // Pay by follows the supplier's terms until someone picks a date.
  const [issuedOn, setIssuedOn] = useState(eatDateKey());
  const [dueOn, setDueOn] = useState<string | null>(null);
  const termsDays = supplierList.find((s) => s.id === supplierId)?.paymentTermsDays ?? null;
  const termsDue = termsDays !== null && issuedOn ? eatDateKey(dueDateFromTerms(new Date(`${issuedOn}T12:00:00Z`), termsDays) ?? new Date()) : "";
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [newSupplierName, setNewSupplierName] = useState("");
  const [selectedPoId, setSelectedPoId] = useState(initialPoId);
  const [selectedGrnId, setSelectedGrnId] = useState(defaultGrnId ?? "");

  function handleAddSupplier() {
    const name = newSupplierName.trim();
    if (name.length < 2) { setError("Enter a supplier name (at least 2 characters)"); return; }
    setError(null);
    startTransition(async () => {
      const res = await quickCreateSupplierAction(name);
      if (res.error || !res.id) { setError(res.error ?? "Failed to add supplier"); return; }
      const created = { id: res.id, name: res.name ?? name };
      setSupplierList((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
      setSupplierId(created.id);
      resetLinesForSupplier();
      setNewSupplierName("");
      setAddingSupplier(false);
    });
  }
  const { lines, addLine, removeLine, updateLine, replaceLines, appendToFormData } = useLineItemsState<LineData>(
    () => ({ description: "", quantity: 1, unitCost: 0 }),
  );

  const initialLines = useMemo(() => {
    if (defaultGrn?.items.length) return defaultGrn.items.map(mapSourceLine);
    if (defaultPo?.items.length) {
      return defaultPo.items.map((item) =>
        mapSourceLine({ description: item.description, quantity: item.qtyOrdered, unitCost: item.unitCost }),
      );
    }
    return null;
  }, [defaultGrn, defaultPo]);

  useEffect(() => {
    if (initialLines?.length) replaceLines(initialLines);
  }, [initialLines, replaceLines]);

  const supplierPOs = purchaseOrders.filter((po) => !supplierId || po.supplierId === supplierId);
  const supplierGRNs = goodsReceived.filter(
    (grn) =>
      (!supplierId || grn.supplierId === supplierId) && (!selectedPoId || !grn.poId || grn.poId === selectedPoId),
  );

  function setLinesFromGrn(grnId: string) {
    const grn = goodsReceived.find((item) => item.id === grnId);
    if (!grn) {
      setSelectedGrnId("");
      replaceLines([{ description: "", quantity: 1, unitCost: 0 }]);
      return;
    }
    setSelectedGrnId(grn.id);
    setSupplierId(grn.supplierId);
    if (grn.poId) setSelectedPoId(grn.poId);
    replaceLines(grn.items.length ? grn.items.map(mapSourceLine) : [{ description: "", quantity: 1, unitCost: 0 }]);
  }

  function setLinesFromPo(poId: string) {
    const po = purchaseOrders.find((item) => item.id === poId);
    setSelectedPoId(poId);
    setSelectedGrnId("");
    if (!po) {
      replaceLines([{ description: "", quantity: 1, unitCost: 0 }]);
      return;
    }
    setSupplierId(po.supplierId);
    replaceLines(
      po.items.length
        ? po.items.map((item) =>
            mapSourceLine({ description: item.description, quantity: item.qtyOrdered, unitCost: item.unitCost }),
          )
        : [{ description: "", quantity: 1, unitCost: 0 }],
    );
  }

  function resetLinesForSupplier() {
    setSelectedPoId("");
    setSelectedGrnId("");
    replaceLines([{ description: "", quantity: 1, unitCost: 0 }]);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    // The button pressed says whether this is the bill or a draft of it.
    const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    appendToFormData(fd, "items", ({ description, quantity, unitCost }) => ({ description, quantity, unitCost }));
    startTransition(async () => {
      const result = await createSupplierBillAction(fd);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.push(`/inventory/supplier-bills/${result.id}`);
    });
  }

  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitCost, 0);

  const label = "block text-[0.75rem] font-medium text-[var(--ink-muted)]";
  const field =
    "mt-1 w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className={label}>
            <label htmlFor="bill-supplier">Supplier <span className="text-red-600 dark:text-red-400">*</span></label>
            <div className="flex gap-2">
            <select
              id="bill-supplier"
              name="supplierId"
              required
              value={supplierId}
              onChange={(e) => {
                setSupplierId(e.target.value);
                resetLinesForSupplier();
              }}
              className={field}
            >
              <option value="">{supplierList.length ? "Choose a supplier" : "No suppliers yet, add one"}</option>
              {supplierList.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
            </select>
              <button type="button" onClick={() => { setAddingSupplier((v) => !v); setError(null); }} className="mt-1 shrink-0 rounded-lg border border-[var(--line)] px-3 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]">
                {addingSupplier ? "Cancel" : "New supplier"}
              </button>
            </div>
            {addingSupplier ? (
              <div className="mt-3">
                <label htmlFor="bill-new-supplier">Name of the new supplier</label>
                <div className="flex gap-2">
                  <input
                    id="bill-new-supplier"
                    value={newSupplierName}
                    onChange={(e) => setNewSupplierName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddSupplier(); } }}
                    autoFocus
                    className={field}
                  />
                  <button type="button" onClick={handleAddSupplier} disabled={pending || newSupplierName.trim().length < 2} className="btn-premium-secondary mt-1 shrink-0 rounded-lg px-3 text-[0.8125rem] font-semibold disabled:opacity-50">
                    Add supplier
                  </button>
                </div>
              </div>
            ) : null}
          </div>
          <label className={label}>
            Date on the bill
            <input name="issuedAt" type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} className={field} />
          </label>
          <label className={label}>
            Pay by
            <input name="dueAt" type="date" value={dueOn ?? termsDue} onChange={(e) => setDueOn(e.target.value)} className={field} />
          </label>
        </div>

        {/* Match-to-order, tax and reference are for shops that run formal
            purchasing — hidden by default so a starter is not slowed down. */}
        <div className="border-t border-[var(--line)] pt-3">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            aria-expanded={showMore}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <span className="text-[0.8125rem] font-semibold text-[var(--ink)]">More: match to an order, tax, currency, notes</span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`text-[var(--ink-muted)] transition-transform ${showMore ? "rotate-180" : ""}`}><path d="m6 9 6 6 6-6"/></svg>
          </button>
          {/* Fields stay mounted so values survive collapsing; only visibility toggles. */}
          <div className={showMore ? "mt-3 grid gap-4 sm:grid-cols-2" : "hidden"}>
            <label className={label}>
              Order this bill is for (fills the items in)
              <select name="poId" value={selectedPoId} onChange={(e) => setLinesFromPo(e.target.value)} className={field}>
                <option value="">No order</option>
                {supplierPOs.map((po) => (
                  <option key={po.id} value={po.id}>
                    {po.reference ?? `PO-${po.id.slice(-6).toUpperCase()}`}, {po.items.length} item{po.items.length === 1 ? "" : "s"}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Goods received this bill is for (fills the items in)
              <select name="grnId" value={selectedGrnId} onChange={(e) => setLinesFromGrn(e.target.value)} className={field}>
                <option value="">No delivery</option>
                {supplierGRNs.map((grn) => (
                  <option key={grn.id} value={grn.id}>
                    {docNo(grn.grnNumber)}, {grn.items.length} item{grn.items.length === 1 ? "" : "s"}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Supplier&apos;s invoice number
              <input name="supplierRef" className={field} />
            </label>
            <label className={label}>
              Tax amount
              <input name="taxAmount" type="number" min={0} step={0.01} defaultValue={0} className={`${field} text-right`} />
            </label>
            <label className={label}>
              Currency
              {/* A list, not free text. This accepted anything typed into it,
                  so a bill could be stored against a currency that does not
                  exist and every conversion against it would score zero. */}
              <select name="currency" value={billCurrency} onChange={(e) => setBillCurrency(e.target.value)} className={field}>
                {(currencies?.length ? currencies : SUPPORTED_CURRENCIES).map((c) => (
                  <option key={c} value={c}>{c}{c === baseCurrency ? " (your books)" : ""}</option>
                ))}
              </select>
            </label>
            {billCurrency !== baseCurrency ? (
              <label className={label}>
                Rate you expect ({baseCurrency} for 1 {billCurrency})
                <input name="exchangeRate" inputMode="decimal" className={field} />
                <span className="mt-1 block font-normal">
                  The rate actually paid is recorded with the payment.
                </span>
              </label>
            ) : null}
            <label className={`${label} sm:col-span-2`}>
              Notes
              <textarea name="notes" rows={2} className={field} />
            </label>
          </div>
        </div>
      </div>

      <LineItemsPanel
        title="Items on the bill"
        subtitle={
          selectedGrnId
            ? "Filled in from the goods received."
            : selectedPoId
              ? "Filled in from the order."
              : undefined
        }
        addLabel="Add another item"
        onAddLine={addLine}
      >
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
        <button type="submit" disabled={pending} className="btn-premium rounded-lg px-5 py-2 text-[0.8125rem] font-semibold disabled:opacity-50">{pending ? "Saving..." : "Save bill"}</button>
        <button type="submit" name="intent" value="draft" disabled={pending} className="btn-premium-secondary rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-50">Save as draft</button>
        <Link href="/inventory/supplier-bills" className="btn-premium-secondary rounded-lg px-4 py-1.5 text-xs font-semibold">Cancel</Link>
      </div>
    </form>
  );
}

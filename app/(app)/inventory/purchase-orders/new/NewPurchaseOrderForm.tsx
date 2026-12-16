"use client";

import { formatMoney } from "@/lib/currency";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { LineItemsPanel, PartSelect, lineItemInputClass } from "@/components/forms";
import { DataTable } from "@/components/ui/DataTable";
import { useLineItemsState } from "@/hooks/useLineItemsState";
import { flash, flashError } from "@/lib/flash";
import { parseFormNumber } from "@/lib/forms/line-items";

import { createPurchaseOrderAction, createAndReceivePurchaseOrderAction } from "../actions";
import { resolveSupplier, SupplierField, type SupplierOption } from "../SupplierField";

type Part = { id: string; name: string; sku: string; unitCost: number | null };
type LineData = { description: string; qtyOrdered: number; unitCost: number; partId: string };

const fieldClass = "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
const quietButton = "rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)] disabled:opacity-50";
const filledButton = "btn-premium rounded-lg px-4 py-1.5 text-xs font-bold disabled:opacity-50";

export function NewPurchaseOrderForm({
  suppliers,
  parts,
  defaultSupplierId,
  fastMode,
  currency,
}: {
  suppliers: SupplierOption[];
  parts: Part[];
  defaultSupplierId?: string;
  fastMode?: boolean;
  /** The business's own currency: orders are raised in it. */
  currency: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [supplierId, setSupplierId] = useState(defaultSupplierId ?? "");
  const [supplierDraft, setSupplierDraft] = useState("");
  const { lines, addLine, removeLine, updateLine, appendToFormData } = useLineItemsState<LineData>(() => ({
    description: "",
    qtyOrdered: 1,
    unitCost: 0,
    partId: "",
  }));

  const totals = useMemo(() => {
    const subtotal = lines.reduce((sum, line) => sum + line.qtyOrdered * line.unitCost, 0);
    const readyLines = lines.filter((line) => line.description.trim() && line.qtyOrdered > 0).length;
    const zeroCostLines = lines.filter((line) => line.description.trim() && line.unitCost <= 0).length;
    return { subtotal, readyLines, zeroCostLines };
  }, [lines]);

  function onPartSelect(key: number, partId: string) {
    const part = parts.find((candidate) => candidate.id === partId);
    updateLine(key, { partId, description: part ? part.name : "", unitCost: part?.unitCost ?? 0 });
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);

    const fd = new FormData(e.currentTarget);
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.name) fd.set(submitter.name, submitter.value);
    // Fast mode is single-action: always create ORDERED + receive in full.
    if (fastMode) fd.set("receiveNow", "1");
    appendToFormData(fd, "items", ({ description, qtyOrdered, unitCost, partId }) => ({
      description,
      qtyOrdered,
      unitCost,
      partId: partId || undefined,
    }));

    startTransition(async () => {
      const supplier = await resolveSupplier(supplierId, supplierDraft, suppliers);
      if (supplier.error) { setError(supplier.error); return; }
      if (supplier.id) fd.set("supplierId", supplier.id);
      const receiveNow = fd.get("receiveNow") === "1";
      const result = receiveNow
        ? await createAndReceivePurchaseOrderAction(fd)
        : await createPurchaseOrderAction(fd);
      if (result.error) {
        setError(result.error);
        return;
      }
      const orderPath = `/inventory/purchase-orders/${result.id}`;
      const outcome = "outcome" in result ? result.outcome : undefined;
      if (!outcome) router.push(orderPath);
      else if (outcome === "NOT_RECEIVED") router.push(flashError(orderPath, "Order saved, but the stock was not added. Choose Receive stock."));
      else if (outcome === "BILLED") router.push(flash(orderPath, "Added to stock. The supplier bill is ready to pay."));
      else router.push(flashError(orderPath, "Added to stock, but the bill was not created. Add it in Supplier bills."));
    });
  }

  const blocked = pending;
  const needsCosts = totals.zeroCostLines > 0;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <section className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <SupplierField id="po-supplier" required suppliers={suppliers} value={supplierId} onChange={setSupplierId} onError={setError} onDraftChange={setSupplierDraft} />
          <div>
            <label htmlFor="po-expected" className={labelClass}>Expected on</label>
            <input id="po-expected" name="expectedAt" type="date" className={fieldClass} />
          </div>
        </div>
      </section>

      <LineItemsPanel
        title={fastMode ? "What did you buy?" : "What are you ordering?"}
        subtitle={totals.readyLines > 0 ? `${totals.readyLines} item${totals.readyLines === 1 ? "" : "s"}, ${formatMoney(totals.subtotal, currency)}` : undefined}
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
              key: "item",
              header: "Item",
              cell: (line, index) => (
                <div className="space-y-1.5">
                  <PartSelect
                    ariaLabel={`Item for line ${index + 1}`}
                    value={line.partId}
                    parts={parts}
                    onChange={(partId) => onPartSelect(line.key, partId)}
                    customLabel="Something not in stock yet"
                  />
                  {/* A stock item already has its name; only a new thing needs typing. */}
                  {line.partId ? null : (
                    <input aria-label={`What it is, line ${index + 1}`} value={line.description} onChange={(event) => updateLine(line.key, { description: event.target.value })} required placeholder="What is it?" className={lineItemInputClass} />
                  )}
                </div>
              ),
            },
            {
              key: "qty",
              header: "How many",
              align: "right",
              headerClassName: "w-24",
              className: "w-24 align-top",
              cell: (line, index) => (
                <input type="number" aria-label={`How many for line ${index + 1}`} min={1} value={line.qtyOrdered} onChange={(event) => updateLine(line.key, { qtyOrdered: Math.max(1, Math.floor(parseFormNumber(event.target.value, 1))) })} className={`${lineItemInputClass} text-right tabular-nums`} />
              ),
            },
            {
              key: "unitCost",
              header: "Cost each",
              align: "right",
              headerClassName: "w-32",
              className: "w-32 align-top",
              cell: (line, index) => (
                <input type="number" aria-label={`Cost each for line ${index + 1}`} min={0} step={0.01} value={line.unitCost} onChange={(event) => updateLine(line.key, { unitCost: Math.max(0, parseFormNumber(event.target.value)) })} className={`${lineItemInputClass} text-right tabular-nums`} />
              ),
            },
            {
              key: "total",
              header: "Total",
              align: "right",
              headerClassName: "w-32",
              className: "w-32 whitespace-nowrap text-[0.75rem] tabular-nums text-[var(--ink-muted)]",
              cell: (line) => formatMoney(line.qtyOrdered * line.unitCost, currency),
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
          tableFooter={
            <tr className="bg-[var(--accent)]/5">
              <td colSpan={3} className="px-3 py-2 text-right text-[0.75rem] font-semibold text-[var(--ink-muted)]">Order total</td>
              <td className="whitespace-nowrap px-3 py-2 text-right font-bold tabular-nums text-[var(--ink)]">{formatMoney(totals.subtotal, currency)}</td>
              <td />
            </tr>
          }
        />
      </LineItemsPanel>

      {/* Closed, the boxes stay in the page, so what was typed is still sent. */}
      <details className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--panel)]">
        <summary className="cursor-pointer px-4 py-2.5 text-[0.8125rem] font-semibold text-[var(--ink)] transition hover:text-[var(--accent)]">
          More: order number, order date, notes
        </summary>
        <div className="grid gap-3 border-t border-[var(--line)] p-4 sm:grid-cols-2">
          <div>
            <label htmlFor="po-reference" className={labelClass}>Order number</label>
            <input id="po-reference" name="reference" type="text" className={fieldClass} />
          </div>
          <div>
            <label htmlFor="po-ordered" className={labelClass}>Ordered on</label>
            <input id="po-ordered" name="orderedAt" type="date" className={fieldClass} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="po-notes" className={labelClass}>Notes</label>
            <textarea id="po-notes" name="notes" rows={2} className={`${fieldClass} resize-none`} />
          </div>
        </div>
      </details>

      {error ? (
        <p className="rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-[0.8125rem] text-red-700 dark:text-red-400">{error}</p>
      ) : null}
      {needsCosts ? (
        <p className="text-[0.75rem] text-amber-700 dark:text-amber-400">
          {fastMode ? "Every item needs a cost before you can save." : "Every item needs a cost before you can send or receive. A draft can skip it."}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        {fastMode ? (
          <button type="submit" name="receiveNow" value="1" disabled={blocked || needsCosts} className={filledButton}>
            {pending ? "Saving..." : "Save and add to stock"}
          </button>
        ) : (
          <>
            <button type="submit" name="issueNow" value="1" disabled={blocked || needsCosts} className={filledButton}>
              {pending ? "Saving..." : "Mark as ordered"}
            </button>
            <button type="submit" disabled={blocked} className={quietButton}>
              {pending ? "Saving..." : "Save as draft"}
            </button>
            <button type="submit" name="receiveNow" value="1" disabled={blocked || needsCosts} className={quietButton}>
              {pending ? "Saving..." : "Already received, add to stock"}
            </button>
          </>
        )}
        <Link href="/inventory/purchase-orders" className="btn-premium-secondary rounded-lg px-4 py-1.5 text-xs font-semibold">Cancel</Link>
      </div>
    </form>
  );
}

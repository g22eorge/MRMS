"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { SerialsBox } from "@/components/inventory/SerialsBox";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Modal, ModalHeader } from "@/components/ui/Modal";
import { formatMoney } from "@/lib/currency";
import { matchLineAction, unmatchLineAction } from "./match-actions";

export type StockOption = { id: string; sku: string; name: string; unitCost: number | null; qtyOnHand: number; saleUomFactor: number | null; trackSerials?: boolean };

export const trigger = "!px-0 whitespace-nowrap text-[0.75rem] font-semibold text-[var(--accent)] hover:underline";

export const fieldClass = "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
export const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";

export function ErrorLine({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="mt-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-700 dark:text-red-400">{text}</p>
  ) : null;
}

/** Pick the stock item an invoice line sold, on an invoice already raised. */
export function MatchToStock({
  invoiceId,
  lineId,
  description,
  quantity,
  options,
  suggestedPartId,
  currency,
  paid,
  purchaseHref,
}: {
  invoiceId: string;
  /** Null for an invoice saved with a total and no lines. */
  lineId: string | null;
  description: string;
  quantity: number;
  options: StockOption[];
  /** The item the line already names, when it never left stock. */
  suggestedPartId?: string | null;
  currency: string;
  /** Already paid, so its cost counts in the month it was paid. */
  paid: boolean;
  /** Where to record the purchase, for those who may. */
  purchaseHref: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [partId, setPartId] = useState(suggestedPartId ?? "");
  const [serials, setSerials] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => { setOpen(false); setError(null); };

  // Back from recording the purchase in the other tab: read the stock again.
  const router = useRouter();
  const wentToPurchase = useRef(false);
  useEffect(() => {
    if (!open) return;
    const back = () => { if (wentToPurchase.current) router.refresh(); };
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [open, router]);

  const picked = options.find((o) => o.id === partId);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = options.filter((o) => words.every((w) => `${o.name} ${o.sku}`.toLowerCase().includes(w)));
  // The item the line already names first, then what is in stock.
  const shown = [...matches]
    .sort((a, b) => Number(b.id === suggestedPartId) - Number(a.id === suggestedPartId) || Number(b.qtyOnHand > 0) - Number(a.qtyOnHand > 0))
    .slice(0, 30);
  const takes = picked ? quantity * (picked.saleUomFactor ?? 1) : 0;

  const save = () => start(async () => {
    setError(null);
    const result = await matchLineAction({ invoiceId, lineId, partId, serials });
    if (!result.ok) { setError(result.error); return; }
    close();
    toast.success("Matched to stock");
  });

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={trigger}>Match to stock</button>
      <Modal open={open} onClose={close} size="md" ariaLabel="Match to stock">
        <ModalHeader title="Match to stock" subtitle={`${quantity} × ${description}`} onClose={close} />
        <div className="p-4">
          <input
            type="search"
            aria-label="Find a stock item"
            placeholder="Find a stock item"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-2 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15"
          />
          <div role="radiogroup" aria-label="Stock items" className="mt-2 max-h-64 divide-y divide-[var(--line)] overflow-y-auto rounded-lg border border-[var(--line)]">
            {shown.map((o) => (
              <label key={o.id} className={`flex cursor-pointer items-center gap-3 px-3 py-2 text-[0.8125rem] hover:bg-[var(--panel-strong)] ${o.id === partId ? "bg-[var(--panel-strong)]" : ""}`}>
                <input type="radio" name="stock-item" value={o.id} checked={o.id === partId} onChange={() => { setPartId(o.id); setSerials([]); setError(null); }} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-[var(--ink)]">{o.name}</span>
                  <span className="block text-[0.75rem] text-[var(--ink-muted)]">{o.sku} · {o.unitCost ? `cost ${formatMoney(o.unitCost, currency)}` : "no cost recorded"}</span>
                </span>
                <span className={`whitespace-nowrap text-[0.75rem] tabular-nums ${o.qtyOnHand > 0 ? "text-[var(--ink)]" : "text-[var(--ink-muted)]"}`}>{o.qtyOnHand} in stock</span>
              </label>
            ))}
            {shown.length === 0 ? <p className="px-3 py-3 text-[0.8125rem] text-[var(--ink-muted)]">No stock item matches.</p> : null}
          </div>
          {matches.length > shown.length ? (
            <p className="mt-1 text-[0.75rem] text-[var(--ink-muted)]">Showing {shown.length} of {matches.length}. Type a name to find the rest.</p>
          ) : null}
          {picked ? (
            <p className="mt-3 text-[0.8125rem] text-[var(--ink)]">Takes {takes} out of stock. {paid ? "The cost counts in the month the invoice was paid." : "The invoice total stays the same."}</p>
          ) : null}
          {picked?.trackSerials ? (
            <div className="mt-3">
              <SerialsBox key={picked.id} units={takes} from={{ partId: picked.id }} onChange={setSerials} inputClass={fieldClass} />
            </div>
          ) : null}
          <ErrorLine text={error} />
          <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            {purchaseHref ? (
              <a href={purchaseHref} target="_blank" rel="noreferrer" onClick={() => { wentToPurchase.current = true; }} className="mr-auto text-[0.75rem] font-semibold text-[var(--accent)] hover:underline">Not in stock? Record the purchase</a>
            ) : null}
            <button type="button" onClick={close} className={buttonClasses("ghost", "sm", { className: "px-4" })}>Cancel</button>
            <Button type="button" variant="primary" size="sm" className="px-5 font-bold" disabled={!picked || pending} onClick={save}>{pending ? "Matching…" : "Match"}</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** Put a matched line's goods back, when the wrong item was picked. */
export function UndoStockMatch({ invoiceId, lineId, partName, taken }: { invoiceId: string; lineId: string; partName: string; taken: number }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const close = () => { setOpen(false); setError(null); };
  const undo = () => start(async () => {
    setError(null);
    const result = await unmatchLineAction({ invoiceId, lineId });
    if (!result.ok) { setError(result.error); return; }
    close();
    toast.success("Match undone");
  });
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={trigger}>Undo match</button>
      <Modal open={open} onClose={close} size="sm" ariaLabel="Undo match">
        <ModalHeader title="Undo this match?" subtitle={partName} onClose={close} />
        <div className="p-4">
          <p className="text-[0.8125rem] text-[var(--ink)]">Puts {taken} back in stock and takes the cost off this sale.</p>
          <ErrorLine text={error} />
          <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--line)] pt-3">
            <button type="button" onClick={close} className={buttonClasses("ghost", "sm", { className: "px-4" })}>Cancel</button>
            <Button type="button" variant="primary" size="sm" className="px-5 font-bold" disabled={pending} onClick={undo}>{pending ? "Undoing…" : "Undo match"}</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

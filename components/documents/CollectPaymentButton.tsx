"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { Modal, ModalHeader } from "@/components/ui/Modal";
import { formatPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { eatDateKey } from "@/lib/date-eat";

const PAYMENT_METHODS = ["CASH", "MOBILE_MONEY", "BANK_TRANSFER", "CARD", "OTHER"] as const;

const inputClass =
  "h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)] outline-none focus:border-[var(--accent)]/50 focus:ring-1 focus:ring-[var(--accent)]/20";

/**
 * CollectPaymentButton — the invoice detail primary action. Opens a modal and
 * records a payment against the working /api/invoices/add-payment endpoint (which
 * creates the receipt and posts to the cash-basis ledger), then refreshes.
 */
export function CollectPaymentButton({
  invoiceId,
  currency,
  baseCurrency,
  balance,
  autoOpen = false,
}: {
  invoiceId: string;
  currency: string;
  baseCurrency: string;
  balance: number;
  /** Open the modal immediately (e.g. arriving via ?pay=1). */
  autoOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(autoOpen);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [amount, setAmount] = useState(String(balance > 0 ? Math.round(balance) : ""));
  const [method, setMethod] = useState<string>("CASH");
  const [reference, setReference] = useState("");
  const [rate, setRate] = useState("");
  const [paidOn, setPaidOn] = useState(() => eatDateKey());
  // Tax the client withheld and paid to URA for us (6% WHT): closes that part
  // of the invoice with no cash, and keeps it in Other Receivables.
  const [taxWithheld, setTaxWithheld] = useState(false);

  const isForeign = currency !== baseCurrency;

  async function submit() {
    setError(null);
    const amt = Number(amount.replace(/[^\d.]/g, ""));
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Enter a valid amount.");
      return;
    }
    setPending(true);
    try {
      const res = await fetch("/api/invoices/add-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId,
          amount: amt,
          method,
          reference: reference.trim() || undefined,
          exchangeRateToBase: isForeign ? rate.trim() : undefined,
          paidOn,
          taxWithheld: taxWithheld || undefined,
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        setError(text || "Payment failed. Please check the amount and try again.");
        setPending(false);
        return;
      }
      setOpen(false);
      setPending(false);
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
      setPending(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-premium rounded-lg px-3 py-1.5 text-[0.75rem] font-bold"
      >
        Collect payment
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="sm" ariaLabel="Collect payment">
        <ModalHeader title="Collect payment" subtitle={`Balance ${new Intl.NumberFormat().format(Math.max(0, Math.round(balance)))} ${currency}`} onClose={() => setOpen(false)} />
        <div className="flex flex-col gap-3 p-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="collect-amount" className="mb-1 block text-[0.6875rem] font-bold text-[var(--ink-muted)]">Amount ({currency})</label>
              <input id="collect-amount" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0" className={inputClass} autoFocus />
            </div>
            <div>
              <label htmlFor="collect-paid-on" className="mb-1 block text-[0.6875rem] font-bold text-[var(--ink-muted)]">Date paid</label>
              <input id="collect-paid-on" type="date" value={paidOn} max={eatDateKey()} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} />
            </div>
          </div>
          <label className="flex items-start gap-2 text-[0.75rem] text-[var(--ink)]">
            <input type="checkbox" checked={taxWithheld} onChange={(e) => setTaxWithheld(e.target.checked)} className="mt-0.5" />
            <span>
              Tax the client withheld
              <span className="block text-[0.6875rem] text-[var(--ink-muted)]">No money came in. It closes this part of the invoice and is kept under Other Receivables to claim from URA.</span>
            </span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <div className={taxWithheld ? "hidden" : undefined}>
              <label htmlFor="collect-method" className="mb-1 block text-[0.6875rem] font-bold text-[var(--ink-muted)]">Method</label>
              <select id="collect-method" value={method} onChange={(e) => setMethod(e.target.value)} className={inputClass}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>{formatPaymentMethodLabel(m)}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="collect-reference" className="mb-1 block text-[0.6875rem] font-bold text-[var(--ink-muted)]">Reference</label>
              <input id="collect-reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder={taxWithheld ? "Certificate number, optional" : "Optional"} className={inputClass} />
            </div>
          </div>
          {isForeign && (
            <div>
              <label className="mb-1 block text-[0.6875rem] font-bold text-[var(--ink-muted)]">Exchange rate to {baseCurrency}</label>
              <input value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" placeholder={`1 ${currency} = ? ${baseCurrency}`} className={inputClass} />
            </div>
          )}
          {error ? <p className="text-[0.75rem] font-medium text-[var(--dc-crit,#c0503f)]">{error}</p> : null}
          <div className="mt-1 flex gap-2">
            <button type="button" onClick={() => setOpen(false)} className="flex-1 rounded-lg border border-[var(--line)] py-2 text-sm font-medium text-[var(--ink-muted)] transition hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]">Cancel</button>
            <button type="button" onClick={submit} disabled={pending} className="flex-1 btn-premium rounded-lg py-2 text-sm font-semibold disabled:opacity-60">{pending ? "Recording…" : taxWithheld ? "Record tax withheld" : "Record payment"}</button>
          </div>
        </div>
      </Modal>
    </>
  );
}

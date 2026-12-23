"use client";

import { useState } from "react";

import { SerialsBox } from "@/components/inventory/SerialsBox";
import { Modal, ModalHeader } from "@/components/ui/Modal";

import { SubmitButton } from "@/components/ui/SubmitButton";
import { submitAfterConfirm, useConfirm } from "@/components/shared/useConfirm";
type AdjustType = "IN" | "OUT" | "ADJUST";

type Props = {
  partId: string;
  currentQty: number;
  /** The adjustStockAction server action. */
  action: (formData: FormData) => Promise<void>;
  /** Open at once: the items list's "Adjust stock" lands here ready to type. */
  defaultOpen?: boolean;
  /** A secondary button, when Order more is the item's main step. */
  quiet?: boolean;
  /** The item keeps a serial number for each unit. */
  trackSerials?: boolean;
};

const TYPES: { key: AdjustType; label: string }[] = [
  { key: "IN", label: "Add stock" },
  { key: "OUT", label: "Take out" },
  { key: "ADJUST", label: "Set the count" },
];

const inputCls =
  "h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const labelCls = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

// One "Adjust stock" button opens one small box: say whether stock came in,
// went out, or was counted, type one number, and read what the shelf will
// hold afterwards before saving.
export function StockAdjustModal({ partId, currentQty, action, defaultOpen = false, quiet = false, trackSerials = false }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const [type, setType] = useState<AdjustType>("IN");
  const [amount, setAmount] = useState("");
  const [ask, confirmDialog] = useConfirm();

  const isCount = type === "ADJUST";
  const typed = amount.trim() === "" ? null : Math.floor(Number(amount));
  const valid = typed != null && Number.isFinite(typed) && typed >= 0;
  const after = !valid ? null : isCount ? typed : type === "IN" ? currentQty + typed : currentQty - typed;
  const tooMany = after != null && after < 0;

  function pick(next: AdjustType) {
    setType(next);
    setAmount("");
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={quiet
          // The ! sizes beat the page-wide button size, so it matches the Edit link beside it.
          ? "rounded-lg border border-[var(--line)] !px-3 !py-1.5 !text-[0.75rem] font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
          : "btn-premium rounded-lg px-4 py-1.5 text-[0.8125rem] font-semibold"}
      >
        Adjust stock
      </button>

      <Modal open={open} onClose={() => setOpen(false)} size="sm" ariaLabel="Adjust stock">
        <ModalHeader title="Adjust stock" subtitle={`${currentQty} on hand now`} onClose={() => setOpen(false)} />

        <div className="space-y-4 p-4">
          <div role="tablist" aria-label="What happened" className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--line)] bg-[var(--panel-strong)]/40 p-1">
            {TYPES.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={type === t.key}
                onClick={() => pick(t.key)}
                className={`rounded-lg px-2 py-1.5 text-[0.8125rem] font-semibold transition ${
                  type === t.key
                    ? "bg-[var(--accent)] text-black"
                    : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <form action={action} className="space-y-3">
            <input type="hidden" name="partId" value={partId} />
            <input type="hidden" name="type" value={type} />
            {isCount ? <input type="hidden" name="quantity" value="1" /> : null}

            <div>
              <label htmlFor="f-stock-amount" className={labelCls}>
                {isCount ? "How many are on the shelf?" : type === "IN" ? "How many came in?" : "How many went out?"}
              </label>
              <input
                key={type}
                id="f-stock-amount"
                name={isCount ? "correctTo" : "quantity"}
                type="number"
                min={isCount ? 0 : 1}
                step={1}
                inputMode="numeric"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className={inputCls}
              />
              <p className={`mt-1.5 text-[0.8125rem] ${tooMany ? "font-medium text-[var(--dc-crit)]" : "text-[var(--ink-muted)]"}`} aria-live="polite">
                {after == null
                  ? "\u00a0"
                  : tooMany
                    ? `Only ${currentQty} on hand.`
                    : <>On hand after: <strong className="tabular-nums text-[var(--ink)]">{after}</strong></>}
              </p>
            </div>

            {trackSerials && !isCount && typed != null && typed > 0 ? (
              <SerialsBox key={type} name="serials" units={typed} from={type === "OUT" ? { partId } : undefined} labelClass={labelCls} inputClass={inputCls} />
            ) : null}

            {type === "IN" ? (
              <div>
                <label htmlFor="f-stock-cost" className={labelCls}>
                  Cost each <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
                </label>
                <input id="f-stock-cost" name="unitCost" inputMode="decimal" className={inputCls} />
              </div>
            ) : null}

            <div>
              <label htmlFor="f-stock-reason" className={labelCls}>
                Why <span className="font-normal text-[var(--ink-muted)]">(optional)</span>
              </label>
              <input id="f-stock-reason" name="reason" className={inputCls} />
            </div>

            <div className="flex gap-2 pt-1">
              <SubmitButton bare
 disabled={tooMany}
 onClick={submitAfterConfirm(ask, { title: `Take ${typed ?? ""} out of stock?`, description: "They come off the shelf count. This cannot be undone.", confirmLabel: "Take out", variant: "danger" }, () => type === "OUT")}
 className="btn-premium flex-1 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">
                Save
              </SubmitButton>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-[var(--line)] px-4 py-2 text-sm font-semibold text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      </Modal>
      {confirmDialog}
    </>
  );
}

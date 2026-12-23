"use client";

import { useState } from "react";

import { requestPdf } from "@/components/shared/PdfLinkHandler";
import { Button, buttonClasses } from "@/components/ui/Button";
import { Modal, ModalHeader } from "@/components/ui/Modal";

const inputCls =
  "h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const labelCls = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

/** Barcode labels for one item or a set of sizes, as a PDF to print. */
export function PrintLabelsModal({ itemIds, startCount = 1, hasPack = false, triggerLabel = "Print labels", triggerClassName }: {
  itemIds: string[];
  startCount?: number;
  hasPack?: boolean;
  triggerLabel?: string;
  triggerClassName: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>{triggerLabel}</button>
      <Modal open={open} onClose={() => setOpen(false)} size="sm" ariaLabel="Print labels">
        <ModalHeader title="Print labels" onClose={() => setOpen(false)} />
        <form
          className="space-y-3 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            requestPdf(`/api/inventory/labels?${new URLSearchParams([...new FormData(event.currentTarget)].map(([key, value]) => [key, String(value)]))}`);
            setOpen(false);
          }}
        >
          {itemIds.map((id) => <input key={id} type="hidden" name="item" value={id} />)}
          <div>
            <label htmlFor="labels-count" className={labelCls}>{itemIds.length > 1 ? "How many of each" : "How many"}</label>
            <input id="labels-count" name="count" type="number" min={1} max={Math.floor(480 / Math.max(1, itemIds.length))} step={1} required defaultValue={Math.max(1, Math.min(Math.floor(480 / Math.max(1, itemIds.length)), Math.floor(startCount)))} className={inputCls} />
          </div>
          <div>
            <label htmlFor="labels-paper" className={labelCls}>Paper</label>
            <select id="labels-paper" name="paper" defaultValue="sheet" className={inputCls}>
              <option value="sheet">A4 sheet, 24 labels (70 x 37 mm)</option>
              <option value="roll">Label printer (50 x 30 mm)</option>
            </select>
          </div>
          <div>
            <label htmlFor="labels-price" className={labelCls}>Show the price</label>
            <select id="labels-price" name="price" defaultValue="1" className={inputCls}>
              <option value="1">Yes</option>
              <option value="0">No</option>
            </select>
          </div>
          {hasPack ? (
            <div>
              <label htmlFor="labels-pack" className={labelCls}>Labels for</label>
              <select id="labels-pack" name="pack" defaultValue="0" className={inputCls}>
                <option value="0">The item</option>
                <option value="1">The pack</option>
              </select>
            </div>
          ) : null}
          <div className="flex gap-2 pt-1">
            <Button type="submit" size="md" className="flex-1">Get labels</Button>
            <button type="button" onClick={() => setOpen(false)} className={buttonClasses("secondary", "md")}>Cancel</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

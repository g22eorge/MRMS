"use client";

import { useState } from "react";

import { Button, buttonClasses } from "@/components/ui/Button";
import { Modal, ModalHeader } from "@/components/ui/Modal";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { MAX_NEW_VARIANTS, parseOptionValues, variantCombinations, variantLabelOf } from "@/lib/inventory/variant-text";

const inputCls =
  "h-10 w-full rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 text-sm text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const labelCls = "mb-1 block text-[0.8125rem] font-medium text-[var(--ink)]";

/** Add the sizes, colours or storage an item comes in; each becomes its own item. */
export function AddVariantsModal({ partId, optionNames, taken, action, triggerClassName }: {
  partId: string;
  /** What changes, once the item is in a group; empty the first time. */
  optionNames: string[];
  /** The labels already in the group. */
  taken: string[];
  action: (formData: FormData) => void | Promise<void>;
  triggerClassName: string;
}) {
  const first = optionNames.length === 0;
  const [open, setOpen] = useState(false);
  const [names, setNames] = useState(first ? ["Size", ""] : optionNames);
  const [typed, setTyped] = useState<string[]>(["", ""]);
  const [self, setSelf] = useState("");
  const [left, setLeft] = useState<Set<string>>(new Set());

  const used = first ? 1 + (names[1]?.trim() ? 1 : 0) : optionNames.length;
  const combos = variantCombinations(Array.from({ length: used }, (_, i) => parseOptionValues(typed[i] ?? "")));
  const labels = combos.map(variantLabelOf);
  const selfLabel = labels.includes(self) ? self : (labels[0] ?? "");
  const have = new Set(taken.map((label) => label.toLowerCase()));
  const fresh = combos.filter((combo) => {
    const label = variantLabelOf(combo);
    return !have.has(label.toLowerCase()) && !(first && label === selfLabel);
  });
  const adding = fresh.filter((combo) => !left.has(variantLabelOf(combo)));

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName}>{first ? "Add sizes or colours" : "Add more"}</button>
      <Modal open={open} onClose={() => setOpen(false)} size="sm" ariaLabel="Add sizes or colours">
        <ModalHeader title="Add sizes or colours" onClose={() => setOpen(false)} />
        <form action={action} className="space-y-3 p-4">
          <input type="hidden" name="partId" value={partId} />
          <input type="hidden" name="self" value={JSON.stringify(first ? combos.find((combo) => variantLabelOf(combo) === selfLabel) ?? null : null)} />
          <input type="hidden" name="add" value={JSON.stringify(adding)} />
          {Array.from({ length: first ? 2 : used }, (_, i) => (
            <div key={i} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2">
              <div>
                <label htmlFor={`variant-name-${i}`} className={labelCls}>{i === 0 ? "What changes" : "Also changes"}</label>
                {first ? (
                  <input id={`variant-name-${i}`} name="optionName" list="variant-names" maxLength={40} value={names[i]} placeholder={i === 0 ? "" : "Colour"} onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))} required={i === 0} className={inputCls} />
                ) : (
                  <input id={`variant-name-${i}`} value={names[i]} readOnly className={inputCls} />
                )}
              </div>
              <div>
                <label htmlFor={`variant-values-${i}`} className={labelCls}>Choices, with commas</label>
                <input id={`variant-values-${i}`} value={typed[i]} placeholder={i === 0 ? "S, M, L" : "Black, Blue"} onChange={(e) => setTyped(typed.map((v, j) => (j === i ? e.target.value : v)))} required={i < used} className={inputCls} />
              </div>
            </div>
          ))}
          <datalist id="variant-names">{["Size", "Colour", "Storage", "Volume"].map((n) => <option key={n} value={n} />)}</datalist>
          {first && labels.length ? (
            <div>
              <label htmlFor="variant-self" className={labelCls}>The item you have now is</label>
              <select id="variant-self" value={selfLabel} onChange={(e) => setSelf(e.target.value)} className={inputCls}>
                {labels.map((label) => <option key={label} value={label}>{label}</option>)}
              </select>
            </div>
          ) : null}
          {fresh.length ? (
            <fieldset>
              <legend className={labelCls}>To add</legend>
              <div className="flex max-h-48 flex-wrap gap-x-4 gap-y-2 overflow-y-auto">
                {fresh.map((combo) => {
                  const label = variantLabelOf(combo);
                  return (
                    <label key={label} className="flex items-center gap-2 text-[0.8125rem] text-[var(--ink)]">
                      <input
                        type="checkbox"
                        checked={!left.has(label)}
                        onChange={(e) => {
                          const next = new Set(left);
                          if (e.target.checked) next.delete(label);
                          else next.add(label);
                          setLeft(next);
                        }}
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          {adding.length > MAX_NEW_VARIANTS ? <p className="text-[0.8125rem] text-red-600 dark:text-red-400">Add up to {MAX_NEW_VARIANTS} at a time.</p> : null}
          <div className="flex gap-2 pt-1">
            {adding.length && adding.length <= MAX_NEW_VARIANTS ? (
              <SubmitButton size="md" pendingLabel="Adding…" className="flex-1">{adding.length === 1 ? "Add 1 item" : `Add ${adding.length} items`}</SubmitButton>
            ) : (
              <Button type="button" size="md" disabled className="flex-1">Add items</Button>
            )}
            <button type="button" onClick={() => setOpen(false)} className={buttonClasses("secondary", "md")}>Cancel</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

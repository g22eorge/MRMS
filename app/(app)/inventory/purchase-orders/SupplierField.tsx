"use client";

import { useState, useTransition } from "react";

import { chooseSupplier } from "@/lib/inventory/supplier-draft";
import { quickCreateSupplierAction } from "./actions";

export type SupplierOption = { id: string; name: string };

/**
 * The supplier id to save with. A name typed into New supplier and not yet
 * added is added now, so pressing Save does not drop it.
 */
export async function resolveSupplier(
  selectedId: string,
  draftName: string,
  suppliers: SupplierOption[],
): Promise<{ id: string | null; error?: string }> {
  const choice = chooseSupplier(selectedId, draftName, suppliers);
  if (choice.kind === "none") return { id: null };
  if (choice.kind === "picked") return { id: choice.id };
  const res = await quickCreateSupplierAction(choice.name);
  if (res.error || !res.id) return { id: null, error: res.error ?? "Failed to add supplier" };
  return { id: res.id };
}

const fieldClass = "w-full min-w-0 rounded-lg border border-[var(--line)] bg-[var(--panel-strong)] px-3 py-1.5 text-[0.8125rem] text-[var(--ink)] outline-none transition focus:border-[var(--accent)]/50 focus:ring-2 focus:ring-[var(--accent)]/15";
const labelClass = "mb-1 block text-[0.75rem] font-medium text-[var(--ink-muted)]";
const quietButton = "rounded-lg border border-[var(--line)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] transition hover:border-[var(--accent)]/50 hover:text-[var(--accent)] disabled:opacity-50";

/** Pick a supplier, or add one without leaving the form. */
export function SupplierField({
  id,
  suppliers,
  value,
  onChange,
  onError,
  required = false,
  emptyLabel,
  onDraftChange,
}: {
  id: string;
  suppliers: SupplierOption[];
  value: string;
  onChange: (supplierId: string) => void;
  onError: (message: string | null) => void;
  required?: boolean;
  /** What the empty choice says. */
  emptyLabel?: string;
  /** A new supplier's name typed but not yet added; empty once added or closed. */
  onDraftChange?: (name: string) => void;
}) {
  const [added, setAdded] = useState<SupplierOption[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const setDraft = (next: string) => { setName(next); onDraftChange?.(next); };
  const list = [...suppliers, ...added.filter((a) => !suppliers.some((s) => s.id === a.id))].sort((a, b) => a.name.localeCompare(b.name));

  function add() {
    const clean = name.trim();
    if (clean.length < 2) { onError("Enter a supplier name (at least 2 characters)"); return; }
    onError(null);
    start(async () => {
      const res = await quickCreateSupplierAction(clean);
      if (res.error || !res.id) { onError(res.error ?? "Failed to add supplier"); return; }
      setAdded((prev) => [...prev, { id: res.id as string, name: res.name ?? clean }]);
      onChange(res.id);
      setDraft("");
      setAdding(false);
    });
  }

  return (
    <div>
      <label htmlFor={id} className={labelClass}>Supplier {required ? <span className="text-red-600 dark:text-red-400">*</span> : null}</label>
      <div className="flex gap-2">
        <select id={id} name="supplierId" required={required && !(adding && name.trim().length >= 2)} value={value} onChange={(event) => onChange(event.target.value)} className={fieldClass}>
          <option value="">{emptyLabel ?? (list.length ? "Choose a supplier" : "No suppliers yet")}</option>
          {list.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
          ))}
        </select>
        <button type="button" onClick={() => { if (adding) setDraft(""); setAdding((v) => !v); onError(null); }} className={`${quietButton} shrink-0`}>
          {adding ? "Cancel" : "New supplier"}
        </button>
      </div>
      {adding ? (
        <div className="mt-3">
          <label htmlFor={`${id}-new`} className={labelClass}>Name of the new supplier</label>
          <div className="flex gap-2">
            <input
              id={`${id}-new`}
              value={name}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
              autoFocus
              className={fieldClass}
            />
            <button type="button" onClick={add} disabled={pending || name.trim().length < 2} className={`${quietButton} shrink-0`}>Add supplier</button>
          </div>
        </div>
      ) : null}
      {required && list.length === 0 && !adding ? (
        <p className="mt-2 text-[0.75rem] text-amber-700 dark:text-amber-400">Add your first supplier with the New supplier button.</p>
      ) : null}
    </div>
  );
}
